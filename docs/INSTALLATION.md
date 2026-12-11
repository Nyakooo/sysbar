# Installation (development build)

SysBar is still under development. The current extension targets GNOME Shell 50; the build has not completed the full Ubuntu compatibility or long-duration stability checks. Do not treat a locally built package as an official release.

## Install the latest release

Once a stable GitHub Release with DEB packages and `SHA256SUMS` is published, run:

```sh
curl -fsSL https://raw.githubusercontent.com/Nyakooo/sysbar/master/scripts/install.sh | bash
```

The script supports amd64 and arm64, verifies the package checksum and metadata, and uses `sudo apt-get` to install it. It refuses to proceed if a user-level SysBar extension already exists. Sign out and back in after installation.

## Build a DEB

Install Rust stable, the Rust formatting and Clippy components, `dpkg-dev`, `binutils`, `libglib2.0-bin`, `gjs`, `gir1.2-soup-3.0`, Node.js (for JavaScript syntax checks), and Python 3. Then run:

```sh
make check
make package
```

The package is written to `dist/sysbar_<version>_<architecture>.deb`. The packaging script checks that the executable architecture matches the package architecture and calculates the binary's library dependencies with `dpkg-shlibdeps`. Build each architecture on the appropriate architecture or in a correctly configured cross-build environment. A package built on Ubuntu 26.04 is not evidence of compatibility with Ubuntu 24.04; release builds should use the older supported baseline and be tested on both systems.

To install a package on a supported test system:

```sh
sudo apt install ./dist/sysbar_0.3.1_amd64.deb
gnome-extensions enable sysbar@nyaco.cn
```

Use the package for the machine's actual architecture. If GNOME has not discovered the extension, sign out and sign back in. On Wayland do not use the X11 shell-restart command. Package installation does not change any user's enabled extensions. If a user-level copy of SysBar already exists, uninstall it before installing the system package; a user extension can otherwise shadow the system copy.

Remove the package with `sudo apt remove sysbar`. This preserves per-user preferences. `sudo apt purge sysbar` removes system package configuration; it does not reset user GSettings. A user who explicitly wants to reset their preferences can run `gsettings reset-recursively io.github.Nyakooo.SysBar` while the schema is installed.

## Install from source for one user

```sh
make install
gnome-extensions enable sysbar@nyaco.cn
```

The installer uses `XDG_DATA_HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME` and `XDG_BIN_HOME`, with the usual per-user defaults. It refuses to overwrite a system-wide extension or unmanaged and modified files. A manifest in the user's state directory tracks the files it owns. `make uninstall` removes unchanged managed files and preserves user preferences and modified files. Run `systemctl --user daemon-reload` after installing or updating the user unit if systemd has already loaded an older unit. After an upgrade, restart the extension and run `systemctl --user restart sysbar.service`, or sign in again, so the shell and service use the updated code.

## Isolated checks

`make test-package` installs, reinstalls and removes the generated package in a temporary dpkg database. Its dependencies are deliberately forced because that database does not contain a complete Ubuntu installation. It is not a substitute for testing `apt` on a clean, real installation. `make test-user-install` tests user installation in temporary XDG directories and starts the installed D-Bus service on a temporary bus. `make test-gnome` runs an isolated headless GNOME Shell session.
