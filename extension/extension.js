import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Client} from './client.js';
import {informationItem, moveIndicator} from './compat.js';
import {bytes, panelRate, percent} from './formatter.js';
import {syncAutostart} from './autostart.js';
import {canInstallPackage, checkLatestRelease, downloadUpdate} from './updates.js';

const Indicator = GObject.registerClass(class SysBarIndicator extends PanelMenu.Button {
    _init(extension, settings) {
        super._init(0.0, 'SysBar', false);
        this.add_style_class_name('sysbar-button');
        this._extension = extension;
        this._settings = settings;
        this._snapshot = null;
        this._box = new St.BoxLayout({style_class: 'sysbar-panel'});
        this.add_child(this._box);
        this._offline = new St.Label({text: _('SysBar offline'), y_align: Clutter.ActorAlign.CENTER});
        this._box.add_child(this._offline);
        this._labels = {};
        this._modules = {};
        this._icons = {};
        this._networkIcons = Object.fromEntries(['upload', 'network', 'network-up'].map(name => [name, new Gio.FileIcon({file: Gio.File.new_for_path(`${extension.path}/icons/${name}-symbolic.svg`)})]));
        for (const key of ['cpu', 'memory', 'temperature', 'upload', 'download', 'fan', 'gpu', 'battery']) {
            const label = new St.Label({text: '—', y_align: Clutter.ActorAlign.CENTER, style_class: `sysbar-${key}`});
            const module = new St.BoxLayout({style_class: 'sysbar-module'});
            let icon;
            if (['cpu', 'memory', 'temperature', 'fan', 'gpu', 'upload', 'download'].includes(key)) {
                const file = Gio.File.new_for_path(`${extension.path}/icons/${key}-symbolic.svg`);
                icon = new St.Icon({gicon: new Gio.FileIcon({file}), style_class: `system-status-icon${['upload', 'download'].includes(key) ? ' sysbar-network-icon' : ''}`});
            } else {
                icon = new St.Icon({icon_name: 'battery-good-symbolic', style_class: 'system-status-icon'});
            }
            if (key === 'upload') {
                this._networkStack = new St.Widget({layout_manager: new Clutter.BinLayout()});
                this._networkUp = new St.Icon({gicon: this._networkIcons['network-up'], style_class: icon.style_class});
                this._networkStack.add_child(icon);
                this._networkStack.add_child(this._networkUp);
                module.add_child(this._networkStack);
            } else {
                module.add_child(icon);
            }
            module.add_child(label);
            this._labels[key] = label;
            this._icons[key] = icon;
            this._modules[key] = module;
            this._box.add_child(module);
        }
        const heading = informationItem();
        heading.add_child(new St.Label({text: _('System Monitor'), x_expand: true, style_class: 'sysbar-heading'}));
        const preferences = new St.Button({child: new St.Icon({icon_name: 'emblem-system-symbolic', style_class: 'popup-menu-icon'}), can_focus: true, accessible_name: _('Preferences')});
        preferences.connect('clicked', () => { this.menu.close(); extension.openPreferences(); });
        heading.add_child(preferences);
        this.menu.addMenuItem(heading);
        this._rows = {};
        for (const [key, title] of [['cpu', 'CPU'], ['memory', _('Memory')], ['swap', 'Swap'], ['disk', _('Disk')], ['temperature', _('CPU temperature')], ['fan', _('Fan')], ['upload', _('Upload')], ['download', _('Download')], ['battery', _('Battery')], ['gpu', 'GPU']]) {
            const item = informationItem('sysbar-row');
            const content = new St.BoxLayout({vertical: true, x_expand: true, style_class: 'sysbar-metric'});
            const line = new St.BoxLayout({x_expand: true});
            const titleLabel = new St.Label({text: title, x_expand: true});
            line.add_child(titleLabel);
            const value = new St.Label({text: '—'});
            line.add_child(value);
            content.add_child(line);
            let bar = null;
            if (['cpu', 'memory', 'disk'].includes(key)) {
                const track = new St.Widget({style_class: 'sysbar-track', x_expand: true});
                bar = new St.Widget({style_class: `sysbar-fill sysbar-fill-${key}`, width: 0});
                track.add_child(bar);
                content.add_child(track);
            }
            item.add_child(content);
            this.menu.addMenuItem(item);
            const details = new St.Label({style_class: 'sysbar-detail', visible: false, width: 280});
            details.clutter_text.ellipsize = 3;
            content.add_child(details);
            this._rows[key] = {item, value, bar, titleLabel, details};
        }
        const chartItem = informationItem('sysbar-row');
        this._chart = new St.DrawingArea({height: 55, x_expand: true});
        this._history = [[], []];
        this._historyRequest = 0;
        this._chart.connect('repaint', area => {
            const cr = area.get_context();
            const [width, height] = area.get_surface_size();
            const histories = this._history;
            const values = histories.flat().map(point => point[1]);
            const type = this._settings.get_string('chart-type');
            const max = ['cpu', 'memory'].includes(type) ? 100 : Math.max(1, ...values);
            histories.forEach((points, series) => {
                if (points.length < 2) return;
                const latest = Math.max(...histories.flat().map(point => point[0]));
                const span = this._settings.get_int('history-seconds') * 1000000;
                const colors = series === 0 ? [0.45, 0.72, 0.92] : [0.52, 0.79, 0.62];
                cr.setSourceRGBA(...colors, 0.9);
                cr.setLineWidth(1.5);
                points.forEach((point, index) => {
                    const x = width * Math.max(0, 1 - (latest - point[0]) / span);
                    const y = height - point[1] / max * (height - 3);
                    if (index === 0) cr.moveTo(x, y); else cr.lineTo(x, y);
                });
                cr.stroke();
            });
            cr.$dispose();
        });
        const chartContent = new St.BoxLayout({vertical: true, x_expand: true});
        this._chartCaption = new St.Label({style_class: 'sysbar-detail'});
        chartContent.add_child(this._chartCaption);
        chartContent.add_child(this._chart);
        chartItem.add_child(chartContent);
        this.menu.addMenuItem(chartItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const monitor = new PopupMenu.PopupMenuItem(_('Open System Monitor'));
        monitor.connect('activate', () => {
            const app = Gio.DesktopAppInfo.new('org.gnome.SystemMonitor.desktop');
            if (app)
                app.launch([], global.create_app_launch_context(0, -1));
        });
        this.menu.addMenuItem(monitor);
        this._updateItem = new PopupMenu.PopupMenuItem('');
        this._updateItem.visible = false;
        this._updateItem.connect('activate', () => {
            if (this._releaseUrl) Gio.AppInfo.launch_default_for_uri(this._releaseUrl, null);
        });
        this.menu.addMenuItem(this._updateItem);
        this._installItem = new PopupMenu.PopupMenuItem(_('Download and install update'));
        this._installItem.visible = false;
        this._installItem.connect('activate', () => {
            if (!this._releaseDownload) return;
            this._installItem.setSensitive(false);
            this._installItem.label.text = _('Downloading update…');
            downloadUpdate(this._releaseDownload, this._updateCancellable, (error, file) => {
                this._installItem.setSensitive(true);
                this._installItem.label.text = _('Download and install update');
                try {
                    if (error) throw error;
                    Gio.AppInfo.launch_default_for_uri(file.get_uri(), null);
                    Main.notify(_('SysBar update downloaded'), _('Complete installation in the software installer, then sign out and back in.'));
                } catch (launchError) {
                    console.warn(`SysBar update: ${launchError.message}`);
                    Main.notify(_('Could not download or open the update'), _('Open the release page and install it manually.'));
                }
            }, (received, total) => {
                const progress = total > 0 ? `${Math.min(100, Math.floor(received * 100 / total))}%` : `${Math.ceil(received / 1024)} KiB`;
                this._installItem.label.text = _('Downloading update… %s').replace('%s', progress);
            });
        });
        this.menu.addMenuItem(this._installItem);
        this._quitItem = new PopupMenu.PopupMenuItem(_('Quit SysBar'));
        this._quitItem.connect('activate', () => {
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                const shellSettings = new Gio.Settings({schema_id: 'org.gnome.shell'});
                shellSettings.set_strv('enabled-extensions', shellSettings.get_strv('enabled-extensions').filter(uuid => uuid !== extension.uuid));
                return GLib.SOURCE_REMOVE;
            });
        });
        this.menu.addMenuItem(this._quitItem);
        this._settingsChanged = settings.connect('changed', (_settings, key) => {
            this._render();
            if (this.menu.isOpen && ['chart-type', 'history-seconds'].includes(key))
                this._updateHistory();
        });
        this._updateCancellable = new Gio.Cancellable();
        this._updateSettingsChanged = settings.connect('changed::check-updates', () => {
            if (settings.get_boolean('check-updates')) this._checkForUpdates();
        });
        this._updateTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 15, () => {
            this._updateTimer = 0;
            this._checkForUpdates();
            this._updateTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 12 * 60 * 60, () => {
                this._checkForUpdates();
                return GLib.SOURCE_CONTINUE;
            });
            return GLib.SOURCE_REMOVE;
        });
        this._client = new Client(snapshot => { this._snapshot = snapshot; this._render(); if (snapshot && this.menu.isOpen) this._updateHistory(); }, settings, extension.metadata['version-name']);
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open && this._snapshot) this._updateHistory();
        });
        this._sessionChanged = Main.sessionMode.connect('updated', () => this._client.setLocked(Main.sessionMode.isLocked));
        this._client.setLocked(Main.sessionMode.isLocked);
        this._render();
    }

    _checkForUpdates() {
        if (!this._settings.get_boolean('check-updates')) return;
        checkLatestRelease(this._extension.metadata['version-name'], result => {
            if (!this._settings.get_boolean('check-updates')) return;
            if (result.status !== 'available') return;
            this._releaseUrl = result.url;
            this._releaseDownload = canInstallPackage(this._extension.path) ? result.download : null;
            this._installItem.visible = !!this._releaseDownload;
            this._updateItem.label.text = _('Update available: %s').replace('%s', result.tag);
            this._updateItem.visible = true;
            const notification = `${result.tag}:${result.download ? 'package' : 'release'}`;
            if (this._settings.get_string('notified-release') !== notification) {
                Main.notify(_('SysBar update available'), _('Open the SysBar menu to view the release.'));
                this._settings.set_string('notified-release', notification);
            }
        }, this._updateCancellable);
    }

    _updateHistory() {
        const type = this._settings.get_string('chart-type');
        this._chartCaption.text = {network: _('Download / Upload'), cpu: _('CPU history'), memory: _('Memory history'), disk: _('Disk read / write')}[type];
        const metrics = {network: ['network_rx', 'network_tx'], cpu: ['cpu'], memory: ['memory'], disk: ['disk_read', 'disk_write']}[type];
        const duration = this._settings.get_int('history-seconds');
        const request = ++this._historyRequest;
        const now = this._snapshot?.sampled_at_boot_microseconds ?? 0;
        const history = metrics.map(() => []);
        let remaining = metrics.length;
        metrics.forEach((metric, index) => this._client.getHistory(metric, points => {
            if (!this.menu.isOpen || request !== this._historyRequest || this._settings.get_string('chart-type') !== type || this._settings.get_int('history-seconds') !== duration) return;
            history[index] = points.filter(point => now >= point[0] && now - point[0] <= duration * 1000000);
            if (--remaining === 0) {
                this._history = history;
                this._chart.queue_repaint();
            }
        }));
    }

    _render() {
        const s = this._snapshot;
        const binary = this._settings.get_boolean('binary-units');
        const mem = s?.memory_total_bytes ? (s.memory_total_bytes - s.memory_available_bytes) / s.memory_total_bytes * 100 : undefined;
        const disk = s?.disk_total_bytes ? `${bytes(s.disk_used_bytes, binary)} / ${bytes(s.disk_total_bytes, binary)}` : '—';
        const temp = Number.isFinite(s?.cpu_temperature_celsius) ? `${Math.round(s.cpu_temperature_celsius)}°` : '—';
        const fan = Number.isFinite(s?.fan_rpm) ? `${s.fan_rpm} RPM` : '—';
        const up = bytes(s?.network_tx_bytes_per_second, binary, true);
        const down = bytes(s?.network_rx_bytes_per_second, binary, true);
        const decimals = this._settings.get_int('percentage-decimals');
        const values = {cpu: percent(s?.cpu_percent, decimals), memory: percent(mem, decimals), temperature: temp, fan, gpu: percent(s?.gpu_percent, decimals), battery: percent(s?.battery_percent, decimals), upload: panelRate(s?.network_tx_bytes_per_second, binary), download: panelRate(s?.network_rx_bytes_per_second, binary)};
        const aggregate = this._settings.get_boolean('network-aggregate');
        const tx = s?.network_tx_bytes_per_second;
        const rx = s?.network_rx_bytes_per_second;
        const validRates = Number.isFinite(tx) && Number.isFinite(rx);
        if (aggregate)
            values.upload = validRates ? panelRate(tx + rx, binary) : '—';
        const networkIcon = aggregate ? 'network' : 'upload';
        if (this._networkIcon !== networkIcon) {
            this._icons.upload.gicon = this._networkIcons[networkIcon];
            this._networkIcon = networkIcon;
        }
        const showIcons = this._settings.get_boolean('show-icons');
        for (const [key, value] of Object.entries(values)) {
            const prefix = showIcons ? '' : {cpu: 'CPU ', memory: 'RAM ', temperature: '', fan: '', gpu: 'GPU ', battery: '', upload: aggregate ? '↕' : '↑', download: '↓'}[key];
            this._labels[key].text = `${prefix}${value}`;
        }
        const defaults = ['cpu', 'memory', 'temperature', 'upload', 'download', 'fan', 'gpu', 'battery'];
        const requested = this._settings.get_strv('module-order');
        const order = [...new Set([...requested.filter(key => defaults.includes(key)), ...defaults])];
        const orderKey = order.join(',');
        if (this._lastOrder !== orderKey) {
            order.forEach((key, index) => this._box.set_child_at_index(this._modules[key], index + 1));
            this._lastOrder = orderKey;
        }
        const fontSize = this._settings.get_int('font-size');
        const spacing = this._settings.get_int('module-spacing');
        const style = `spacing: ${spacing}px; font-size: ${fontSize || 12}px;`;
        if (this._box.style !== style) this._box.style = style;
        const iconStyle = `spacing: ${this._settings.get_int('icon-spacing')}px;`;
        this._offline.visible = !s;
        for (const key of defaults) {
            if (this._modules[key].style !== iconStyle) this._modules[key].style = iconStyle;
            const setting = ['upload', 'download'].includes(key) ? 'network' : key;
            const visible = !!s && this._settings.get_boolean(`show-${setting}`) && !(aggregate && key === 'download') && (key !== 'fan' || Number.isFinite(s?.fan_rpm)) && (key !== 'gpu' || Number.isFinite(s?.gpu_percent)) && (key !== 'battery' || Number.isFinite(s?.battery_percent));
            this._modules[key].visible = visible;
            this._labels[key].visible = visible;
            this._icons[key].visible = visible && showIcons;
        }
        this._networkStack.visible = this._icons.upload.visible;
        this._networkUp.visible = aggregate && this._networkStack.visible;
        const useColor = this._settings.get_boolean('use-color');
        // Ignore small reverse traffic such as TCP acknowledgements.
        const threshold = Math.max(tx, rx) * 0.1;
        for (const [arrow, rate] of [[this._networkUp, tx], [this._icons.upload, rx]]) {
            if (aggregate && useColor && validRates && rate > 0 && rate >= threshold)
                arrow.add_style_class_name('sysbar-active');
            else
                arrow.remove_style_class_name('sysbar-active');
        }
        if (useColor)
            this._box.add_style_class_name('sysbar-colored');
        else
            this._box.remove_style_class_name('sysbar-colored');
        this._rows.cpu.value.text = [values.cpu, Number.isFinite(s?.cpu_frequency_mhz) ? `${Math.round(s.cpu_frequency_mhz)} MHz` : null].filter(Boolean).join(' · ');
        this._rows.memory.value.text = s?.memory_total_bytes ? `${bytes(s.memory_total_bytes - s.memory_available_bytes, binary)} / ${bytes(s.memory_total_bytes, binary)}` : '—';
        this._rows.swap.value.text = s?.swap_total_bytes ? `${bytes(s.swap_used_bytes, binary)} / ${bytes(s.swap_total_bytes, binary)}` : '—';
        this._rows.swap.item.visible = (s?.swap_total_bytes ?? 0) > 0;
        this._rows.disk.value.text = disk;
        this._rows.temperature.value.text = temp;
        this._rows.fan.value.text = fan;
        this._rows.fan.item.visible = Number.isFinite(s?.fan_rpm);
        this._rows.upload.value.text = up;
        this._rows.download.value.text = down;
        for (const [key, total] of [['upload', s?.network_tx_bytes_total], ['download', s?.network_rx_bytes_total]]) {
            this._rows[key].details.text = Number.isFinite(total) ? `${_('Total')}: ${bytes(total, binary)}` : '';
            this._rows[key].details.visible = !!this._rows[key].details.text;
        }
        for (const [key, value] of [['cpu', s?.cpu_percent], ['memory', mem], ['disk', s?.disk_total_bytes ? s.disk_used_bytes / s.disk_total_bytes * 100 : undefined]]) {
            const width = Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value)) * 2.8) : 0;
            this._rows[key].bar.width = width;
        }
        const cpuInfo = s?.cpu_model ?? '';
        this._rows.cpu.details.text = cpuInfo;
        this._rows.cpu.details.visible = !!cpuInfo;
        const batteries = Array.from({length: Math.min(s?.battery_count ?? 0, 16)}, (_unused, index) => {
            const prefix = `battery_${index}_`;
            const name = s[`${prefix}name`] ?? _('Battery');
            const charge = percent(s[`${prefix}percent`]);
            const power = s[`${prefix}power_watts`];
            const health = s[`${prefix}health_percent`];
            const seconds = s[`${prefix}seconds_remaining`];
            const status = s[`${prefix}status`];
            const statuses = {'Charging': _('Charging'), 'Discharging': _('Discharging'), 'Full': _('Full'), 'Not charging': _('Idle')};
            return [name, charge, statuses[status] ?? status, Number.isFinite(power) ? `${Number.isInteger(power) ? power.toFixed(0) : power.toFixed(1)} W` : null,
                Number.isFinite(health) ? `${_('Health')} ${Math.round(health)}%` : null,
                Number.isFinite(seconds) ? `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m` : null].filter(Boolean).join(' · ');
        });
        this._rows.battery.value.text = batteries.length === 1 ? percent(s?.battery_0_percent) : '';
        this._rows.battery.details.text = batteries.join('\n');
        this._rows.battery.details.clutter_text.single_line_mode = false;
        this._rows.battery.details.visible = !!this._rows.battery.details.text;
        this._rows.battery.item.visible = batteries.length > 0;
        const gpuValues = [Number.isFinite(s?.gpu_percent) ? percent(s.gpu_percent) : null, Number.isFinite(s?.gpu_temperature_celsius) ? `${Math.round(s.gpu_temperature_celsius)}°` : null, Number.isFinite(s?.gpu_memory_total_bytes) ? `${bytes(s.gpu_memory_used_bytes, binary)} / ${bytes(s.gpu_memory_total_bytes, binary)}` : null].filter(Boolean);
        this._rows.gpu.value.text = gpuValues.join(' · ');
        this._rows.gpu.item.visible = gpuValues.length > 0;
        this.accessible_name = s ? _('SysBar system monitor') : _('SysBar service offline');
    }

    destroy() {
        if (this._updateTimer) GLib.source_remove(this._updateTimer);
        this._updateCancellable.cancel();
        this._settings.disconnect(this._updateSettingsChanged);
        Main.sessionMode.disconnect(this._sessionChanged);
        this._client.destroy();
        this._settings.disconnect(this._settingsChanged);
        super.destroy();
    }
});

export default class SysBarExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        const updateAutostart = () => {
            try { syncAutostart(this._settings, this.uuid); }
            catch (error) { console.warn(`SysBar autostart: ${error.message}`); }
        };
        updateAutostart();
        this._autostartChanged = this._settings.connect('changed::start-on-login', updateAutostart);
        this._indicator = new Indicator(this, this._settings);
        this._placeIndicator();
        this._positionChanged = this._settings.connect('changed::panel-position', () => this._placeIndicator());
    }

    _placeIndicator() {
        const position = this._settings.get_string('panel-position');
        if (!this._registered) {
            Main.panel.addToStatusArea(this.uuid, this._indicator, 0, position);
            this._registered = true;
        } else {
            moveIndicator(this._indicator, position);
        }
    }

    disable() {
        this._settings.disconnect(this._autostartChanged);
        this._settings.disconnect(this._positionChanged);
        this._indicator.destroy();
        this._indicator = null;
        this._settings = null;
        this._registered = false;
    }
}
