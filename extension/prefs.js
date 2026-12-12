import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {syncAutostart} from './autostart.js';
import {canInstallPackage, checkLatestRelease, downloadUpdate} from './updates.js';

export default class SysBarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const generalPage = new Adw.PreferencesPage({title: _('General'), icon_name: 'preferences-system-symbolic'});
        const panelPage = new Adw.PreferencesPage({title: _('Top Bar'), icon_name: 'view-more-symbolic'});
        const monitorPage = new Adw.PreferencesPage({title: _('Monitoring'), icon_name: 'utilities-system-monitor-symbolic'});
        const performancePage = new Adw.PreferencesPage({title: _('Performance'), icon_name: 'power-profile-power-saver-symbolic'});
        const aboutPage = new Adw.PreferencesPage({title: _('About'), icon_name: 'help-about-symbolic'});
        const general = new Adw.PreferencesGroup({title: _('General')});
        const autostart = new Adw.SwitchRow({title: _('Start on login'), subtitle: _('Restore SysBar after signing in, even if it was previously closed')});
        settings.bind('start-on-login', autostart, 'active', Gio.SettingsBindFlags.DEFAULT);
        general.add(autostart);
        const updates = new Adw.SwitchRow({title: _('Automatically check for updates'), subtitle: _('Checks GitHub Releases twice a day while SysBar is running')});
        settings.bind('check-updates', updates, 'active', Gio.SettingsBindFlags.DEFAULT);
        general.add(updates);
        const reset = new Adw.ActionRow({title: _('Restore defaults')});
        const resetButton = new Gtk.Button({label: _('Reset'), valign: Gtk.Align.CENTER});
        resetButton.connect('clicked', () => settings.settings_schema.list_keys().forEach(key => settings.reset(key)));
        reset.add_suffix(resetButton); general.add(reset); generalPage.add(general);
        const group = new Adw.PreferencesGroup({title: _('Top Bar')});
        panelPage.add(group);
        for (const [key, title] of [
            ['show-cpu', 'CPU'], ['show-memory', _('Memory')], ['show-temperature', _('CPU temperature')],
            ['show-network', _('Network speed')], ['show-fan', _('Fan speed')], ['show-gpu', 'GPU'], ['show-battery', _('Battery')], ['use-color', _('Color network speeds')],
            ['network-aggregate', _('Combine upload and download speeds')],
            ['binary-units', _('Use binary units')], ['show-icons', _('Show icons')],
        ]) {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        }
        const position = new Adw.ComboRow({title: _('Panel position'), model: Gtk.StringList.new([_('Left'), _('Center'), _('Right')])});
        const positions = ['left', 'center', 'right'];
        position.selected = positions.indexOf(settings.get_string('panel-position'));
        position.connect('notify::selected', () => settings.set_string('panel-position', positions[position.selected]));
        const changed = settings.connect('changed::panel-position', () => {
            position.selected = positions.indexOf(settings.get_string('panel-position'));
        });
        const changes = [changed];
        changes.push(settings.connect('changed::start-on-login', () => {
            try { syncAutostart(settings, this.uuid); }
            catch (error) { console.warn(`SysBar autostart: ${error.message}`); }
        }));
        window.connect('close-request', () => { changes.forEach(id => settings.disconnect(id)); return false; });
        group.add(position);
        for (const [key, title, min, max] of [['font-size', _('Font size (0 uses system)'), 0, 16], ['module-spacing', _('Module spacing'), 0, 20], ['icon-spacing', _('Icon and value spacing'), 0, 20], ['percentage-decimals', _('Percentage decimals'), 0, 1]]) {
            const row = Adw.SpinRow.new_with_range(min, max, 1);
            row.title = title;
            row.adjustment.value = settings.get_int(key);
            row.adjustment.connect('value-changed', adjustment => settings.set_int(key, Math.round(adjustment.value)));
            changes.push(settings.connect(`changed::${key}`, () => { row.adjustment.value = settings.get_int(key); }));
            group.add(row);
        }
        const defaultOrder = ['cpu', 'memory', 'temperature', 'upload', 'download', 'fan', 'gpu', 'battery'];
        const names = {cpu: 'CPU', memory: _('Memory'), temperature: _('CPU temperature'), upload: _('Upload'), download: _('Download'), fan: _('Fan'), gpu: 'GPU', battery: _('Battery')};
        const normalizedOrder = () => [...new Set([...settings.get_strv('module-order').filter(key => defaultOrder.includes(key)), ...defaultOrder])];
        const orderRow = new Adw.ComboRow({title: _('Module order'), model: Gtk.StringList.new(normalizedOrder().map(key => names[key]))});
        const move = delta => {
            const order = normalizedOrder();
            const index = orderRow.selected;
            const next = index + delta;
            if (next < 0 || next >= order.length) return;
            [order[index], order[next]] = [order[next], order[index]];
            settings.set_strv('module-order', order);
            orderRow.model = Gtk.StringList.new(order.map(key => names[key]));
            orderRow.selected = next;
        };
        const up = new Gtk.Button({icon_name: 'go-up-symbolic', valign: Gtk.Align.CENTER, tooltip_text: _('Move earlier')});
        const down = new Gtk.Button({icon_name: 'go-down-symbolic', valign: Gtk.Align.CENTER, tooltip_text: _('Move later')});
        up.connect('clicked', () => move(-1));
        down.connect('clicked', () => move(1));
        orderRow.add_suffix(up); orderRow.add_suffix(down);
        changes.push(settings.connect('changed::module-order', () => {
            const selected = normalizedOrder()[orderRow.selected];
            const order = normalizedOrder();
            orderRow.model = Gtk.StringList.new(order.map(key => names[key]));
            orderRow.selected = Math.max(0, order.indexOf(selected));
        }));
        group.add(orderRow);
        const chartTypes = ['network', 'cpu', 'memory', 'disk'];
        const chart = new Adw.ComboRow({title: _('History chart'), model: Gtk.StringList.new([_('Network'), 'CPU', _('Memory'), _('Disk')])});
        chart.selected = chartTypes.indexOf(settings.get_string('chart-type'));
        chart.connect('notify::selected', () => settings.set_string('chart-type', chartTypes[chart.selected]));
        changes.push(settings.connect('changed::chart-type', () => { chart.selected = chartTypes.indexOf(settings.get_string('chart-type')); }));
        group.add(chart);
        const durations = [30, 60, 300];
        const duration = new Adw.ComboRow({title: _('History duration'), model: Gtk.StringList.new([_('30 seconds'), _('60 seconds'), _('5 minutes')])});
        duration.selected = Math.max(0, durations.indexOf(settings.get_int('history-seconds')));
        duration.connect('notify::selected', () => settings.set_int('history-seconds', durations[duration.selected]));
        changes.push(settings.connect('changed::history-seconds', () => { duration.selected = Math.max(0, durations.indexOf(settings.get_int('history-seconds'))); }));
        group.add(duration);
        const monitors = new Adw.PreferencesGroup({title: _('Monitoring')});
        monitorPage.add(monitors);
        for (const [key, title] of [['cpu', 'CPU'], ['memory', _('Memory')], ['network', _('Network')], ['disk', _('Disk')], ['temperature', _('CPU temperature')], ['fan', _('Fan speed')], ['battery', _('Battery')], ['gpu', 'GPU']]) {
            const row = new Adw.SwitchRow({title});
            settings.bind(`monitor-${key}`, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            monitors.add(row);
        }
        const interfaces = new Adw.EntryRow({title: _('Network interfaces (comma separated; empty for automatic)')});
        interfaces.text = settings.get_strv('network-interfaces').join(', ');
        interfaces.connect('apply', () => settings.set_strv('network-interfaces', interfaces.text.split(',').map(name => name.trim()).filter(Boolean)));
        interfaces.show_apply_button = true;
        changes.push(settings.connect('changed::network-interfaces', () => { interfaces.text = settings.get_strv('network-interfaces').join(', '); }));
        monitors.add(interfaces);
        const mount = new Adw.EntryRow({title: _('Disk mount path'), show_apply_button: true});
        mount.text = settings.get_string('disk-mount');
        mount.connect('apply', () => { if (mount.text.startsWith('/')) settings.set_string('disk-mount', mount.text); });
        changes.push(settings.connect('changed::disk-mount', () => { mount.text = settings.get_string('disk-mount'); }));
        monitors.add(mount);
        const sensor = new Adw.EntryRow({title: _('Temperature sensor (chip / label; empty for automatic)'), show_apply_button: true});
        sensor.text = settings.get_string('temperature-sensor');
        sensor.connect('apply', () => settings.set_string('temperature-sensor', sensor.text.trim()));
        changes.push(settings.connect('changed::temperature-sensor', () => { sensor.text = settings.get_string('temperature-sensor'); }));
        monitors.add(sensor);
        const performance = new Adw.PreferencesGroup({title: _('Refresh intervals (seconds)')});
        performancePage.add(performance);
        for (const [key, title] of [['power-save-mode', _('Power saving mode')], ['reduce-on-lock', _('Reduce sampling while locked')], ['reduce-on-battery', _('Reduce sampling on battery')]]) {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            performance.add(row);
        }
        for (const [name, title] of [['cpu', 'CPU'], ['network', _('Network')], ['memory', _('Memory')], ['disk-io', _('Disk I/O')], ['temperature', _('Temperature')], ['gpu', 'GPU'], ['disk-capacity', _('Disk capacity')], ['battery', _('Battery')]]) {
            const row = Adw.SpinRow.new_with_range(1, 300, 1);
            row.title = title;
            const key = `interval-${name}`;
            row.adjustment.value = settings.get_int(key);
            row.adjustment.connect('value-changed', adjustment => settings.set_int(key, Math.round(adjustment.value)));
            changes.push(settings.connect(`changed::${key}`, () => { row.adjustment.value = settings.get_int(key); }));
            performance.add(row);
        }
        const about = new Adw.PreferencesGroup({title: _('About')});
        aboutPage.add(about);
        const version = new Adw.ActionRow({title: 'SysBar', subtitle: this.metadata['version-name'] ?? '0.3.3'});
        about.add(version);
        const release = new Adw.ActionRow({title: _('Updates'), subtitle: _('Check GitHub Releases for a newer version')});
        const check = new Gtk.Button({label: _('Check now'), valign: Gtk.Align.CENTER});
        const view = new Gtk.LinkButton({uri: 'https://github.com/Nyakooo/sysbar/releases', label: _('View release'), valign: Gtk.Align.CENTER, visible: false});
        const install = new Gtk.Button({label: _('Download and install'), valign: Gtk.Align.CENTER, visible: false});
        let releaseDownload = null;
        const updateCancellable = new Gio.Cancellable();
        window.connect('close-request', () => { updateCancellable.cancel(); return false; });
        check.connect('clicked', () => {
            check.sensitive = false;
            view.visible = false;
            install.visible = false;
            release.subtitle = _('Checking…');
            checkLatestRelease(this.metadata['version-name'], result => {
                check.sensitive = true;
                if (result.status === 'available') {
                    release.subtitle = _('Update available: %s').replace('%s', result.tag);
                    view.uri = result.url;
                    view.visible = true;
                    releaseDownload = canInstallPackage(this.path) ? result.download : null;
                    install.visible = !!releaseDownload;
                } else if (result.status === 'current') {
                    release.subtitle = _('You have the latest release');
                } else if (result.status === 'unavailable') {
                    release.subtitle = _('No published release found or repository is inaccessible');
                } else {
                    release.subtitle = _('Could not check for updates');
                }
            }, updateCancellable);
        });
        install.connect('clicked', () => {
            if (!releaseDownload) return;
            install.sensitive = false;
            release.subtitle = _('Downloading update…');
            downloadUpdate(releaseDownload, updateCancellable, (error, file) => {
                install.sensitive = true;
                try {
                    if (error) throw error;
                    Gio.AppInfo.launch_default_for_uri(file.get_uri(), null);
                    release.subtitle = _('Complete installation in the software installer, then sign out and back in.');
                } catch (_error) {
                    release.subtitle = _('Could not download or open the update');
                }
            }, (received, total) => {
                const progress = total > 0 ? `${Math.min(100, Math.floor(received * 100 / total))}%` : `${Math.ceil(received / 1024)} KiB`;
                release.subtitle = _('Downloading update… %s').replace('%s', progress);
            });
        });
        release.add_suffix(check); release.add_suffix(view); release.add_suffix(install); about.add(release);
        about.add(new Adw.ActionRow({title: _('License'), subtitle: 'MIT'}));
        about.add(new Adw.ActionRow({title: _('Operating system'), subtitle: GLib.get_os_info('PRETTY_NAME') ?? _('Unavailable')}));
        const shellVersion = new Adw.ActionRow({title: _('GNOME Shell'), subtitle: _('Checking…')});
        about.add(shellVersion);
        Gio.DBus.session.call('org.gnome.Shell', '/org/gnome/Shell', 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', ['org.gnome.Shell', 'ShellVersion']), null, Gio.DBusCallFlags.NONE, 5000, null, (bus, result) => {
                try { shellVersion.subtitle = bus.call_finish(result).deepUnpack()[0].deepUnpack(); }
                catch (_error) { shellVersion.subtitle = _('Unavailable'); }
            });
        const link = new Adw.ActionRow({title: 'GitHub', subtitle: 'github.com/Nyakooo/sysbar'});
        const open = new Gtk.LinkButton({uri: 'https://github.com/Nyakooo/sysbar', label: _('Open'), valign: Gtk.Align.CENTER});
        link.add_suffix(open); about.add(link);
        const status = new Adw.ActionRow({title: _('Core service'), subtitle: _('Checking…')});
        about.add(status);
        Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'NameHasOwner',
            new GLib.Variant('(s)', ['io.github.Nyakooo.SysBar']), null, Gio.DBusCallFlags.NONE, 5000, null, (bus, result) => {
                try { status.subtitle = bus.call_finish(result).deepUnpack()[0] ? _('Running') : _('Idle'); }
                catch (_error) { status.subtitle = _('Unavailable'); }
            });
        for (const page of [generalPage, panelPage, monitorPage, performancePage, aboutPage]) window.add(page);
    }
}
