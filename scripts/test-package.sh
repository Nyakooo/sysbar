#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
version=$(sed -n 's/^version = "\([^"]*\)"/\1/p' Cargo.toml | head -n 1)
package=${1:-dist/sysbar_${version}_$(dpkg --print-architecture).deb}
case "$package" in /*) ;; *) package="$(pwd)/$package" ;; esac
work=$(mktemp -d)
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$work"' EXIT
root="$work/root"
admin="$root/var/lib/dpkg"
mkdir -p "$admin/updates" "$admin/info" "$admin/triggers" "$root/usr/share/gnome-shell/extensions/unrelated@test"
: > "$admin/status"
printf 'keep\n' > "$root/usr/share/gnome-shell/extensions/unrelated@test/keep"
dpkg --log="$work/dpkg.log" --force-not-root --force-depends --instdir="$root" --admindir="$admin" --install "$package"
"$root/usr/bin/sysbar" --version
ext="$root/usr/share/gnome-shell/extensions/sysbar@nyaco.cn"
test -f "$ext/metadata.json"
test -f "$ext/schemas/gschemas.compiled"
test -f "$root/usr/share/glib-2.0/schemas/io.github.Nyakooo.SysBar.gschema.xml"
test -f "$root/usr/share/dbus-1/services/io.github.Nyakooo.SysBar.service"
test -f "$root/usr/lib/systemd/user/sysbar.service"
test -f "$root/usr/share/applications/io.github.Nyakooo.SysBar.desktop"
test -f "$root/usr/share/icons/hicolor/scalable/apps/io.github.Nyakooo.SysBar.svg"
glib-compile-schemas --strict --dry-run "$root/usr/share/glib-2.0/schemas"
GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR="$ext/schemas" gsettings get io.github.Nyakooo.SysBar show-cpu | grep -qx true
# Reinstall exercises the package upgrade path without touching the real package database.
dpkg --log="$work/dpkg.log" --force-not-root --force-depends --instdir="$root" --admindir="$admin" --install "$package"
dpkg --log="$work/dpkg.log" --force-not-root --force-depends --instdir="$root" --admindir="$admin" --remove sysbar
test ! -e "$root/usr/bin/sysbar"
test ! -e "$ext/metadata.json"
test "$(cat "$root/usr/share/gnome-shell/extensions/unrelated@test/keep")" = keep
echo "isolated install, reinstall and removal passed"
