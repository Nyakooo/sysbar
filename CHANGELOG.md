# Changelog

## 0.3.5

- Keep Quit visible on small screens with compact spacing and a scrollable metrics area.
- Check for updates once at startup or on demand and show a single update action.
- Stop reading release metadata when it exceeds 2 MiB.

## 0.3.4

- Improve failure reporting and state synchronization in isolated GNOME integration tests.

## 0.3.3

- Highlight active upload and download directions in the aggregated network indicator.

## 0.3.2

- Add a separate top bar setting for the gap between icons and values.

## 0.3.1

- Retry transient D-Bus handshake failures while the service remains online.
- Publish snapshots only after sampling or a state change, and refresh chart history when opening the menu.
- Report disk I/O rates in CLI snapshots on supported filesystems.
- Remove GNOME theme padding around panel icons and keep a small gap next to each value.
- Verify the benchmark process owns the D-Bus name before recording results.

## 0.3.0

- Added Linux metric collection, session D-Bus service, GNOME panel and preferences.
- Added fan speed, optional GPU metrics, historical charts, monitoring controls, and development packaging.
- Added an application launcher, login startup controls, aggregated network display, and release-based update checks.
- Added a checksum-verified Release installer and update download progress.
- Compatibility, hardware coverage and performance acceptance remain in progress.
