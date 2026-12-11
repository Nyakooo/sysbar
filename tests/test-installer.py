#!/usr/bin/env python3
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

REPO = Path(__file__).resolve().parent.parent


class InstallerTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.assets = root / 'assets'
        self.assets.mkdir()
        mockbin = root / 'bin'
        mockbin.mkdir()
        self.marker = root / 'sudo-called'
        self.arch = subprocess.check_output(['dpkg', '--print-architecture'], text=True).strip()
        self.package = f'sysbar_0.2.1_{self.arch}.deb'
        package_root = root / 'package'
        (package_root / 'DEBIAN').mkdir(parents=True)
        (package_root / 'DEBIAN/control').write_text(
            f'Package: sysbar\nVersion: 0.2.1\nArchitecture: {self.arch}\n'
            'Maintainer: Test <test@example.invalid>\nDescription: Test package\n')
        subprocess.run(['dpkg-deb', '--root-owner-group', '--build', str(package_root), str(self.assets / self.package)],
                       check=True, stdout=subprocess.DEVNULL)
        digest = hashlib.sha256((self.assets / self.package).read_bytes()).hexdigest()
        (self.assets / 'SHA256SUMS').write_text(f'{digest}  ./{self.package}\n')
        self.release({'tag_name': 'v0.2.1', 'assets': [{'name': self.package}, {'name': 'SHA256SUMS'}]})
        curl = mockbin / 'curl'
        curl.write_text('''#!/usr/bin/python3
import os, pathlib, shutil, sys
args = sys.argv[1:]
url = next(arg for arg in args if arg.startswith('https://'))
name = 'release.json' if url.endswith('/releases/latest') else url.rsplit('/', 1)[-1]
source = pathlib.Path(os.environ['SYSBAR_TEST_ASSETS']) / name
if not source.is_file(): sys.exit(22)
shutil.copyfile(source, args[args.index('-o') + 1])
''')
        curl.chmod(0o755)
        sudo = mockbin / 'sudo'
        sudo.write_text('#!/bin/sh\nprintf "%s\\n" "$*" > "$SYSBAR_TEST_MARKER"\n')
        sudo.chmod(0o755)
        gsettings = mockbin / 'gsettings'
        gsettings.write_text('#!/bin/sh\nif [ "$1" = get ]; then printf "%s\\n" "$SYSBAR_TEST_ENABLED"; else printf "%s" "$4" > "$SYSBAR_TEST_GSETTINGS"; fi\n')
        gsettings.chmod(0o755)
        self.env = {**os.environ, 'PATH': f'{mockbin}:{os.environ["PATH"]}',
                    'SYSBAR_TEST_ASSETS': str(self.assets), 'SYSBAR_TEST_MARKER': str(self.marker),
                    'SYSBAR_TEST_ENABLED': "@as []", 'SYSBAR_TEST_GSETTINGS': str(root / 'enabled'),
                    'XDG_DATA_HOME': str(root / 'data')}
        self.env.pop('DBUS_SESSION_BUS_ADDRESS', None)

    def release(self, value):
        (self.assets / 'release.json').write_text(json.dumps(value))

    def run_installer(self):
        return subprocess.run(['bash'], input=(REPO / 'scripts/install.sh').read_text(), env=self.env,
                              text=True, capture_output=True)

    def test_verified_package_reaches_installer(self):
        result = self.run_installer()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('Package checksum verified.', result.stdout)
        self.assertIn(self.package, self.marker.read_text())

    def test_marks_extension_enabled_for_gnome_session(self):
        self.env['DBUS_SESSION_BUS_ADDRESS'] = 'unix:path=/test-bus'
        self.env['XDG_CURRENT_DESKTOP'] = 'ubuntu:GNOME'
        self.env['SYSBAR_TEST_ENABLED'] = "['another-extension@example']"
        result = self.run_installer()
        self.assertEqual(result.returncode, 0, result.stderr)
        enabled = Path(self.env['SYSBAR_TEST_GSETTINGS']).read_text()
        self.assertIn('another-extension@example', enabled)
        self.assertIn('sysbar@nyaco.cn', enabled)

    def test_bad_checksum_never_installs(self):
        (self.assets / 'SHA256SUMS').write_text(f'{"0" * 64}  ./{self.package}\n')
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('checksum mismatch', result.stderr)
        self.assertFalse(self.marker.exists())

    def test_missing_release_assets_never_install(self):
        self.release({'tag_name': 'v0.2.1', 'assets': [{'name': self.package}]})
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('missing the matching DEB or SHA256SUMS', result.stderr)
        self.assertFalse(self.marker.exists())

    def test_no_release_reports_error_without_installing(self):
        (self.assets / 'release.json').unlink()
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Could not find or access the latest GitHub Release', result.stderr)
        self.assertFalse(self.marker.exists())

    def test_mismatched_package_version_never_installs(self):
        control = Path(self.temp.name) / 'package/DEBIAN/control'
        control.write_text(control.read_text().replace('Version: 0.2.1', 'Version: 0.2.0'))
        subprocess.run(['dpkg-deb', '--root-owner-group', '--build', str(control.parent.parent), str(self.assets / self.package)],
                       check=True, stdout=subprocess.DEVNULL)
        digest = hashlib.sha256((self.assets / self.package).read_bytes()).hexdigest()
        (self.assets / 'SHA256SUMS').write_text(f'{digest}  ./{self.package}\n')
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Package version does not match', result.stderr)
        self.assertFalse(self.marker.exists())

    def test_existing_user_extension_is_preserved(self):
        (Path(self.env['XDG_DATA_HOME']) / 'gnome-shell/extensions/sysbar@nyaco.cn').mkdir(parents=True)
        result = self.run_installer()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('user-level SysBar extension exists', result.stderr)
        self.assertFalse(self.marker.exists())


if __name__ == '__main__':
    unittest.main()
