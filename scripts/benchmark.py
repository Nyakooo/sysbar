#!/usr/bin/env python3
"""Record core CPU, memory, threads and file descriptors in an isolated bus."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import time

REPO = Path(__file__).resolve().parent.parent


def proc_values(pid):
    root = Path('/proc') / str(pid)
    stat = (root / 'stat').read_text().rsplit(')', 1)[1].split()
    status = dict(line.split(':', 1) for line in (root / 'status').read_text().splitlines() if ':' in line)
    try:
        rollup = (root / 'smaps_rollup').read_text().splitlines()
        pss = next(int(line.split()[1]) for line in rollup if line.startswith('Pss:'))
    except (OSError, StopIteration):
        pss = ''
    return int(stat[11]) + int(stat[12]), int(status['VmRSS'].split()[0]), pss, int(status['Threads']), len(list((root / 'fd').iterdir()))


def run(args):
    binary = REPO / 'target/release/sysbar'
    if not binary.is_file():
        raise SystemExit('Build the release binary first: make build')
    service = subprocess.Popen([str(binary), 'serve'])
    client = None
    try:
        for _ in range(100):
            if service.poll() is not None:
                raise RuntimeError('service exited before accepting connections')
            owner = subprocess.run([
                'gdbus', 'call', '--session', '--dest', 'org.freedesktop.DBus',
                '--object-path', '/org/freedesktop/DBus', '--method',
                'org.freedesktop.DBus.GetConnectionUnixProcessID', 'io.github.Nyakooo.SysBar',
            ], capture_output=True, text=True, timeout=5)
            if owner.returncode == 0:
                if owner.stdout.strip() != f'(uint32 {service.pid},)':
                    raise RuntimeError('another process owns the SysBar bus name')
                break
            time.sleep(0.1)
        else:
            raise RuntimeError('service did not become available')
        client = subprocess.Popen(['gjs', str(REPO / 'scripts/benchmark-client.js'), str(args.duration + 30)])
        for _ in range(100):
            if service.poll() is not None or client.poll() is not None:
                raise RuntimeError('service or subscriber exited during startup')
            snapshot = subprocess.run(['gdbus', 'call', '--session', '--dest', 'io.github.Nyakooo.SysBar', '--object-path', '/io/github/Nyakooo/SysBar', '--method', 'io.github.Nyakooo.SysBar1.GetSnapshot'], capture_output=True, text=True)
            if snapshot.returncode == 0 and 'cpu_percent' in snapshot.stdout and 'memory_total_bytes' in snapshot.stdout:
                break
            time.sleep(0.1)
        else:
            raise RuntimeError('subscriber did not receive live CPU and memory data')
        args.output.parent.mkdir(parents=True, exist_ok=True)
        start = time.monotonic()
        previous = None
        ticks_per_second = os.sysconf('SC_CLK_TCK')
        with args.output.open('w', encoding='utf-8') as output:
            output.write('elapsed_s\tcpu_percent\trss_kib\tpss_kib\tthreads\tfds\n')
            while True:
                if service.poll() is not None or client.poll() is not None:
                    raise RuntimeError('service or subscriber exited during measurement')
                now = time.monotonic()
                ticks, rss, pss, threads, fds = proc_values(service.pid)
                cpu = '' if previous is None else f'{(ticks - previous[1]) / ticks_per_second / (now - previous[0]) * 100:.3f}'
                output.write(f'{now - start:.1f}\t{cpu}\t{rss}\t{pss}\t{threads}\t{fds}\n')
                output.flush()
                previous = (now, ticks)
                remaining = args.duration - (time.monotonic() - start)
                if remaining <= 0:
                    break
                time.sleep(min(args.interval, remaining))
        print(f'Wrote core measurements to {args.output}')
        print('GNOME Shell overhead and desktop interaction are not included.')
    finally:
        for process in (client, service):
            if process and process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--duration', type=int, default=1800, help='seconds, default 1800')
    parser.add_argument('--interval', type=int, default=10, help='sample interval in seconds')
    parser.add_argument('--output', type=Path, default=REPO / 'dist/benchmark.tsv')
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.duration < 1 or args.interval < 1:
        parser.error('duration and interval must be positive')
    if not args.inside:
        os.execvp('dbus-run-session', ['dbus-run-session', '--', sys.executable, str(__file__), '--inside', '--duration', str(args.duration), '--interval', str(args.interval), '--output', str(args.output.resolve())])
    run(args)


if __name__ == '__main__':
    main()
