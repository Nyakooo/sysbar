# SysBar

[简体中文](README.md) | English

<img src="assets/logo.svg" alt="SysBar logo" width="72" height="72">

SysBar is a system monitor for the GNOME top bar. A Rust collector reads Linux system metrics and sends them to a GNOME Shell extension over the session D-Bus.

> **Development status:** The extension declares GNOME Shell 50 only. Some features have been tested in an isolated Wayland session. Other GNOME versions, GPU hardware, and long-term stability remain unverified. See [compatibility](docs/COMPATIBILITY.md).

## Features

- Show CPU, memory, temperature, network speed, and available fan speeds in the top bar.
- View disk, swap, battery, optional GPU metrics, and history charts in the menu.
- Configure displayed metrics, panel position, sampling intervals, interfaces, and power saving.
- Open SysBar from the app list, configure login startup, and reopen it after quitting.
- Check GitHub Releases for updates and download a package for your architecture.

Unavailable sensors are hidden or shown as unavailable. Selecting both a VPN and its underlying interface can count the same traffic twice.

## Install

### One-command installation

Download the DEB for your architecture from the latest stable GitHub Release, verify its SHA256 checksum, and install it:

```sh
curl -fsSL https://raw.githubusercontent.com/Nyakooo/sysbar/master/scripts/install.sh | bash
```

The script requires `curl`, Python 3, and administrator access. Follow the prompt to sign out and back in after installation. A stable Release containing the DEB and `SHA256SUMS` is required.

### Manual installation

In an environment with the build dependencies installed, build and install a local DEB:

```sh
make check
make package
sudo apt install ./dist/sysbar_0.3.2_amd64.deb
```

The example package is for amd64. Use the package for your architecture. After installation, enable the extension from your GNOME user session:

```sh
gnome-extensions enable sysbar@nyaco.cn
```

If GNOME cannot find the extension, sign out and back in, then run the enable command. See the [installation guide](docs/INSTALLATION.md) for source installation, updates, and removal.

## Updates and privacy

SysBar sends no telemetry. By default, the extension checks GitHub Releases once at startup. You can turn off automatic checks in settings or check manually in the About page.

When a newer release is available, a system-installed SysBar can download a DEB for your architecture, show download progress, and verify it against the release's `SHA256SUMS`. Complete installation in the system software installer, then sign out and back in to load the updated extension. For a user-level installation, update manually from the release page.

## Development and diagnostics

```sh
make test-dbus     # Test the D-Bus service
make test-gnome    # Test an isolated GNOME Shell session
sysbar doctor      # Inspect the environment and service status
sysbar sensors     # List available sensors
sysbar interfaces  # List network interfaces
```

`make benchmark` measures the collector alone. `make benchmark-gnome` measures idle, 1 Hz and open-menu usage in an isolated Shell and writes `dist/benchmark-gnome.md`. Long-term performance acceptance has not been completed. See the [development guide](docs/DEVELOPMENT.md), [architecture](docs/ARCHITECTURE.md), and [performance notes](docs/PERFORMANCE.md).

## License

[MIT License](LICENSE)
