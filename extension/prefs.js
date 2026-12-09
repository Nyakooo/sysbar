import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class SysBarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'SysBar', icon_name: 'utilities-system-monitor-symbolic'});
        const group = new Adw.PreferencesGroup({title: 'Top Bar'});
        page.add(group);
        for (const [key, title] of [
            ['show-cpu', 'CPU'], ['show-memory', 'Memory'], ['show-temperature', 'CPU temperature'],
            ['show-network', 'Network speed'], ['show-fan', 'Fan speed'], ['use-color', 'Color network speeds'],
            ['binary-units', 'Use binary units'],
        ]) {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        }
        const position = new Adw.ComboRow({title: 'Panel position', model: Gtk.StringList.new(['Left', 'Center', 'Right'])});
        const positions = ['left', 'center', 'right'];
        position.selected = positions.indexOf(settings.get_string('panel-position'));
        position.connect('notify::selected', () => settings.set_string('panel-position', positions[position.selected]));
        const changed = settings.connect('changed::panel-position', () => {
            position.selected = positions.indexOf(settings.get_string('panel-position'));
        });
        window.connect('close-request', () => { settings.disconnect(changed); return false; });
        group.add(position);
        window.add(page);
    }
}
