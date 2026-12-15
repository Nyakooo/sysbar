"""Summarize the three phases of the headless SysBar benchmark."""
import csv
import platform
import subprocess
from collections import defaultdict
from pathlib import Path
from statistics import fmean


def summarize(rows):
    elapsed = [float(row['elapsed_s']) for row in rows]
    if len(rows) < 2 or elapsed[-1] <= elapsed[0]:
        raise ValueError('Each phase needs at least two distinct sample times')
    cpu = sum(float(row['cpu_percent']) * (end - start)
              for row, start, end in zip(rows[1:], elapsed, elapsed[1:]))
    metrics = {'CPU %': cpu / (elapsed[-1] - elapsed[0])}
    for key, name in [('rss_kib', 'RSS'), ('pss_kib', 'PSS')]:
        values = [int(row[key]) / 1024 for row in rows if row[key]]
        complete = len(values) == len(rows)
        metrics[name] = fmean(values) if complete else None
        metrics[name + ' change'] = values[-1] - values[0] if complete else None
    return metrics


def write_report(tsv_path, duration, interval):
    path = Path(tsv_path)
    samples = defaultdict(list)
    with path.open(encoding='utf-8', newline='') as stream:
        for row in csv.DictReader(stream, delimiter='\t'):
            samples[row['phase'], row['process']].append(row)

    shell = subprocess.check_output(['gnome-shell', '--version'], text=True).strip()
    cpu = next((line.split(':', 1)[1].strip() for line in Path('/proc/cpuinfo').read_text().splitlines()
                if line.startswith('model name')), platform.machine())
    lines = [
        '# SysBar performance',
        '',
        f'{cpu} · Linux {platform.release()} · {shell} · headless Wayland 1024×768',
        '',
        f'Idle runs for {min(duration, 20)} s. Each active phase runs for {duration} s. '
        f'Samples are taken every {interval} s. '
        'Active phases use 1 s refresh intervals.',
        '',
        '| Phase | Process | CPU % | Mean RSS | RSS change | Mean PSS | PSS change |',
        '|---|---|---:|---:|---:|---:|---:|',
    ]
    baseline = summarize(samples['idle', 'shell'])
    for phase in ('idle', 'closed', 'open'):
        for process in ('core', 'shell'):
            metrics = summarize(samples[phase, process])
            cells = ['N/A' if v is None else f'{v:.3f}' for v in metrics.values()]
            lines.append(f'| {phase} | {process} | ' + ' | '.join(cells) + ' |')
            if process != 'shell' or phase == 'idle':
                continue
            cells = []
            for key in ('CPU %', 'RSS', 'PSS'):
                value, ref = metrics[key], baseline[key]
                cells.append('N/A' if None in (value, ref) else f'{value - ref:+.3f}')
            lines.append(f'| {phase} | shell − idle | {cells[0]} | {cells[1]} | — | {cells[2]} | — |')
    lines.extend([
        '',
        'CPU is a time-weighted percentage of one logical CPU. Differences use percentage points. '
        'Memory is in MiB. Change is the last sample minus the first within each phase. '
        'N/A means at least one reading was unavailable.',
        '',
        'Shell differences include background activity and caches. Headless rendering may differ '
        'from a desktop session. Memory growth alone cannot establish a leak.',
        '',
        f'[Raw samples]({path.name})',
    ])
    report = path.with_suffix('.md')
    report.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    return report
