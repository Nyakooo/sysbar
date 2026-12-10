#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
repo=$(pwd)
work=$(mktemp -d)
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$work"' EXIT
export HOME="$work/home space"
export XDG_DATA_HOME="$HOME/data" XDG_CONFIG_HOME="$HOME/config" XDG_STATE_HOME="$HOME/state" XDG_BIN_HOME="$HOME/bin"
mkdir -p "$HOME"
binary=${SYSBAR_BINARY:-"$repo/target/debug/sysbar"}
version=$("$binary" --version | awk '{print $2}')
./scripts/user_install.py install --binary "$binary"
./scripts/user_install.py install --binary "$binary"
# Simulate an interruption after an installation journal and one replacement.
python3 - <<'PYTEST'
import hashlib, json, os
from pathlib import Path
manifest = Path(os.environ['XDG_STATE_HOME']) / 'sysbar/install-manifest.json'
state = json.loads(manifest.read_text())
contents = b'interrupted replacement'
state['files']['bin/sysbar'].append(hashlib.sha256(contents).hexdigest())
manifest.write_text(json.dumps(state))
(Path(os.environ['XDG_BIN_HOME']) / 'sysbar').write_bytes(contents)
PYTEST
./scripts/user_install.py install --binary "$binary"
"$XDG_BIN_HOME/sysbar" --version | grep -q 'sysbar '
glib-compile-schemas --strict --dry-run "$XDG_DATA_HOME/gnome-shell/extensions/sysbar@nyaco.cn/schemas"
# Exercise activation using the installed service file and an XDG path containing spaces.
dbus-run-session -- gdbus call --session --dest io.github.Nyakooo.SysBar --object-path /io/github/Nyakooo/SysBar --method io.github.Nyakooo.SysBar1.GetVersion | grep -Fq "$version"
ext="$XDG_DATA_HOME/gnome-shell/extensions/sysbar@nyaco.cn"
./scripts/user_install.py uninstall
[ ! -e "$ext" ]
./scripts/user_install.py install --binary "$binary"
printf 'user file\n' > "$ext/custom-file"
printf '\n' >> "$ext/metadata.json"
before=$(sha256sum "$XDG_BIN_HOME/sysbar")
if ./scripts/user_install.py install --binary "$binary" >/dev/null 2>&1; then
    echo "installation overwrote a modified file" >&2; exit 1
fi
[ "$before" = "$(sha256sum "$XDG_BIN_HOME/sysbar")" ]
mkdir -p "$XDG_CONFIG_HOME/dconf"
printf 'preferences\n' > "$XDG_CONFIG_HOME/dconf/user"
./scripts/user_install.py uninstall
[ -f "$ext/metadata.json" ] && [ -f "$ext/custom-file" ]
[ ! -e "$XDG_BIN_HOME/sysbar" ]
[ "$(cat "$XDG_CONFIG_HOME/dconf/user")" = preferences ]
./scripts/user_install.py uninstall
echo "user install, activation, conflict protection and uninstall passed"
