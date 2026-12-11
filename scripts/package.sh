#!/bin/sh
set -eu
umask 022
cd "$(dirname "$0")/.."
repo=$(pwd)
binary=${SYSBAR_BINARY:-$repo/target/release/sysbar}
[ -x "$binary" ] || { echo "Build the release binary first: make build" >&2; exit 1; }
case "$binary" in /*) ;; *) binary="$repo/$binary" ;; esac
version=$(sed -n 's/^version = "\([^"]*\)"/\1/p' Cargo.toml | head -n 1)
arch=$(dpkg --print-architecture)
machine=$(LC_ALL=C readelf -h "$binary" | sed -n 's/^[[:space:]]*Machine:[[:space:]]*//p')
case "$arch:$machine" in
    'amd64:Advanced Micro Devices X86-64'|'arm64:AArch64') ;;
    *) echo "Binary architecture does not match package architecture: $arch / $machine" >&2; exit 1 ;;
esac
work=$(mktemp -d)
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$work"' EXIT
root="$work/debian/sysbar"
ext="$root/usr/share/gnome-shell/extensions/sysbar@nyaco.cn"
mkdir -p "$root/DEBIAN" "$root/usr/bin" "$ext" "$root/usr/share/dbus-1/services" \
    "$root/usr/lib/systemd/user" "$root/usr/share/glib-2.0/schemas" "$root/usr/share/doc/sysbar" \
    "$root/usr/share/applications" "$root/usr/share/icons/hicolor/scalable/apps" "$work/debian"
install -m 755 "$binary" "$root/usr/bin/sysbar"
cp -R extension/. "$ext/"
glib-compile-schemas --strict "$ext/schemas"
install -m 644 extension/schemas/io.github.Nyakooo.SysBar.gschema.xml "$root/usr/share/glib-2.0/schemas/"
install -m 644 packaging/dbus/io.github.Nyakooo.SysBar.service "$root/usr/share/dbus-1/services/"
install -m 644 packaging/systemd/sysbar.service "$root/usr/lib/systemd/user/"
install -m 644 packaging/io.github.Nyakooo.SysBar.desktop "$root/usr/share/applications/"
install -m 644 assets/logo.svg "$root/usr/share/icons/hicolor/scalable/apps/io.github.Nyakooo.SysBar.svg"
install -m 644 LICENSE "$root/usr/share/doc/sysbar/copyright"
install -m 644 README.md README.en.md README.zh-CN.md docs/INSTALLATION.md "$root/usr/share/doc/sysbar/"
cat > "$work/debian/control" <<CONTROL
Source: sysbar
Section: utils
Priority: optional
Maintainer: SysBar contributors
Standards-Version: 4.6.2
Package: sysbar
Architecture: any
Description: Native GNOME system monitor
CONTROL
chmod -R go-w "$root/usr"
shlibs=$(cd "$work" && dpkg-shlibdeps -O "$root/usr/bin/sysbar")
shlibs=${shlibs#shlibs:Depends=}
installed=$(du -sk "$root/usr" | cut -f1)
cat > "$root/DEBIAN/control" <<CONTROL
Package: sysbar
Version: $version
Section: utils
Priority: optional
Architecture: $arch
Maintainer: SysBar contributors
Installed-Size: $installed
Depends: $shlibs, gnome-shell (>= 50~), gjs, gir1.2-adw-1, gir1.2-soup-3.0
Homepage: https://github.com/Nyakooo/sysbar
Description: Lightweight native GNOME system monitor
 SysBar displays live system metrics in the GNOME top bar using a Rust
 collector and a GNOME Shell extension.
CONTROL
mkdir -p dist
output="$repo/dist/sysbar_${version}_${arch}.deb"
dpkg-deb --root-owner-group --build "$root" "$output"
printf '%s\n' "$output"
