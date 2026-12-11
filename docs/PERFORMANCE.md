# Performance

No acceptance measurements have been completed for this version. In particular, the project does not yet claim the target RSS, CPU usage, startup time or GNOME Shell overhead. The 30-minute, two-hour and 24-hour stability runs have not been completed.

`make benchmark` starts the release core and a subscriber on an isolated session bus and writes `dist/benchmark.tsv`. To change the run length, use `scripts/benchmark.py --duration 7200 --interval 10`; use `86400` seconds for a 24-hour run. The TSV includes elapsed time, core CPU as a percentage of one logical CPU, RSS, PSS where readable, thread count and open file descriptors.

This measures the core only. A fair comparison must also measure the GNOME Shell extension with the same hardware, metrics, refresh rates, session, and duration, with the menu open and closed. Record the actual host and method with any future report. No measurements should be inferred from the target values in the project specification.
