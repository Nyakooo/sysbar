import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const xml = `<node><interface name="io.github.Nyakooo.SysBar.Test">
<method name="NetworkDisplay"><arg type="u" direction="in"/><arg type="u" direction="in"/><arg type="s" direction="out"/></method>
<method name="HideOverview"/><method name="State"><arg type="s" direction="out"/></method>
<method name="Capture"><arg type="s" direction="in"/></method><method name="OpenMenu"/><method name="CloseMenu"/><method name="Overflow"/><method name="Scroll"/><method name="Quit"/><method name="Windows"><arg type="s" direction="out"/></method>
</interface></node>`;

export default class Probe extends Extension {
    enable() {
        this._object = Gio.DBusExportedObject.wrapJSObject(xml, this);
        this._object.export(Gio.DBus.session, '/io/github/Nyakooo/SysBar/Test');
        this._owner = Gio.bus_own_name_on_connection(Gio.DBus.session, 'io.github.Nyakooo.SysBar.Test', Gio.BusNameOwnerFlags.NONE, null, null);
    }
    NetworkDisplay(tx, rx) {
        const indicator = Main.panel.statusArea['sysbar@nyaco.cn'];
        const snapshot = indicator._snapshot;
        try {
            indicator._snapshot = {...snapshot, network_tx_bytes_per_second: tx, network_rx_bytes_per_second: rx};
            indicator._render();
            const [up, down] = [indicator._networkUp, indicator._icons.upload].map(icon =>
                icon.visible ? icon.get_theme_node().get_foreground_color().to_string() : null);
            return JSON.stringify({up, down, text: indicator._labels.upload.text});
        } finally {
            indicator._snapshot = snapshot;
            indicator._render();
        }
    }
    HideOverview() { Main.overview.hide(); }
    State() {
        const indicator = Main.panel.statusArea['sysbar@nyaco.cn'];
        if (!indicator)
            return JSON.stringify({present: false});
        const labels = Object.fromEntries(Object.entries(indicator._labels).map(([name, label]) => [name, {text: label.text, visible: label.visible}]));
        const icon = indicator._icons.cpu;
        const label = indicator._labels.cpu;
        const iconWidth = icon.width;
        const iconGap = label.x - icon.x - iconWidth;
        const parent = indicator.get_parent();
        const grandparent = parent?.get_parent();
        return JSON.stringify({present: true, sampled: indicator._snapshot?.sampled_at_boot_microseconds, labels, networkIcon: indicator._icons.upload.gicon.get_file().get_basename(), rx: indicator._snapshot?.network_rx_bytes_per_second, tx: indicator._snapshot?.network_tx_bytes_per_second, spacing: indicator._box.get_theme_node().get_length('spacing'), iconSpacing: indicator._modules.cpu.get_theme_node().get_length('spacing'), iconWidth, iconGap, historyCounts: indicator._history.map(series => series.length), menuOpen: indicator.menu.isOpen,
            position: grandparent === Main.panel._leftBox ? 'left' : grandparent === Main.panel._centerBox ? 'center' : grandparent === Main.panel._rightBox ? 'right' : 'other'});
    }
    CaptureAsync([path], invocation) {
        const stream = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        const screenshot = new Shell.Screenshot();
        screenshot.screenshot(false, stream, (source, result) => {
            try {
                source.screenshot_finish(result);
                stream.close(null);
                invocation.return_value(null);
            } catch (error) { invocation.return_dbus_error('io.github.Nyakooo.SysBar.Test.Error', error.message); }
        });
    }
    Windows() {
        return JSON.stringify(global.get_window_actors().map(actor => ({title: actor.meta_window?.get_title(), app: actor.meta_window?.get_wm_class()})));
    }
    OpenMenu() { Main.panel.statusArea['sysbar@nyaco.cn'].menu.open(); }
    CloseMenu() { Main.panel.statusArea['sysbar@nyaco.cn'].menu.close(); }
    Overflow() {
        const indicator = Main.panel.statusArea['sysbar@nyaco.cn'];
        if (!indicator._updateItem.visible || !indicator._updateItem.label.text.includes('v99.0.0'))
            throw Error('Missing release action');
        for (let i = 0; i < 40; i++)
            indicator._scroll.child.add_child(new St.Label({text: 'Extra metric', height: 30}));
        this.OpenMenu();
    }
    _quitTarget() {
        const item = Main.panel.statusArea['sysbar@nyaco.cn']._quitItem;
        const [x, y] = item.get_transformed_position();
        const [width, height] = item.get_transformed_size();
        const target = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x + width / 2, y + height / 2);
        if (!target || !item.contains(target) || y + height > global.stage.height)
            throw Error(`Quit unreachable at ${x},${y} (${width}x${height})`);
        return item;
    }
    Scroll() {
        this._quitTarget();
        const adjustment = Main.panel.statusArea['sysbar@nyaco.cn']._scroll.vadjustment;
        adjustment.value = adjustment.upper - adjustment.page_size;
        if (adjustment.value <= 0)
            throw Error('Overflowing metrics cannot scroll');
    }
    Quit() { this._quitTarget().activate(null); }
    disable() {
        Gio.bus_unown_name(this._owner);
        this._object.unexport();
    }
}
