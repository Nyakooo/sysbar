# Performance

No acceptance measurements have been completed for this version. In particular, the project does not yet claim the target RSS, CPU usage, startup time or GNOME Shell overhead. The 30-minute, two-hour and 24-hour stability runs have not been completed.

`make benchmark` starts the release core and a subscriber on an isolated session bus and writes `dist/benchmark.tsv`. To change the run length, use `scripts/benchmark.py --duration 7200 --interval 10`; use `86400` seconds for a 24-hour run. The TSV includes elapsed time, core CPU as a percentage of one logical CPU, RSS, PSS where readable, thread count and open file descriptors.

## Core and Shell

Run `make benchmark-gnome` on Linux with GNOME Shell 50, Python 3, D-Bus, dconf, GLib tools and the GNOME Extensions CLI. The command builds the release binary, copies the working tree extension and test probe into a temporary profile, and runs a headless 1024×768 Wayland session on a private bus. Automatic update checks are disabled in that profile.

The harness checks the D-Bus owner PIDs and measures both processes in the same session, in order.

1. **idle** keeps the probe enabled and SysBar disabled. The unsubscribed core exits after 30 seconds, so this phase lasts at most 20 seconds.
2. **closed** enables SysBar with default modules and all refresh intervals set to one second. The menu stays closed.
3. **open** opens the menu and checks for history samples. The refresh settings stay unchanged.

Active phases run for 30 seconds each by default. The harness checks state at phase boundaries and verifies that snapshot timestamps advance during active phases of at least three seconds. The two-second resource sampling interval is independent of the extension refresh rate.

Read `dist/benchmark-gnome.md` for the summary and `dist/benchmark-gnome.tsv` for per-process samples including thread and file descriptor counts. For a longer run with separate output use `make benchmark-gnome BENCH_ARGS="--duration 1800 --interval 10 --output dist/long.tsv"`. This takes about an hour across the two active phases.

Shell deltas compare each active phase with the initial idle baseline. Startup effects, retained allocations, garbage collection and headless rendering affect these estimates. Repeat under comparable load before drawing conclusions. Inspect the raw time series for sustained memory growth.
