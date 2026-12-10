import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {unpackSnapshot} from './formatter.js';

const NAME = 'io.github.Nyakooo.SysBar';
const PATH = '/io/github/Nyakooo/SysBar';
const IFACE = 'io.github.Nyakooo.SysBar1';

export class Client {
    constructor(onUpdate) {
        this._onUpdate = onUpdate;
        this._cancellable = new Gio.Cancellable();
        this._proxy = null;
        this._inFlight = false;
        this._retry = 0;
        this._delay = 1;
        this._watch = Gio.bus_watch_name(Gio.BusType.SESSION, NAME,
            Gio.BusNameWatcherFlags.AUTO_START,
            (_connection, _name, owner) => this._appeared(owner),
            () => this._vanished());
    }

    _appeared(owner) {
        if (this._cancellable.is_cancelled())
            return;
        this._cancelRetry();
        this._delay = 1;
        Gio.DBusProxy.new_for_bus(Gio.BusType.SESSION, Gio.DBusProxyFlags.DO_NOT_AUTO_START,
            null, NAME, PATH, IFACE, this._cancellable, (_source, result) => {
                try {
                    const proxy = Gio.DBusProxy.new_for_bus_finish(result);
                    if (this._cancellable.is_cancelled() || proxy.g_name_owner !== owner)
                        return;
                    this._proxy = proxy;
                    this._signal = proxy.connect('g-signal', (_proxy, _sender, signal) => {
                        if (signal === 'MetricsUpdated')
                            this._getSnapshot();
                    });
                    proxy.call('Subscribe', null, Gio.DBusCallFlags.NONE, 5000, this._cancellable,
                        (_proxy, callResult) => {
                            try {
                                proxy.call_finish(callResult);
                                this._getSnapshot();
                            } catch (error) {
                                if (!this._cancellable.is_cancelled()) {
                                    console.warn(`SysBar subscription failed: ${error.message}`);
                                    this._vanished();
                                }
                            }
                        });
                } catch (error) {
                    if (!this._cancellable.is_cancelled()) {
                        console.warn(`SysBar connection failed: ${error.message}`);
                        this._vanished();
                    }
                }
            });
    }

    _getSnapshot() {
        if (!this._proxy || this._inFlight)
            return;
        const proxy = this._proxy;
        this._inFlight = true;
        proxy.call('GetSnapshot', null, Gio.DBusCallFlags.NONE, 5000, this._cancellable,
            (_proxy, result) => {
                this._inFlight = false;
                try {
                    const snapshot = unpackSnapshot(proxy.call_finish(result));
                    if (!this._cancellable.is_cancelled() && proxy === this._proxy)
                        this._onUpdate(snapshot);
                } catch (error) {
                    if (!this._cancellable.is_cancelled() && proxy === this._proxy)
                        console.warn(`SysBar snapshot failed: ${error.message}`);
                }
            });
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

    _vanished() {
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
            Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
                'org.freedesktop.DBus', 'StartServiceByName', new GLib.Variant('(su)', [NAME, 0]),
                null, Gio.DBusCallFlags.NONE, 5000, this._cancellable, (bus, result) => {
                    try {
                        bus.call_finish(result);
                    } catch (_error) {
                        if (!this._cancellable.is_cancelled())
                            this._vanished();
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
        this._proxy = null;
        this._inFlight = false;
    }

    destroy() {
        this._cancelRetry();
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
