#!/usr/bin/gjs
const {Gio, GLib} = imports.gi;
const proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
    'io.github.Nyakooo.SysBar.Test', '/io/github/Nyakooo/SysBar/Test', 'io.github.Nyakooo.SysBar.Test', null);
const call = name => proxy.call_sync(name, null, Gio.DBusCallFlags.NONE, 5000, null);
const state = () => JSON.parse(call('State').deepUnpack()[0]);
const assert = (test, message) => { if (!test) throw Error(message); };
let current = state();
assert(current.present, 'indicator missing');
assert(/^(CPU )?\d+%$/.test(current.labels.cpu.text), `CPU value not shown: ${current.labels.cpu.text}`);
assert(/^(RAM )?\d+%$/.test(current.labels.memory.text), `memory value not shown: ${current.labels.memory.text}`);
assert(current.position === 'right', `wrong initial position: ${current.position}`);
call('OpenMenu');
assert(state().menuOpen, 'menu did not open');
const settings = new Gio.Settings({schema_id: 'io.github.Nyakooo.SysBar'});
settings.set_boolean('show-text', false);
settings.set_string('chart-type', 'cpu');
settings.set_boolean('show-cpu', false);
settings.set_boolean('show-fan', true);
Gio.Settings.sync();
const loop = new GLib.MainLoop(null, false);
const later = (seconds, task) => GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
    try { task(); } catch (error) { printerr(error.message); imports.system.exit(1); }
    return GLib.SOURCE_REMOVE;
});
later(4, () => {
    current = state();
    assert(current.historyCounts[0] > 0, `CPU chart did not receive history: ${JSON.stringify(current)}`);
    assert(!current.labels.cpu.visible, 'CPU did not hide');
    settings.set_string('panel-position', 'left');
    call('CloseMenu');
    later(2, () => {
        assert(state().position === 'left', 'position did not change');
        settings.set_boolean('monitor-cpu', false);
        later(3, () => {
            assert(state().labels.cpu.text === '—', 'CPU collection did not stop');
            settings.set_boolean('monitor-cpu', true);
            settings.set_string('chart-type', 'network');
            settings.set_boolean('show-cpu', true);
            settings.set_boolean('show-fan', false);
            settings.set_string('panel-position', 'right');
            const deadline = GLib.get_monotonic_time() + 8 * GLib.USEC_PER_SEC;
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
                current = state();
                if (!/^(CPU )?\d+%$/.test(current.labels.cpu.text)) {
                    if (GLib.get_monotonic_time() < deadline)
                        return GLib.SOURCE_CONTINUE;
                    printerr('CPU collection did not resume');
                    imports.system.exit(1);
                }
                try {
                    assert(current.position === 'right', 'position did not reset');
                    assert(current.labels.cpu.visible, 'values should remain visible');
                    settings.reset('show-text');
                    print('live panel, history, monitoring and position verified');
                    loop.quit();
                } catch (error) {
                    printerr(error.message);
                    imports.system.exit(1);
                }
                return GLib.SOURCE_REMOVE;
            });
        });
    });
});
loop.run();
