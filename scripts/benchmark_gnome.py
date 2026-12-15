"""Measure the release core and a private headless Shell with and without SysBar."""
import argparse
import ast
import csv
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

from benchmark import REPO, proc_values
from benchmark_report import write_report

UUID = 'sysbar@nyaco.cn'
PROBE = 'sysbar-test@nyaco.cn'
NAME = 'io.github.Nyakooo.SysBar'


def command(*args):
    return subprocess.check_output(args, text=True, timeout=10).strip()


def probe(method):
    result = command('gdbus', 'call', '--session', '--dest', NAME + '.Test',
                     '--object-path', '/io/github/Nyakooo/SysBar/Test',
                     '--method', NAME + '.Test.' + method)
    if method == 'State':
        return json.loads(ast.literal_eval(result)[0])


def wait_owner(name, process):
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError(f'{name} exited during startup')
        result = subprocess.run([
            'gdbus', 'call', '--session', '--dest', 'org.freedesktop.DBus',
            '--object-path', '/org/freedesktop/DBus', '--method',
            'org.freedesktop.DBus.GetConnectionUnixProcessID', name,
        ], capture_output=True, text=True, timeout=5)
        if result.returncode == 0:
            if result.stdout.strip() != f'(uint32 {process.pid},)':
                raise RuntimeError(f'Unexpected owner for {name}')
            return
        time.sleep(.2)
    raise RuntimeError(f'Timed out waiting for {name}')


def check_state(phase):
    state = probe('State')
    if phase == 'idle':
        if state['present']:
            raise RuntimeError('SysBar active during baseline')
        return
    opened = phase == 'open'
    if not state.get('sampled') or state['menuOpen'] != opened:
        raise RuntimeError(f'Unexpected {phase} state: {state}')
    if opened and not any(state['historyCounts']):
        raise RuntimeError('No history data in menu')
    return state['sampled']


def measure(output, phase, processes, duration, interval):
    print(f'{phase}: {duration}s', flush=True)
    before = check_state(phase)
    writer = csv.writer(output, delimiter='\t', lineterminator='\n')
    hz = os.sysconf('SC_CLK_TCK')
    previous = {}
    start = time.monotonic()
    while True:
        elapsed = time.monotonic() - start
        for name, process in processes.items():
            if process.poll() is not None:
                raise RuntimeError(f'{name} exited during {phase}')
            ticks, *values = proc_values(process.pid)
            cpu = ''
            if name in previous:
                last, count = previous[name]
                cpu = f'{100 * (ticks - count) / hz / (elapsed - last):.6f}'
            writer.writerow([phase, name, f'{elapsed:.6f}', cpu, *values])
            previous[name] = elapsed, ticks
        output.flush()
        if elapsed >= duration:
            break
        time.sleep(max(0, start + min(duration, elapsed + interval) - time.monotonic()))
    after = check_state(phase)
    if before and duration >= 3 and after <= before:
        raise RuntimeError('Snapshot did not advance')


def run(args):
    command('gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str([PROBE]))
    command('gsettings', 'set', 'org.gnome.shell', 'disable-user-extensions', 'false')
    command('gsettings', 'set', NAME, 'check-updates', 'false')
    for key in command('gsettings', 'list-keys', NAME).splitlines():
        if key.startswith('interval-'):
            command('gsettings', 'set', NAME, key, '1')
    shell = subprocess.Popen(['gnome-shell', '--headless', '--wayland',
                              '--virtual-monitor', '1024x768', '--no-x11'])
    processes = {'shell': shell}
    try:
        wait_owner(NAME + '.Test', shell)
        time.sleep(4)
        probe('HideOverview')
        time.sleep(2)
        core = subprocess.Popen([REPO / 'target/release/sysbar', 'serve'])
        processes['core'] = core
        wait_owner(NAME, core)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open('w') as output:
            output.write('phase\tprocess\telapsed_s\tcpu_percent\trss_kib\tpss_kib\tthreads\tfds\n')
            measure(output, 'idle', processes, min(20, args.duration), args.interval)
            command('gnome-extensions', 'enable', UUID)
            time.sleep(6)
            wait_owner(NAME, core)
            measure(output, 'closed', processes, args.duration, args.interval)
            probe('OpenMenu')
            time.sleep(3)
            measure(output, 'open', processes, args.duration, args.interval)
    finally:
        for process in processes.values():
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--duration', type=int, default=30)
    parser.add_argument('--interval', type=int, default=2)
    parser.add_argument('--output', type=Path, default=REPO / 'dist/benchmark-gnome.tsv')
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    if min(args.duration, args.interval) < 1 or args.output.suffix != '.tsv':
        parser.error('Use positive seconds and a .tsv output path')
    if args.inside:
        if not os.environ.get('SYSBAR_PRIVATE_BENCH'):
            parser.error('Private session required')
        return run(args)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        extensions = root / 'data/gnome-shell/extensions'
        shutil.copytree(REPO / 'extension', extensions / UUID)
        shutil.copytree(REPO / 'tests/gnome-probe', extensions / PROBE)
        schemas = extensions / UUID / 'schemas'
        command('glib-compile-schemas', '--strict', schemas)
        env = dict(os.environ, XDG_RUNTIME_DIR=tmp, XDG_CONFIG_HOME=str(root / 'config'),
                   XDG_DATA_HOME=str(root / 'data'), XDG_CACHE_HOME=str(root / 'cache'),
                   GSETTINGS_SCHEMA_DIR=str(schemas), GSETTINGS_BACKEND='dconf',
                   GIO_USE_VFS='local', NO_AT_BRIDGE='1', SYSBAR_PRIVATE_BENCH='1')
        log = root / 'session.log'
        with log.open('w') as errors:
            result = subprocess.run(['dbus-run-session', '--', sys.executable, __file__,
                                     '--inside', *sys.argv[1:], '--output', root / 'samples.tsv'],
                                    env=env, stderr=errors)
        if result.returncode or 'JS ERROR' in log.read_text(errors='replace'):
            sys.stderr.write(log.read_text(errors='replace'))
            raise SystemExit('GNOME benchmark failed')
        args.output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / 'samples.tsv', args.output)
    print(write_report(args.output, args.duration, args.interval))


if __name__ == '__main__':
    main()
