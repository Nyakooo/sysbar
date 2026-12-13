import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {canInstallPackage, checkLatestRelease, downloadUpdate, newerRelease} from '../extension/updates.js';

function assert(condition, message) { if (!condition) throw new Error(message); }
assert(newerRelease('0.2.9', 'v0.2.10'), 'numeric version ordering');
assert(!newerRelease('0.2.0', 'v0.2.0'), 'same version');
assert(!newerRelease('0.2.0', 'v0.1.9'), 'older version');
assert(!newerRelease('0.2.0', 'v0.3.0-beta'), 'prerelease version');
assert(canInstallPackage('/usr/share/gnome-shell/extensions/sysbar@nyaco.cn'), 'system install can update');
assert(!canInstallPackage('/home/user/.local/share/gnome-shell/extensions/sysbar@nyaco.cn'), 'user install must not offer system update');
const cases = [['incomplete', 'available'], ['new', 'available'], ['same', 'current'], ['old', 'current'], ['missing', 'unavailable'], ['oversized', 'error'], ['bad', 'error'], ['prerelease', 'error']];
const loop = new GLib.MainLoop(null, false);
const cancellable = new Gio.Cancellable();
function next() {
    if (!cases.length) {
        const download = {filename: 'sysbar_0.3.0_amd64.deb', packageUrl: `${ARGV[0]}/package`, checksumUrl: `${ARGV[0]}/bad-checksums`};
        downloadUpdate(download, cancellable, error => {
            try { assert(error?.message === 'Package checksum mismatch', 'bad checksum must be rejected'); }
            catch (failure) { printerr(failure.message); imports.system.exit(1); }
            download.checksumUrl = `${ARGV[0]}/checksums`;
            const progress = [];
            downloadUpdate(download, cancellable, (failure, file) => {
                try {
                    assert(!failure && file.query_exists(null), 'valid package must download');
                    const [, content] = file.load_contents(null);
                    assert(new TextDecoder().decode(content) === 'test package', 'downloaded package contents');
                    assert(progress.some(([received, total]) => received === 12 && total === 12), 'download progress');
                    download.packageUrl = `${ARGV[0]}/package-nolength`;
                    const unknownProgress = [];
                    downloadUpdate(download, cancellable, unknownError => {
                        try {
                            assert(!unknownError && unknownProgress.some(([received, total]) => received === 12 && total <= 0), 'unknown-size download progress');
                            print('release update checks, verified download and progress passed');
                            loop.quit();
                        } catch (error) { printerr(error.message); imports.system.exit(1); }
                    }, (received, total) => unknownProgress.push([received, total]));
                } catch (error) { printerr(error.message); imports.system.exit(1); }
            }, (received, total) => progress.push([received, total]));
        });
        return;
    }
    const [path, expected] = cases.shift();
    checkLatestRelease('0.2.0', result => {
        try {
            assert(result.status === expected, `${path}: expected ${expected}, got ${result.status}`);
            if (path === 'new') {
                assert(result.url === 'https://github.com/Nyakooo/sysbar/releases/tag/v0.3.0', 'release link');
                const [, arch] = GLib.spawn_sync(null, ['/usr/bin/dpkg', '--print-architecture'], null, GLib.SpawnFlags.DEFAULT, null);
                assert(result.download?.filename === `sysbar_0.3.0_${new TextDecoder().decode(arch).trim()}.deb`, 'matching package');
            }
            if (path === 'incomplete') assert(!result.download, 'incomplete release must not offer package download');
            next();
        } catch (error) { printerr(error.message); imports.system.exit(1); }
    }, cancellable, `${ARGV[0]}/${path}`);
}
next();
loop.run();
