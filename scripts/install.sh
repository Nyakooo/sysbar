#!/usr/bin/env bash
set -euo pipefail

repo='Nyakooo/sysbar'
api="https://api.github.com/repos/$repo/releases/latest"

fail() { printf 'SysBar: %s\n' "$*" >&2; exit 1; }
for cmd in curl python3 dpkg dpkg-deb sudo apt-get; do
    command -v "$cmd" >/dev/null 2>&1 || fail "Missing required command: $cmd"
done

arch=$(dpkg --print-architecture)
case "$arch" in amd64|arm64) ;; *) fail "Unsupported architecture: $arch (supported: amd64, arm64)" ;; esac
user_data=${XDG_DATA_HOME:-"$HOME/.local/share"}
if [ -e "$user_data/gnome-shell/extensions/sysbar@nyaco.cn" ] || [ -L "$user_data/gnome-shell/extensions/sysbar@nyaco.cn" ]; then
    fail 'A user-level SysBar extension exists. Remove that installation before installing the system package.'
fi

work=$(mktemp -d)
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" "$work"' EXIT
if ! curl -fsSL --connect-timeout 15 --max-time 60 -H 'Accept: application/vnd.github+json' -H 'User-Agent: SysBar-installer' "$api" -o "$work/release.json"; then
    fail 'Could not find or access the latest GitHub Release. Check the network and whether a stable release has been published.'
fi

tag=$(python3 - "$work/release.json" "$arch" <<'PY'
import json, re, sys
try:
    with open(sys.argv[1], encoding='utf-8') as stream:
        release = json.load(stream)
    tag = release['tag_name']
    if not isinstance(tag, str) or not re.fullmatch(r'v\d+\.\d+\.\d+', tag) or release.get('draft') or release.get('prerelease'):
        raise ValueError('invalid stable release tag')
    package = f"sysbar_{tag[1:]}_{sys.argv[2]}.deb"
    assets = {item.get('name') for item in release.get('assets', []) if isinstance(item, dict)}
    if package not in assets or 'SHA256SUMS' not in assets:
        raise ValueError('release is missing the matching DEB or SHA256SUMS')
    print(tag)
except (OSError, ValueError, KeyError, TypeError) as error:
    print(f'SysBar: Invalid release: {error}', file=sys.stderr)
    sys.exit(1)
PY
) || exit 1

package="sysbar_${tag#v}_${arch}.deb"
base="https://github.com/$repo/releases/download/$tag"
printf 'Downloading SysBar %s (%s)...\n' "$tag" "$arch"
curl -fL --connect-timeout 15 --max-time 300 "$base/$package" -o "$work/$package"
curl -fsSL --connect-timeout 15 --max-time 60 "$base/SHA256SUMS" -o "$work/SHA256SUMS"
python3 - "$work/SHA256SUMS" "$work/$package" "$package" <<'PY'
import hashlib, re, sys
try:
    with open(sys.argv[1], encoding='utf-8') as stream:
        lines = stream.read().splitlines()
    entries = [m.group(1).lower() for line in lines if (m := re.fullmatch(r'([a-fA-F0-9]{64})\s+\*?(?:\./)?([^/\s]+)', line)) and m.group(2) == sys.argv[3]]
    if len(entries) != 1:
        raise ValueError('matching checksum is missing or duplicated')
    digest = hashlib.sha256()
    with open(sys.argv[2], 'rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    if digest.hexdigest() != entries[0]:
        raise ValueError('package checksum mismatch')
except (OSError, ValueError) as error:
    print(f'SysBar: Verification failed: {error}', file=sys.stderr)
    sys.exit(1)
print('Package checksum verified.')
PY
[ "$(dpkg-deb -f "$work/$package" Package)" = sysbar ] || fail 'Package name does not match.'
[ "$(dpkg-deb -f "$work/$package" Version)" = "${tag#v}" ] || fail 'Package version does not match the release.'
[ "$(dpkg-deb -f "$work/$package" Architecture)" = "$arch" ] || fail 'Package architecture does not match.'

printf 'Installing SysBar. Administrator authentication may be required.\n'
sudo apt-get install -y --reinstall "$work/$package"

if [ -n "${DBUS_SESSION_BUS_ADDRESS:-}" ] && [[ ":${XDG_CURRENT_DESKTOP:-}:" == *:GNOME:* ]] && command -v gsettings >/dev/null 2>&1; then
    if python3 - <<'PY'
import ast, subprocess, sys
uuid = 'sysbar@nyaco.cn'
try:
    output = subprocess.check_output(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], text=True)
    value = output.strip()
    if value.startswith('@as '):
        value = value[4:]
    enabled = ast.literal_eval(value)
    if not isinstance(enabled, list) or not all(isinstance(item, str) for item in enabled):
        raise ValueError('unexpected enabled-extensions value')
    if uuid not in enabled:
        enabled.append(uuid)
        subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', repr(enabled)], check=True)
except (OSError, ValueError, SyntaxError, subprocess.CalledProcessError) as error:
    print(f'SysBar: Could not enable extension automatically: {error}', file=sys.stderr)
    sys.exit(1)
PY
    then
        printf 'SysBar is marked as enabled. Sign out and back in to load the installed extension.\n'
    else
        printf 'Installation succeeded. Sign out and back in, then enable sysbar@nyaco.cn with GNOME Extensions.\n'
    fi
else
    printf 'Installation succeeded. In a GNOME session, sign out and back in, then enable sysbar@nyaco.cn with GNOME Extensions.\n'
fi
