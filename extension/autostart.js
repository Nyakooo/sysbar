import GLib from 'gi://GLib';

export function syncAutostart(settings, uuid) {
    const directory = GLib.build_filenamev([GLib.get_user_config_dir(), 'autostart']);
    GLib.mkdir_with_parents(directory, 0o700);
    const action = settings.get_boolean('start-on-login') ? 'enable' : 'disable';
    const entry = `[Desktop Entry]\nType=Application\nName=SysBar\nExec=gnome-extensions ${action} ${uuid}\nOnlyShowIn=GNOME;Unity;\nNoDisplay=true\n`;
    GLib.file_set_contents(GLib.build_filenamev([directory, 'io.github.Nyakooo.SysBar.desktop']), entry);
}
