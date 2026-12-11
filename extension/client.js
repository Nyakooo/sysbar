import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {unpackSnapshot} from './formatter.js';

const NAME = 'io.github.Nyakooo.SysBar';
const PATH = '/io/github/Nyakooo/SysBar';
const IFACE = 'io.github.Nyakooo.SysBar1';

export class Client {
    constructor(onUpdate, settings, version) {
        this._version = version;
        this._settings = settings;
        this._subscribed = false;
        this._locked = false;
        this._onBattery = false;
        this._powerProxy = null;
        this._powerSignal = 0;
        this._configChanged = settings.connect('changed', () => this._sendConfig());
        this._onUpdate = onUpdate;
        this._cancellable = new Gio.Cancellable();
        this._proxy = null;
        this._owner = null;
        this._inFlight = false;
        this._snapshotPending = false;
        this._retry = 0;
        this._delay = 1;
        Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.DO_NOT_AUTO_START,
            null, 'org.freedesktop.UPower', '/org/freedesktop/UPower', 'org.freedesktop.UPower', this._cancellable,
            (_source, result) => {
                try {
                    const proxy = Gio.DBusProxy.new_for_bus_finish(result);
                    if (this._cancellable.is_cancelled()) return;
                    this._powerProxy = proxy;
                    const update = () => {
                        this._onBattery = proxy.get_cached_property('OnBattery')?.deepUnpack() ?? false;
                        this._sendConfig();
                    };
                    this._powerSignal = proxy.connect('g-properties-changed', update);
                    update();
                } catch (_error) { /* UPower is optional. */ }
            });
        this._watch = Gio.bus_watch_name(Gio.BusType.SESSION, NAME,
            Gio.BusNameWatcherFlags.AUTO_START,
            (_connection, _name, owner) => this._appeared(owner),
            () => {
                this._owner = null;
                this._connectionFailed();
            });
    }

    _appeared(owner) {
        if (this._cancellable.is_cancelled())
            return;
        this._cancelRetry();
        this._owner = owner;
        this._delay = 1;
        this._connect(owner);
    }

    _connect(owner) {
        Gio.DBusProxy.new_for_bus(Gio.BusType.SESSION, Gio.DBusProxyFlags.DO_NOT_AUTO_START,
            null, NAME, PATH, IFACE, this._cancellable, (_source, result) => {
                try {
                    const proxy = Gio.DBusProxy.new_for_bus_finish(result);
                    if (this._cancellable.is_cancelled() || this._owner !== owner)
                        return;
                    if (proxy.g_name_owner !== owner)
                        throw new Error('service owner changed during connection');
                    this._proxy = proxy;
                    this._signal = proxy.connect('g-signal', (_proxy, _sender, signal) => {
                        if (signal === 'MetricsUpdated')
                            this._getSnapshot();
                    });
                    proxy.call('GetVersion', null, Gio.DBusCallFlags.NONE, 5000, this._cancellable,
                        (_proxy, versionResult) => {
                            try {
                                const [remote] = proxy.call_finish(versionResult).deepUnpack();
                                if (this._cancellable.is_cancelled() || proxy !== this._proxy) return;
                                const expected = this._version.split('.');
                                const actual = remote.split('.');
                                if (expected[0] !== actual[0] || (expected[0] === '0' && expected[1] !== actual[1]))
                                    throw new Error(`incompatible core version ${remote}`);
                                proxy.call('Subscribe', null, Gio.DBusCallFlags.NONE, 5000, this._cancellable,
                                    (_source, callResult) => {
                                        try {
                                            proxy.call_finish(callResult);
                                            if (this._cancellable.is_cancelled() || proxy !== this._proxy) return;
                                            this._delay = 1;
                                            this._subscribed = true;
                                            this._sendConfig();
                                            this._getSnapshot();
                                        } catch (error) {
                                            if (!this._cancellable.is_cancelled() && proxy === this._proxy) {
                                                console.warn(`SysBar subscription failed: ${error.message}`);
                                                this._connectionFailed();
                                            }
                                        }
                                    });
                            } catch (error) {
                                if (!this._cancellable.is_cancelled() && proxy === this._proxy) {
                                    console.warn(`SysBar version check failed: ${error.message}`);
                                    this._connectionFailed();
                                }
                            }
                        });
                } catch (error) {
                    if (!this._cancellable.is_cancelled() && this._owner === owner) {
                        console.warn(`SysBar connection failed: ${error.message}`);
                        this._connectionFailed();
                    }
                }
            });
    }

    _getSnapshot() {
        if (!this._subscribed)
            return;
        if (this._inFlight) {
            this._snapshotPending = true;
            return;
        }
        this._snapshotPending = false;
        const proxy = this._proxy;
        this._inFlight = true;
        proxy.call('GetSnapshot', null, Gio.DBusCallFlags.NONE, 5000, this._cancellable,
            (_proxy, result) => {
                if (this._cancellable.is_cancelled() || proxy !== this._proxy)
                    return;
                this._inFlight = false;
                try {
                    this._onUpdate(unpackSnapshot(proxy.call_finish(result)));
                } catch (error) {
                    if (!this._cancellable.is_cancelled() && proxy === this._proxy)
                        console.warn(`SysBar snapshot failed: ${error.message}`);
                }
                if (this._snapshotPending)
                    this._getSnapshot();
            });
    }

    setLocked(locked) {
        if (this._locked !== locked) { this._locked = locked; this._sendConfig(); }
    }

    _sendConfig() {
        if (!this._proxy || !this._subscribed) return;
        const metrics = ['cpu', 'memory', 'network', 'disk', 'temperature', 'fan', 'battery', 'gpu']
            .filter(name => this._settings.get_boolean(`monitor-${name}`));
        const interfaces = this._settings.get_strv('network-interfaces');
        const save = this._settings.get_boolean('power-save-mode') || (this._locked && this._settings.get_boolean('reduce-on-lock')) || (this._onBattery && this._settings.get_boolean('reduce-on-battery'));
        const intervals = ['cpu', 'network', 'memory', 'disk-io', 'temperature', 'gpu', 'disk-capacity', 'battery'].map(name => Math.min(300, this._settings.get_int(`interval-${name}`) * (save ? 3 : 1)));
        this._proxy.call('SetConfig', new GLib.Variant('(asassaus)', [metrics, interfaces, this._settings.get_string('disk-mount'), intervals, this._settings.get_string('temperature-sensor')]), Gio.DBusCallFlags.NONE, 5000, this._cancellable,
            (proxy, result) => { try { proxy.call_finish(result); } catch (error) { if (!this._cancellable.is_cancelled()) console.warn(`SysBar configuration failed: ${error.message}`); } });
    }

    getHistory(metric, callback) {
        const proxy = this._proxy;
        if (!proxy) return;
        proxy.call('GetHistory', new GLib.Variant('(s)', [metric]), Gio.DBusCallFlags.NONE, 5000, this._cancellable,
            (_source, result) => {
                try {
                    const points = proxy.call_finish(result).deepUnpack()[0];
                    if (!this._cancellable.is_cancelled() && proxy === this._proxy) callback(points);
                } catch (error) {
                    if (!this._cancellable.is_cancelled()) console.warn(`SysBar history failed: ${error.message}`);
                }
            });
    }

    _connectionFailed() {
        if (this._cancellable.is_cancelled())
            return;
        this._clearProxy();
        this._onUpdate(null);
        if (this._retry)
            return;
        const delay = this._delay;
        this._delay = Math.min(this._delay * 2, 60);
        this._retry = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, delay, () => {
            this._retry = 0;
            if (this._owner) {
                this._connect(this._owner);
                return GLib.SOURCE_REMOVE;
            }
            Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
                'org.freedesktop.DBus', 'StartServiceByName', new GLib.Variant('(su)', [NAME, 0]),
                null, Gio.DBusCallFlags.NONE, 5000, this._cancellable, (bus, result) => {
                    try {
                        bus.call_finish(result);
                    } catch (_error) {
                        if (!this._cancellable.is_cancelled() && !this._owner)
                            this._connectionFailed();
                    }
                });
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelRetry() {
        if (this._retry) {
            GLib.source_remove(this._retry);
            this._retry = 0;
        }
    }

    _clearProxy() {
        if (this._proxy && this._signal)
            this._proxy.disconnect(this._signal);
        this._signal = 0;
        this._subscribed = false;
        this._proxy = null;
        this._inFlight = false;
        this._snapshotPending = false;
    }

    destroy() {
        this._cancelRetry();
        this._settings.disconnect(this._configChanged);
        if (this._powerProxy && this._powerSignal) this._powerProxy.disconnect(this._powerSignal);
        this._powerProxy = null;
        Gio.bus_unwatch_name(this._watch);
        if (this._proxy) {
            this._proxy.call('Unsubscribe', null, Gio.DBusCallFlags.NONE, 5000, null,
                (proxy, result) => {
                    try { proxy.call_finish(result); } catch (_error) { /* Service may already be gone. */ }
                });
        }
        this._clearProxy();
        this._cancellable.cancel();
    }
}
