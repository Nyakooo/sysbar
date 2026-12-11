#!/usr/bin/gjs
const {Gio, GLib} = imports.gi;
const proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
    'io.github.Nyakooo.SysBar', '/io/github/Nyakooo/SysBar', 'io.github.Nyakooo.SysBar1', null);
proxy.call_sync('Subscribe', null, Gio.DBusCallFlags.NONE, 5000, null);
proxy.call_sync('SetConfig', new GLib.Variant('(asassaus)', [['cpu', 'memory', 'network', 'disk', 'temperature'], [], '/', [2, 2, 2, 2, 5, 5, 10, 15], '']), Gio.DBusCallFlags.NONE, 5000, null);
const loop = new GLib.MainLoop(null, false);
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Number(ARGV[0]), () => {
    try { proxy.call_sync('Unsubscribe', null, Gio.DBusCallFlags.NONE, 5000, null); } catch (_) {}
    loop.quit();
    return GLib.SOURCE_REMOVE;
});
loop.run();
