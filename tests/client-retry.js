import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Client} from '../extension/client.js';

const name = 'io.github.Nyakooo.SysBar';
const path = '/io/github/Nyakooo/SysBar';
const loop = new GLib.MainLoop(null, false);
const [ok, contents] = GLib.file_get_contents('interfaces/io.github.Nyakooo.SysBar1.xml');
if (!ok)
    throw new Error('Cannot load the SysBar interface');

let versionCalls = 0;
let snapshotCalls = 0;
const service = Gio.DBusExportedObject.wrapJSObject(new TextDecoder().decode(contents), {
    GetVersionAsync(_params, invocation) {
        if (++versionCalls === 1)
            invocation.return_dbus_error('io.github.Nyakooo.SysBar.TemporaryError', 'Try again');
        else
            invocation.return_value(new GLib.Variant('(s)', ['0.3.1']));
    },
    Subscribe() {},
    Unsubscribe() {},
    SetConfig() {},
    GetSnapshot() {
        if (++snapshotCalls === 1) {
            service.emit_signal('MetricsUpdated', null);
            return {cpu_percent: new GLib.Variant('d', 41)};
        }
        return {cpu_percent: new GLib.Variant('d', 42)};
    },
});

const settings = {
    connect: () => 0,
    disconnect() {},
    get_boolean: () => false,
    get_strv: () => [],
    get_int: () => 1,
    get_string: () => '',
};
let recovered = false;
let client;
const owner = Gio.bus_own_name(Gio.BusType.SESSION, name, Gio.BusNameOwnerFlags.NONE,
    connection => service.export(connection, path),
    () => {
        client = new Client(snapshot => {
            if (snapshot?.cpu_percent === 42) {
                recovered = true;
                loop.quit();
            }
        }, settings, '0.3.1');
    }, () => loop.quit());
const timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 6, () => {
    loop.quit();
    return GLib.SOURCE_CONTINUE;
});
loop.run();
GLib.source_remove(timeout);
client?.destroy();
Gio.bus_unown_name(owner);
service.unexport();

if (versionCalls !== 2)
    throw new Error(`Expected recovery after one failed GetVersion, saw ${versionCalls} calls`);
if (!recovered || snapshotCalls !== 2)
    throw new Error(`Expected a follow-up read after an in-flight update, saw ${snapshotCalls} reads`);
print('same-owner handshake retry and in-flight snapshot update verified');
