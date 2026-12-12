#!/usr/bin/gjs
const {Gio, GLib} = imports.gi;
const settings = new Gio.Settings({schema_id: 'io.github.Nyakooo.SysBar'});
const proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
    'io.github.Nyakooo.SysBar.Test', '/io/github/Nyakooo/SysBar/Test', 'io.github.Nyakooo.SysBar.Test', null);
const state = () => JSON.parse(proxy.call_sync('State', null, Gio.DBusCallFlags.NONE, 5000, null).deepUnpack()[0]);
const assert = (ok, message) => { if (!ok) throw Error(message); };
const before = state();
assert(before.networkIcon === 'upload-symbolic.svg' && before.labels.download.visible, 'separate network display missing');

function display(tx, rx) {
    return JSON.parse(proxy.call_sync('NetworkDisplay', new GLib.Variant('(uu)', [tx, rx]),
        Gio.DBusCallFlags.NONE, 5000, null).deepUnpack()[0]);
}

function changeSetting(key, value, ready) {
    assert(settings.set_boolean(key, value), `cannot set ${key}`);
    Gio.Settings.sync();
    const deadline = GLib.get_monotonic_time() + 5 * GLib.USEC_PER_SEC;
    while (!ready()) {
        assert(GLib.get_monotonic_time() < deadline, `panel did not apply ${key}=${value}`);
        GLib.usleep(50000);
    }
}

changeSetting('network-aggregate', true, () => {
    const current = state();
    return current.networkIcon === 'network-symbolic.svg' && !current.labels.download.visible;
});
const current = state();
if (!Number.isFinite(current.tx) || !Number.isFinite(current.rx))
    assert(current.labels.upload.text === '—', 'missing rates should show a dash');

const idle = display(0, 0);
assert(idle.up && idle.up === idle.down && idle.text === '0B', 'idle display incorrect');
const upload = display(1000, 99);
assert(upload.up && upload.up !== idle.up && upload.down === idle.down, 'upload highlight incorrect');
const download = display(99, 1000);
assert(download.up === idle.up && download.down === upload.up, 'download highlight incorrect');
const both = display(1000, 100);
assert(both.up === upload.up && both.down === upload.up, '10% threshold incorrect');
assert(display(600000, 400000).text === '1M', 'combined speed is incorrect');

changeSetting('use-color', false, () => {
    const plain = display(100, 100);
    return plain.up === idle.up && plain.down === idle.down;
});
changeSetting('use-color', true, () => display(100, 100).up === upload.up);
changeSetting('network-aggregate', false, () => {
    const separate = state();
    return separate.networkIcon === 'upload-symbolic.svg' && separate.labels.download.visible;
});
const split = display(100, 100);
assert(split.up === null && split.down === idle.down && split.text === '100B', 'split display did not reset');
print('network aggregate display verified');
