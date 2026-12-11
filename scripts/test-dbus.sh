#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
cargo build --locked
export GIO_USE_VFS=local
dbus-run-session -- gjs -m tests/client-retry.js
exec dbus-run-session -- sh -eu -c '
    if target/debug/sysbar status > /dev/null; then
        echo "status reported a service before startup" >&2; exit 1
    fi
    target/debug/sysbar doctor | grep "available; service idle" >/dev/null
    target/debug/sysbar serve &
    pid=$!
    trap "kill $pid 2>/dev/null || true" EXIT
    i=0
    while ! gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus --method org.freedesktop.DBus.NameHasOwner io.github.Nyakooo.SysBar | grep -q true; do
        i=$((i + 1))
        [ "$i" -lt 50 ] || { echo "service did not start" >&2; exit 1; }
        sleep 0.1
    done
    target/debug/sysbar status | grep -q "service is running"
    target/debug/sysbar doctor | grep "available; service running" >/dev/null
    xml=$(mktemp)
    gdbus introspect --xml --session --dest io.github.Nyakooo.SysBar --object-path /io/github/Nyakooo/SysBar > "$xml"
    python3 scripts/check-interface.py interfaces/io.github.Nyakooo.SysBar1.xml "$xml"
    rm -f "$xml"
    if target/debug/sysbar serve >/dev/null 2>&1; then
        echo "second service unexpectedly started" >&2
        exit 1
    fi
    gjs tests/dbus-client.js
    gjs tests/dbus-client.js --disconnect
    i=0
    while kill -0 "$pid" 2>/dev/null; do
        i=$((i + 1))
        [ "$i" -lt 42 ] || { echo "service failed to exit after client disconnect" >&2; exit 1; }
        sleep 1
    done
    wait "$pid"
    echo "single instance and idle exit verified"
'
