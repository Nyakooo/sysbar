#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
repo_dir=$(pwd)
cargo build --locked
test_root=$(mktemp -d)
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$test_root"' EXIT
mkdir -p "$test_root/runtime" "$test_root/config" "$test_root/data/gnome-shell/extensions/sysbar@nyaco.cn" "$test_root/data/dbus-1/services" "$test_root/data/gnome-shell/extensions/sysbar-test@nyaco.cn"
mkdir -p "$test_root/data/applications"
cp packaging/io.github.Nyakooo.SysBar.desktop "$test_root/data/applications/"
chmod 700 "$test_root/runtime"
cp -r tests/gnome-probe/. "$test_root/data/gnome-shell/extensions/sysbar-test@nyaco.cn/"
cp -r extension/. "$test_root/data/gnome-shell/extensions/sysbar@nyaco.cn/"
# Isolate the live shell test from GitHub and count automatic checks.
updates="$test_root/data/gnome-shell/extensions/sysbar@nyaco.cn/updates.js"
sed -i 's/export function checkLatestRelease(/function unusedCheckLatestRelease(/' "$updates"
cat >> "$updates" <<'JS'
export function checkLatestRelease(_current, callback) {
    console.log('SysBar test release request');
    callback({status: 'available', tag: 'v99.0.0', url: RELEASES_URL});
}
JS
glib-compile-schemas --strict "$test_root/data/gnome-shell/extensions/sysbar@nyaco.cn/schemas"
cat > "$test_root/data/dbus-1/services/io.github.Nyakooo.SysBar.service" <<SERVICE
[D-BUS Service]
Name=io.github.Nyakooo.SysBar
Exec=$repo_dir/target/debug/sysbar serve
SERVICE
export XDG_RUNTIME_DIR="$test_root/runtime" XDG_CONFIG_HOME="$test_root/config" XDG_DATA_HOME="$test_root/data"
export GSETTINGS_BACKEND=dconf GIO_USE_VFS=local NO_AT_BRIDGE=1
export GSETTINGS_SCHEMA_DIR="$test_root/data/gnome-shell/extensions/sysbar@nyaco.cn/schemas"
export SYSBAR_TEST_SCREENSHOT="${SYSBAR_TEST_SCREENSHOT:-}"
dbus-run-session -- sh -eu -c '
    gsettings set org.gnome.shell enabled-extensions "[\"sysbar@nyaco.cn\", \"sysbar-test@nyaco.cn\"]"
    gsettings set org.gnome.shell disable-user-extensions false
    gnome-shell --headless --wayland --virtual-monitor 1024x768 --no-x11 >"$XDG_RUNTIME_DIR/shell.log" 2>&1 &
    shell_pid=$!
    trap "kill $shell_pid 2>/dev/null || true" EXIT
    i=0
    while ! gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.freedesktop.DBus.Peer.Ping >/dev/null 2>&1; do
        i=$((i + 1)); [ "$i" -lt 30 ] || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
        sleep 1
    done
    sleep 5
    info=$(LC_ALL=C gnome-extensions info sysbar@nyaco.cn)
    printf "%s\n" "$info"
    printf "%s\n" "$info" | grep -q "State: ACTIVE" || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    startup="$XDG_CONFIG_HOME/autostart/io.github.Nyakooo.SysBar.desktop"
    grep -q "^Exec=gnome-extensions enable sysbar@nyaco.cn$" "$startup"
    gsettings set io.github.Nyakooo.SysBar start-on-login false
    sleep 1
    grep -q "^Exec=gnome-extensions disable sysbar@nyaco.cn$" "$startup"
    gsettings set io.github.Nyakooo.SysBar start-on-login true
    sleep 1
    grep -q "^Exec=gnome-extensions enable sysbar@nyaco.cn$" "$startup"
    state=$(gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.State)
    printf "%s\n" "$state" | grep -q '\''"spacing":2,"iconSpacing":1'\'' || { echo "default spacing incorrect: $state"; exit 1; }
    gsettings set io.github.Nyakooo.SysBar module-spacing 5
    sleep 1
    state=$(gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.State)
    printf "%s\n" "$state" | grep -q '\''"spacing":5,"iconSpacing":1'\'' || { echo "custom spacing incorrect: $state"; exit 1; }
    gsettings set io.github.Nyakooo.SysBar module-spacing 0
    sleep 1
    state=$(gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.State)
    printf "%s\n" "$state" | grep -q '\''"spacing":0,"iconSpacing":1,"iconWidth":12,"iconGap":1'\'' || { echo "compact icon layout incorrect: $state"; exit 1; }
    gsettings set io.github.Nyakooo.SysBar icon-spacing 4
    sleep 1
    state=$(gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.State)
    printf "%s\n" "$state" | grep -q '\''"spacing":0,"iconSpacing":4,"iconWidth":12,"iconGap":4'\'' || { echo "custom icon spacing incorrect: $state"; exit 1; }
    gsettings set io.github.Nyakooo.SysBar icon-spacing 0
    sleep 1
    state=$(gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.State)
    printf "%s\n" "$state" | grep -q '\''"spacing":0,"iconSpacing":0,"iconWidth":12,"iconGap":0'\'' || { echo "zero icon spacing incorrect: $state"; exit 1; }
    gsettings reset io.github.Nyakooo.SysBar icon-spacing
    gsettings reset io.github.Nyakooo.SysBar module-spacing
    gjs tests/gnome-network-client.js || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    gdbus call --session --dest io.github.Nyakooo.SysBar --object-path /io/github/Nyakooo/SysBar --method io.github.Nyakooo.SysBar1.GetSnapshot | grep -q cpu_percent || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    gjs tests/gnome-probe-client.js || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    sleep 2
    if [ -n "$SYSBAR_TEST_SCREENSHOT" ]; then
        gsettings set io.github.Nyakooo.SysBar module-spacing 0
        gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.OpenMenu >/dev/null
        sleep 1
        gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.Capture "$SYSBAR_TEST_SCREENSHOT"
        gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.CloseMenu >/dev/null
        gsettings reset io.github.Nyakooo.SysBar module-spacing
    fi
    gsettings set io.github.Nyakooo.SysBar check-updates false
    sleep 1
    gsettings set io.github.Nyakooo.SysBar check-updates true
    gnome-extensions prefs sysbar@nyaco.cn
    sleep 3
    windows=$(gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.Windows)
    printf "%s\n" "$windows"
    printf "%s\n" "$windows" | grep -qi SysBar || { echo "preferences window missing"; cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    [ "$(grep -c "SysBar test release request" "$XDG_RUNTIME_DIR/shell.log")" = 1 ] || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    service_pid=$(gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.GetConnectionUnixProcessID io.github.Nyakooo.SysBar | sed -n "s/.*uint32 \([0-9][0-9]*\).*/\1/p")
    [ -n "$service_pid" ] && [ "$(readlink -f "/proc/$service_pid/exe")" = "$(pwd)/target/debug/sysbar" ] || { echo "unexpected service process"; exit 1; }
    kill "$service_pid"
    sleep 6
    new_pid=$(gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.GetConnectionUnixProcessID io.github.Nyakooo.SysBar | sed -n "s/.*uint32 \([0-9][0-9]*\).*/\1/p")
    [ "$service_pid" != "$new_pid" ] || { echo "service did not restart"; exit 1; }
    gjs tests/gnome-probe-client.js || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.Overflow
    sleep 1
    gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.Scroll
    sleep 1
    gdbus call --session --dest io.github.Nyakooo.SysBar.Test --object-path /io/github/Nyakooo/SysBar/Test --method io.github.Nyakooo.SysBar.Test.Quit
    sleep 2
    info=$(LC_ALL=C gnome-extensions info sysbar@nyaco.cn)
    printf "%s\n" "$info" | grep -q "State: INACTIVE" || { printf "%s\n" "$info"; cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    gtk-launch io.github.Nyakooo.SysBar
    sleep 4
    info=$(LC_ALL=C gnome-extensions info sysbar@nyaco.cn)
    printf "%s\n" "$info" | grep -q "State: ACTIVE" || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    sleep 2
    gjs tests/gnome-probe-client.js || { cat "$XDG_RUNTIME_DIR/shell.log"; exit 1; }
    gnome-extensions disable sysbar@nyaco.cn
    sleep 2
    if grep -E "(JS ERROR|TypeError|ReferenceError)" "$XDG_RUNTIME_DIR/shell.log"; then exit 1; fi
    echo "extension enabled, read real metrics and disabled"
'
