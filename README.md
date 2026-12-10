# SysBar

[简体中文](README.zh-CN.md)

SysBar is an in-development native system monitor for the GNOME top bar. It uses a Rust collector and a GNOME Shell extension communicating over the session D-Bus. It does not send telemetry or make background network requests.

**Status:** the collector, initial D-Bus service, GNOME extension and basic settings are under development. Installation packages and release builds are not ready. No GNOME or Ubuntu version is yet certified as supported.

## Development

On Linux with Rust stable, `make check` runs formatting, Clippy and unit tests. `make test-dbus` also needs `dbus-run-session`, `gdbus` and GJS. `scripts/test-gnome.sh` exercises the extension in an isolated headless GNOME Shell 50 session. `cargo run -- snapshot` prints a local sample; `cargo run -- sensors` lists accessible fan sensors. These commands do not install anything.

The [installation guide](docs/INSTALLATION.md) covers development packages and user installs. The [architecture notes](docs/ARCHITECTURE.md) describe the current state and known gaps. Licensed under the [MIT License](LICENSE).
