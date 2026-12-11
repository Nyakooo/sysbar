# Development

Install Rust stable, Node.js, Python 3, `dpkg-dev`, `binutils`, `glib-compile-schemas`, GJS and D-Bus tools. `make check` validates schemas and scripts, formatting, Clippy and Rust tests. `make test-dbus` exercises the service in a private session; `make test-gnome` starts an isolated headless GNOME Shell and does not change the current desktop's extension configuration.

GSettings is the desktop's persistent configuration source. The extension sends sampling settings to the service after subscribing and again when they change. The service validates input and retains it in memory, not on disk. A missing or inaccessible metric is omitted from the snapshot. History is bounded and stays in memory.

User-facing translations are in `extension/po`; compiled gettext catalogs are in `extension/locale`. Rebuild the catalog after editing the source and verify the actual locale in a GNOME session. See [installation](INSTALLATION.md) for packaging and [compatibility](COMPATIBILITY.md) for the test matrix.
