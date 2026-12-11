# Acceptance check — 2026-12-11

Tested commit `62e7e4e` on Ubuntu 26.04.1 LTS, x86-64, GNOME Shell 50.1. This is a partial acceptance check, not a release certification.

## Results

- `make check`: passed, including 12 metric tests.
- `scripts/test-dbus.sh`: passed, including configuration, live metrics, history, single-instance behavior and idle exit.
- `scripts/test-gnome.sh`: passed in an isolated headless Wayland session, including preferences, monitoring controls, position, service recovery and extension re-enable.
- `scripts/test-package.sh`: isolated 0.2.0 install, reinstall and uninstall passed. Dependencies were forced because the test uses an empty isolated package database; this does not validate apt dependency resolution.
- `scripts/test-user-install.sh` using the release binary: isolated install, activation, conflict protection and uninstall passed.
- An isolated dpkg upgrade from the locally built 0.1.0 package to 0.2.0 reported matching binary and extension versions before and after. A running service and a real user session were not part of this upgrade test.
- The release CLI returned real CPU, memory, network, disk-capacity, temperature, two batteries and a ThinkPad fan sensor. The sensor reported 0 RPM during the check; physical fan movement was not verified.

## Findings

- `sysbar snapshot --json` returned null disk read/write rates. The one-shot command takes two samples one second apart; the disk worker uses a two-second interval and asynchronous results, so it exits before a second disk reading can be consumed. A subscribed service returned disk rates after running for seven seconds. The one-shot command needs correction.
- A single 60-second core-only diagnostic sampled the release service in basic monitoring mode on an isolated D-Bus session. It observed CPU samples of 0.2–0.6% of one logical core (mean 0.383%) and RSS of 5,136–5,216 KiB. Startup occurred while other desktop tests were running. This short, unrepeated observation exceeds the specification's 0.1% CPU and 5 MiB RSS targets in this run, but does not establish steady-state performance or GNOME Shell overhead. Thread count and open descriptors remained at four and seven respectively during this sample. No long-term stability conclusion can be drawn.

## Still unverified

Ubuntu 24.04 / GNOME 46, GNOME 47–49, arm64, installation and old-to-new upgrade in a real user session, suspend/resume, multiple monitors, scaling, X11, AMD/NVIDIA GPU hardware, physical fan behavior, and 30-minute, two-hour and 24-hour stability and full desktop performance measurements. The release workflow was not run. The extension declares GNOME Shell 50 only.
