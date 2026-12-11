# SysBar

[简体中文](README.zh-CN.md)

![SysBar logo](assets/logo.svg)

SysBar is a lightweight native system monitor for the GNOME top bar. A Rust collector reads Linux kernel interfaces and sends data to a GNOME Shell extension over the session D-Bus. It makes no background network requests and sends no telemetry.

**Development status:** SysBar is not yet a stable release. An isolated GNOME Shell 50 Wayland session has been exercised, but complete compatibility, GPU hardware, long-duration stability and performance acceptance are still pending. The extension currently declares Shell 50 only.

The panel can show CPU, memory, temperature, network and fan speed. Its popup includes disk, swap, battery and optional GPU readings plus in-memory history charts. Settings control the displayed modules, monitoring, interface and mount selection, sampling intervals, and power saving. Unavailable sensors are omitted or shown as unavailable. Selecting both a VPN and its underlying network interface can count the same traffic twice.

## Build and install

```sh
make check
make package
sudo apt install ./dist/sysbar_0.2.0_amd64.deb
# Run in your own GNOME user session after installation:
gnome-extensions enable sysbar@nyaco.cn
```

Use the package for your machine's architecture. The package is a development build; see the [installation guide](docs/INSTALLATION.md) for user-only installation, updates and removal. On Wayland, sign out and back in if the extension is not discovered.

`make test-dbus` checks the service on a private bus. `make test-gnome` runs an isolated headless Shell session. `make benchmark` records core-only measurements; it does not include GNOME Shell overhead. Diagnostic commands include `sysbar status`, `sysbar doctor`, `sysbar sensors`, `sysbar interfaces`, and `sysbar snapshot --json`.

See [architecture](docs/ARCHITECTURE.md), [compatibility](docs/COMPATIBILITY.md), [performance](docs/PERFORMANCE.md), and [development](docs/DEVELOPMENT.md). Licensed under the [MIT License](LICENSE).
