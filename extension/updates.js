import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

export const RELEASES_URL = 'https://github.com/Nyakooo/sysbar/releases';
const LATEST_URL = 'https://api.github.com/repos/Nyakooo/sysbar/releases/latest';

export function canInstallPackage(extensionPath) {
    return extensionPath === '/usr/share/gnome-shell/extensions/sysbar@nyaco.cn';
}

function versionParts(version) {
    const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
    return match ? match.slice(1).map(Number) : null;
}

export function newerRelease(current, tag) {
    const oldVersion = versionParts(current);
    const newVersion = versionParts(tag);
    if (!oldVersion || !newVersion) return false;
    for (let index = 0; index < 3; index++) {
        if (newVersion[index] !== oldVersion[index]) return newVersion[index] > oldVersion[index];
    }
    return false;
}

function getBytes(url, cancellable, callback, onProgress = null) {
    const session = new Soup.Session({timeout: 30, user_agent: 'SysBar'});
    const message = Soup.Message.new('GET', url);
    session.send_async(message, GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
        try {
            const stream = source.send_finish(result);
            if (message.status_code !== 200)
                throw new Error(`Download failed (HTTP ${message.status_code})`);
            const total = message.response_headers.get_content_length();
            const chunks = [];
            let received = 0;
            onProgress?.(received, total);
            const read = () => stream.read_bytes_async(65536, GLib.PRIORITY_DEFAULT, cancellable, (input, readResult) => {
                try {
                    const chunk = input.read_bytes_finish(readResult).get_data();
                    if (!chunk.length) {
                        const data = new Uint8Array(received);
                        let offset = 0;
                        for (const part of chunks) { data.set(part, offset); offset += part.length; }
                        input.close(null);
                        callback(null, new GLib.Bytes(data));
                        return;
                    }
                    received += chunk.length;
                    if (received > 20 * 1024 * 1024) throw new Error('Download is too large');
                    chunks.push(chunk);
                    onProgress?.(received, total);
                    read();
                } catch (error) {
                    try { input.close(null); } catch (_error) { /* Already closed. */ }
                    if (!cancellable?.is_cancelled()) callback(error);
                }
            });
            read();
        } catch (error) {
            if (!cancellable?.is_cancelled()) callback(error);
        }
    });
}

function packageForRelease(release, tag) {
    if (!Array.isArray(release.assets)) return null;
    let result;
    try { result = GLib.spawn_sync(null, ['/usr/bin/dpkg', '--print-architecture'], null, GLib.SpawnFlags.DEFAULT, null); }
    catch (_error) { return null; }
    const [ok, output, , status] = result;
    if (!ok || status !== 0) return null;
    const arch = new TextDecoder().decode(output).trim();
    if (!['amd64', 'arm64'].includes(arch)) return null;
    const version = tag.replace(/^v/, '');
    const filename = `sysbar_${version}_${arch}.deb`;
    if (!release.assets.some(asset => asset.name === filename) || !release.assets.some(asset => asset.name === 'SHA256SUMS')) return null;
    const base = `${RELEASES_URL.replace(/\/releases$/, '')}/releases/download/${encodeURIComponent(tag)}`;
    return {filename, packageUrl: `${base}/${filename}`, checksumUrl: `${base}/SHA256SUMS`};
}

export function downloadUpdate(download, cancellable, callback, onProgress = null) {
    getBytes(download.checksumUrl, cancellable, (error, checksums) => {
        if (error) { callback(error); return; }
        const lines = new TextDecoder().decode(checksums.get_data()).split(/\r?\n/);
        const entry = lines.map(line => /^([a-fA-F0-9]{64})\s+\*?(?:\.\/)?([^/\s]+)$/.exec(line))
            .find(match => match && match[2] === download.filename);
        if (!entry) { callback(new Error('Missing package checksum')); return; }
        getBytes(download.packageUrl, cancellable, (packageError, bytes) => {
            if (packageError) { callback(packageError); return; }
            const digest = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
            if (digest.toLowerCase() !== entry[1].toLowerCase()) { callback(new Error('Package checksum mismatch')); return; }
            try {
                const directory = GLib.build_filenamev([GLib.get_user_cache_dir(), 'sysbar', 'updates']);
                if (GLib.mkdir_with_parents(directory, 0o700) !== 0) throw new Error('Cannot create update directory');
                const file = Gio.File.new_for_path(GLib.build_filenamev([directory, download.filename]));
                file.replace_contents(bytes.get_data(), null, false, Gio.FileCreateFlags.PRIVATE, cancellable);
                callback(null, file);
            } catch (writeError) { callback(writeError); }
        }, onProgress);
    });
}

export function checkLatestRelease(current, callback, cancellable, url = LATEST_URL) {
    const session = new Soup.Session({timeout: 15, user_agent: 'SysBar'});
    const message = Soup.Message.new('GET', url);
    message.request_headers.append('Accept', 'application/vnd.github+json');
    session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
        try {
            const bytes = source.send_and_read_finish(result);
            if (message.status_code === 404) { callback({status: 'unavailable'}); return; }
            if (message.status_code !== 200 || bytes.get_size() > 2 * 1024 * 1024) throw new Error(`HTTP ${message.status_code}`);
            const release = JSON.parse(new TextDecoder().decode(bytes.get_data()));
            const tag = release.tag_name;
            if (typeof tag !== 'string' || !versionParts(tag) || release.draft || release.prerelease)
                throw new Error('Invalid release metadata');
            const status = newerRelease(current, tag) ? 'available' : 'current';
            callback({status, tag, url: `${RELEASES_URL}/tag/${encodeURIComponent(tag)}`,
                download: status === 'available' ? packageForRelease(release, tag) : null});
        } catch (error) {
            if (!cancellable?.is_cancelled()) callback({status: 'error', error: error.message});
        }
    });
}
