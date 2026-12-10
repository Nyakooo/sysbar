import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {Client} from './client.js';
import {informationItem, moveIndicator} from './compat.js';
import {bytes, percent} from './formatter.js';

const Indicator = GObject.registerClass(class SysBarIndicator extends PanelMenu.Button {
    _init(extension, settings) {
        super._init(0.0, 'SysBar', false);
        this._extension = extension;
        this._settings = settings;
        this._snapshot = null;
        this._box = new St.BoxLayout({style_class: 'sysbar-panel'});
        this.add_child(this._box);
        this._offline = new St.Label({text: 'SysBar offline', y_align: Clutter.ActorAlign.CENTER});
        this._box.add_child(this._offline);
        this._labels = {};
        for (const key of ['cpu', 'memory', 'temperature', 'upload', 'download', 'fan']) {
            const label = new St.Label({text: '—', y_align: Clutter.ActorAlign.CENTER, style_class: `sysbar-${key}`});
            this._labels[key] = label;
            this._box.add_child(label);
        }
        const heading = informationItem();
        heading.add_child(new St.Label({text: 'System Monitor', x_expand: true, style_class: 'sysbar-heading'}));
        const preferences = new St.Button({child: new St.Icon({icon_name: 'emblem-system-symbolic', style_class: 'popup-menu-icon'}), can_focus: true, accessible_name: 'Preferences'});
        preferences.connect('clicked', () => { this.menu.close(); extension.openPreferences(); });
        heading.add_child(preferences);
        this.menu.addMenuItem(heading);
        this._rows = {};
        for (const [key, title] of [['cpu', 'CPU'], ['memory', 'Memory'], ['disk', 'Disk'], ['temperature', 'CPU temperature'], ['fan', 'Fan'], ['upload', 'Upload'], ['download', 'Download'], ['battery', 'Battery']]) {
            const item = informationItem('sysbar-row');
            const content = new St.BoxLayout({vertical: true, x_expand: true, style_class: 'sysbar-metric'});
            const line = new St.BoxLayout({x_expand: true});
            line.add_child(new St.Label({text: title, x_expand: true}));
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
            this._rows[key] = {item, value, bar};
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
        chartItem.add_child(this._chart);
        this.menu.addMenuItem(chartItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const monitor = new PopupMenu.PopupMenuItem('Open System Monitor');
        monitor.connect('activate', () => {
            const app = Gio.DesktopAppInfo.new('org.gnome.SystemMonitor.desktop');
            if (app)
                app.launch([], global.create_app_launch_context(0, -1));
        });
        this.menu.addMenuItem(monitor);
        this._settingsChanged = settings.connect('changed', () => this._render());
        this._client = new Client(snapshot => { this._snapshot = snapshot; this._render(); if (snapshot && this.menu.isOpen) this._updateHistory(); });
        this._render();
    }

    _updateHistory() {
        const type = this._settings.get_string('chart-type');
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
        const values = {cpu: percent(s?.cpu_percent), memory: percent(mem), temperature: temp, fan, upload: up, download: down};
        for (const [key, value] of Object.entries(values))
            this._labels[key].text = `${{cpu: 'CPU ', memory: 'RAM ', temperature: '', fan: '', upload: '↑', download: '↓'}[key]}${value}`;
        this._offline.visible = !s;
        for (const key of ['cpu', 'memory', 'temperature', 'fan'])
            this._labels[key].visible = !!s && this._settings.get_boolean(`show-${key}`) && (key !== 'fan' || Number.isFinite(s?.fan_rpm));
        this._labels.upload.visible = !!s && this._settings.get_boolean('show-network');
        this._labels.download.visible = !!s && this._settings.get_boolean('show-network');
        if (this._settings.get_boolean('use-color'))
            this._box.add_style_class_name('sysbar-colored');
        else
            this._box.remove_style_class_name('sysbar-colored');
        this._rows.cpu.value.text = values.cpu;
        this._rows.memory.value.text = s?.memory_total_bytes ? `${bytes(s.memory_total_bytes - s.memory_available_bytes, binary)} / ${bytes(s.memory_total_bytes, binary)}` : '—';
        this._rows.disk.value.text = disk;
        this._rows.temperature.value.text = temp;
        this._rows.fan.value.text = fan;
        this._rows.fan.item.visible = Number.isFinite(s?.fan_rpm);
        this._rows.upload.value.text = up;
        this._rows.download.value.text = down;
        for (const [key, value] of [['cpu', s?.cpu_percent], ['memory', mem], ['disk', s?.disk_total_bytes ? s.disk_used_bytes / s.disk_total_bytes * 100 : undefined]]) {
            const width = Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value)) * 2.8) : 0;
            this._rows[key].bar.width = width;
        }
        this._rows.battery.value.text = percent(s?.battery_percent);
        this._rows.battery.item.visible = Number.isFinite(s?.battery_percent);
        this.accessible_name = s ? 'SysBar system monitor' : 'SysBar service offline';
    }

    destroy() {
        this._client.destroy();
        this._settings.disconnect(this._settingsChanged);
        super.destroy();
    }
});

export default class SysBarExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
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
        this._settings.disconnect(this._positionChanged);
        this._indicator.destroy();
        this._indicator = null;
        this._settings = null;
        this._registered = false;
    }
}
