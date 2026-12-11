# Troubleshooting

- If the extension is not listed after installation, sign out and back in. Check `gnome-extensions info sysbar@nyaco.cn` in the user's GNOME session.
- If the indicator says offline, run `sysbar doctor` and `sysbar status`, then inspect the user journal for the service. Do not run the collector as root.
- If a metric is unavailable, check `sysbar sensors` or `sysbar interfaces` and the monitoring switches. Some drivers do not expose the requested data to an unprivileged user.
- User-level and system installations of the same extension can conflict. Remove the unwanted installation and sign in again. User preferences are preserved by normal removal.
- A manually selected interface, mount or sensor must exist and be accessible. Empty network and sensor fields select automatically.
