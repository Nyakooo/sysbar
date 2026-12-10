#!/usr/bin/gjs
const {Gio, GLib} = imports.gi;
const proxy = Gio.DBusProxy.new_for_bus_sync(
    Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
    'io.github.Nyakooo.SysBar', '/io/github/Nyakooo/SysBar',
    'io.github.Nyakooo.SysBar1', null);
const call = (name) => proxy.call_sync(name, null, Gio.DBusCallFlags.NONE, 5000, null);
if (call('GetVersion').deepUnpack()[0] !== '0.1.0') throw Error('unexpected version');
call('Subscribe');
if (ARGV[0] === '--disconnect') imports.system.exit(0);
let updates = 0;
proxy.connect('g-signal', (_proxy, _sender, signal) => {
    if (signal === 'MetricsUpdated') updates++;
});
const loop = new GLib.MainLoop(null, false);
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 3, () => {
    try {
        const snapshot = call('GetSnapshot').deepUnpack()[0];
        if (!updates) throw Error('no update signal received');
        if (!snapshot.disk_total_bytes || snapshot.disk_total_bytes.deepUnpack() <= 0)
            throw Error('missing root filesystem capacity');
        if (!snapshot.cpu_percent || !snapshot.memory_total_bytes)
            throw Error('missing live CPU or memory values');
        print(`CPU ${snapshot.cpu_percent.deepUnpack()}%, memory ${snapshot.memory_total_bytes.deepUnpack()} bytes`);
        const history = proxy.call_sync('GetHistory', new GLib.Variant('(s)', ['cpu']), Gio.DBusCallFlags.NONE, 5000, null).deepUnpack()[0];
        if (history.length === 0) throw Error('CPU history is empty');
        call('Unsubscribe');
    } catch (error) {
        printerr(error.message);
        imports.system.exit(1);
    }
    loop.quit();
    return GLib.SOURCE_REMOVE;
});
loop.run();
