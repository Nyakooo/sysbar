#!/usr/bin/env python3
"""Install or remove the development build in the current user's XDG directories."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile

UUID = "sysbar@nyaco.cn"
SERVICE = "io.github.Nyakooo.SysBar.service"
REPO = Path(__file__).resolve().parent.parent


def digest(data):
    return hashlib.sha256(data).hexdigest()


def xdg(name, default):
    value = Path(os.environ.get(name, str(default)))
    if not value.is_absolute() or "\n" in str(value) or "\r" in str(value):
        raise ValueError(f"{name} must be an absolute single-line path")
    return value


def atomic_write(path, data, mode=0o644):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temporary = tempfile.mkstemp(prefix=".sysbar-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        os.chmod(temporary, mode)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def roots():
    home = Path.home()
    return {
        "data": xdg("XDG_DATA_HOME", home / ".local/share"),
        "config": xdg("XDG_CONFIG_HOME", home / ".config"),
        "bin": xdg("XDG_BIN_HOME", home / ".local/bin"),
        "state": xdg("XDG_STATE_HOME", home / ".local/state"),
    }


def destination(roots_map, key):
    slot, separator, name = key.partition("/")
    path = Path(name)
    if not separator or slot not in ("data", "config", "bin") or path.is_absolute() or ".." in path.parts:
        raise ValueError(f"invalid manifest path: {key}")
    return roots_map[slot] / path


def read_manifest(path, roots_map):
    if not path.exists():
        return {"roots": {k: str(v) for k, v in roots_map.items()}, "files": {}}
    data = json.loads(path.read_text())
    if data.get("roots") != {k: str(v) for k, v in roots_map.items()} or not isinstance(data.get("files"), dict):
        raise ValueError("installation manifest does not match the current XDG directories")
    for key, hashes in data["files"].items():
        destination(roots_map, key)
        if not isinstance(hashes, list) or not all(isinstance(v, str) and len(v) == 64 for v in hashes):
            raise ValueError("invalid installation manifest")
    return data


def make_payload(binary, roots_map, temporary):
    binary_path = roots_map["bin"] / "sysbar"
    if any(c in str(binary_path) for c in "\n\r"):
        raise ValueError("binary path contains a newline")
    # D-Bus service Exec uses shell-style argument quoting; no shell is invoked.
    service = f"[D-BUS Service]\nName=io.github.Nyakooo.SysBar\nExec={shlex.quote(str(binary_path))} serve\nSystemdService=sysbar.service\n"
    systemd_path = str(binary_path).replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%").replace("$", "$$")
    unit = f'[Unit]\nDescription=SysBar system monitoring service\n\n[Service]\nType=dbus\nBusName=io.github.Nyakooo.SysBar\nExecStart="{systemd_path}" serve\nRestart=on-failure\nRestartSec=5\n'
    payload = {
        "bin/sysbar": (binary.read_bytes(), 0o755),
        f"data/dbus-1/services/{SERVICE}": (service.encode(), 0o644),
        "config/systemd/user/sysbar.service": (unit.encode(), 0o644),
        "data/applications/io.github.Nyakooo.SysBar.desktop": ((REPO / "packaging/io.github.Nyakooo.SysBar.desktop").read_bytes(), 0o644),
        "data/icons/hicolor/scalable/apps/io.github.Nyakooo.SysBar.svg": ((REPO / "assets/logo.svg").read_bytes(), 0o644),
    }
    source = REPO / "extension"
    for path in sorted(source.rglob("*")):
        if path.is_file() and path.name != "gschemas.compiled":
            payload[f"data/gnome-shell/extensions/{UUID}/{path.relative_to(source).as_posix()}"] = (path.read_bytes(), 0o644)
    schemas = temporary / "schemas"
    shutil.copytree(source / "schemas", schemas, ignore=shutil.ignore_patterns("gschemas.compiled"))
    subprocess.run(["glib-compile-schemas", "--strict", str(schemas)], check=True)
    payload[f"data/gnome-shell/extensions/{UUID}/schemas/gschemas.compiled"] = ((schemas / "gschemas.compiled").read_bytes(), 0o644)
    return payload


def install(binary, roots_map, manifest_path):
    if (Path("/usr/share/gnome-shell/extensions") / UUID).exists():
        raise ValueError("a system-wide SysBar extension already exists; remove it before user installation")
    extension_dir = roots_map["data"] / "gnome-shell/extensions" / UUID
    if extension_dir.exists() and not manifest_path.exists():
        raise ValueError(f"an unmanaged extension already exists: {extension_dir}")
    manifest = read_manifest(manifest_path, roots_map)
    with tempfile.TemporaryDirectory(prefix="sysbar-install-") as temp:
        payload = make_payload(binary, roots_map, Path(temp))
    old = manifest["files"]
    all_keys = set(old) | set(payload)
    for key in sorted(all_keys):
        path = destination(roots_map, key)
        if path.is_symlink() or (path.exists() and (not path.is_file() or digest(path.read_bytes()) not in old.get(key, []))):
            raise ValueError(f"refusing to replace a modified or unmanaged file: {path}")
    # Save both possible hashes first. A retry after interruption can recognize either state.
    pending = {key: sorted(set(old.get(key, []) + ([digest(payload[key][0])] if key in payload else []))) for key in all_keys}
    manifest["files"] = pending
    atomic_write(manifest_path, (json.dumps(manifest, indent=2) + "\n").encode(), 0o600)
    for key, (data, mode) in sorted(payload.items()):
        atomic_write(destination(roots_map, key), data, mode)
    for key in sorted(set(old) - set(payload)):
        path = destination(roots_map, key)
        if path.is_file() and not path.is_symlink():
            path.unlink()
    manifest["files"] = {key: [digest(data)] for key, (data, _) in payload.items()}
    atomic_write(manifest_path, (json.dumps(manifest, indent=2) + "\n").encode(), 0o600)
    print("Installed for the current user. Enable with: gnome-extensions enable " + UUID)
    print("If GNOME does not discover the extension, sign out and sign back in.")


def uninstall(roots_map, manifest_path):
    if not manifest_path.exists():
        print("No managed user installation found.")
        return
    manifest = read_manifest(manifest_path, roots_map)
    remaining = {}
    directories = set()
    extension_dir = roots_map["data"] / "gnome-shell/extensions" / UUID
    for key, hashes in sorted(manifest["files"].items()):
        path = destination(roots_map, key)
        if path.is_symlink() or (path.exists() and (not path.is_file() or digest(path.read_bytes()) not in hashes)):
            print(f"Preserved modified file: {path}", file=sys.stderr)
            remaining[key] = hashes
        elif path.is_file():
            path.unlink()
        parent = path.parent
        while parent == extension_dir or extension_dir in parent.parents:
            directories.add(parent)
            parent = parent.parent
    for directory in sorted(directories, key=lambda p: len(p.parts), reverse=True):
        try:
            directory.rmdir()
        except OSError:
            pass
    if remaining:
        manifest["files"] = remaining
        atomic_write(manifest_path, (json.dumps(manifest, indent=2) + "\n").encode(), 0o600)
    else:
        manifest_path.unlink()
    print("Removed managed files. User preferences were preserved.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["install", "uninstall"])
    parser.add_argument("--binary", type=Path, default=REPO / "target/release/sysbar")
    args = parser.parse_args()
    root = roots()
    manifest = root["state"] / "sysbar/install-manifest.json"
    if args.action == "install":
        install(args.binary, root, manifest)
    else:
        uninstall(root, manifest)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"sysbar: {error}")
