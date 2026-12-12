#!/usr/bin/gjs
const {Gio, GLib} = imports.gi;
const proxy = Gio.DBusProxy.new_for_bus_sync(
    Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
    'io.github.Nyakooo.SysBar', '/io/github/Nyakooo/SysBar',
    'io.github.Nyakooo.SysBar1', null);
const call = (name) => proxy.call_sync(name, null, Gio.DBusCallFlags.NONE, 5000, null);
if (call('GetVersion').deepUnpack()[0] !== '0.3.4') throw Error('unexpected version');
call('Subscribe');
const configure = (metrics, interfaces, mount, memoryInterval = 2) => proxy.call_sync('SetConfig', new GLib.Variant('(asassaus)', [metrics, interfaces, mount, [1, 1, memoryInterval, 2, 5, 5, 10, 15], '']), Gio.DBusCallFlags.NONE, 5000, null);
if (ARGV[0] === '--disconnect') imports.system.exit(0);
configure(['memory', 'network', 'disk'], ['lo'], '/');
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
        if (snapshot.cpu_percent || !snapshot.memory_total_bytes || !snapshot.network_rx_bytes_total)
            throw Error('monitor configuration or selected interface was not applied');
        configure(['cpu', 'memory', 'network', 'disk', 'temperature', 'fan', 'battery'], [], '/');
        return GLib.SOURCE_REMOVE;
    } catch (error) {
        printerr(error.message);
        imports.system.exit(1);
    }
    loop.quit();
    return GLib.SOURCE_REMOVE;
});
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 6, () => {
    try {
        const snapshot = call('GetSnapshot').deepUnpack()[0];
        if (!snapshot.cpu_percent || !snapshot.memory_total_bytes) throw Error('CPU did not resume');
        const capabilities = call('GetCapabilities').deepUnpack()[0];
        if (!capabilities.includes('cpu') || !capabilities.includes('memory')) throw Error('missing capabilities');
        const history = proxy.call_sync('GetHistory', new GLib.Variant('(s)', ['cpu']), Gio.DBusCallFlags.NONE, 5000, null).deepUnpack()[0];
        if (history.length === 0) throw Error('CPU history is empty');
        configure(['memory'], [], '/', 300);
        print('configuration, live CPU, memory and history verified');
    } catch (error) { printerr(error.message); imports.system.exit(1); }
    return GLib.SOURCE_REMOVE;
});
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 8, () => {
    const snapshot = call('GetSnapshot').deepUnpack()[0];
    if (!snapshot.memory_total_bytes || snapshot.cpu_percent) {
        printerr('memory-only configuration was not published');
        imports.system.exit(1);
    }
    updates = 0;
    return GLib.SOURCE_REMOVE;
});
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 11, () => {
    if (updates) {
        printerr(`received ${updates} update signals between memory samples`);
        imports.system.exit(1);
    }
    call('Unsubscribe');
    print('no redundant update signals between memory samples');
    loop.quit();
    return GLib.SOURCE_REMOVE;
});
loop.run();
