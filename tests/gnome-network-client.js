#!/usr/bin/gjs
const {Gio, GLib} = imports.gi;
const settings = new Gio.Settings({schema_id: 'io.github.Nyakooo.SysBar'});
const proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
    'io.github.Nyakooo.SysBar.Test', '/io/github/Nyakooo/SysBar/Test', 'io.github.Nyakooo.SysBar.Test', null);
const state = () => JSON.parse(proxy.call_sync('State', null, Gio.DBusCallFlags.NONE, 5000, null).deepUnpack()[0]);
const assert = (ok, message) => { if (!ok) throw Error(message); };
const before = state();
assert(before.networkIcon === 'upload-symbolic.svg' && before.labels.download.visible, 'separate network display missing');
settings.set_boolean('network-aggregate', true);
const loop = new GLib.MainLoop(null, false);
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
    try {
        const current = state();
        assert(current.networkIcon === 'network-symbolic.svg' && !current.labels.download.visible, 'combined network display missing');
        let total = current.rx + current.tx;
        let unit = 0;
        while (total >= 1000 && unit < 4) { total /= 1000; unit++; }
        assert(current.labels.upload.text === `${Math.round(total)}${['B', 'K', 'M', 'G', 'T'][unit]}`, 'combined speed is incorrect');
        settings.set_boolean('network-aggregate', false);
        print('network aggregate display verified');
        loop.quit();
    } catch (error) { printerr(error.message); imports.system.exit(1); }
    return GLib.SOURCE_REMOVE;
});
loop.run();
