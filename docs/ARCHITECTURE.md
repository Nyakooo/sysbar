# Architecture (work in progress)

SysBar targets a GNOME Shell extension backed by an unprivileged Rust service on the session D-Bus. The service samples Linux kernel interfaces; the extension will render the data and own persistent GSettings. No telemetry or network service is needed.

The sampler keeps previous CPU, interface and disk counters. Counter resets, newly appearing devices and the first sample produce an unavailable rate rather than a fabricated zero. Elapsed time uses a monotonic clock. The difference between that clock and Linux `CLOCK_BOOTTIME` detects suspend and invalidates rate baselines. Memory, disk capacity, temperature, fan and battery inputs are sampled at lower intervals than CPU and network. Hardware sensors may be absent or inaccessible.

The service protocol is under construction. Its initial version uses a native `a{sv}` snapshot: numeric values are in percent, Celsius, bytes, bytes per second, RPM, and microseconds since boot; unavailable values are absent. Clients subscribe using their D-Bus unique name. The service periodically checks that subscribers still exist, stops sampling when none remain, and exits after an idle period. The extension, activation files, configuration, complete history protocol and recovery behavior are not implemented yet.

The root filesystem is identified by its device number and a single `/proc/diskstats` entry, so the service does not add partition and parent-device counters together. Some filesystems have no matching block device; their I/O rate is unavailable. Filesystem capacity uses `statvfs`. Moving potentially blocking filesystem operations off the sampler path remains to be done.
