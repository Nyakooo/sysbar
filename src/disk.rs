//! Capacity and I/O counters for a selected mount, without double-counting devices.
use std::ffi::CString;
use std::fs;
use std::os::unix::ffi::OsStrExt;
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Capacity {
    pub total: u64,
    pub available: u64,
    pub used: u64,
}

/// Capacity available to the current user. Returns None for inaccessible mounts.
pub fn capacity(path: &Path) -> Option<Capacity> {
    let path = CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut stats = std::mem::MaybeUninit::<libc::statvfs>::uninit();
    // statvfs initializes the output only on success; `path` is NUL-terminated.
    if unsafe { libc::statvfs(path.as_ptr(), stats.as_mut_ptr()) } != 0 {
        return None;
    }
    // The successful call above initialized every field.
    let stats = unsafe { stats.assume_init() };
    let total = stats.f_blocks.checked_mul(stats.f_frsize)?;
    let free = stats.f_bfree.checked_mul(stats.f_frsize)?;
    let available = stats.f_bavail.checked_mul(stats.f_frsize)?;
    Some(Capacity {
        total,
        available,
        used: total.saturating_sub(free),
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct IoCounters {
    pub read_bytes: u64,
    pub written_bytes: u64,
}

/// Diskstats sectors are specified by the kernel as 512-byte units, independent of device sector size.
pub fn parse_diskstats(input: &str, major: u32, minor: u32) -> Option<IoCounters> {
    input.lines().find_map(|line| {
        let mut fields = line.split_whitespace();
        if fields.next()?.parse::<u32>().ok()? != major
            || fields.next()?.parse::<u32>().ok()? != minor
        {
            return None;
        }
        fields.next()?;
        let rest: Vec<_> = fields.collect();
        Some(IoCounters {
            read_bytes: rest.get(2)?.parse::<u64>().ok()?.checked_mul(512)?,
            written_bytes: rest.get(6)?.parse::<u64>().ok()?.checked_mul(512)?,
        })
    })
}

/// The device number of the mounted filesystem, matching /proc/diskstats.
pub fn mount_device(path: &Path) -> Option<(u32, u32)> {
    use std::os::unix::fs::MetadataExt;
    let dev = fs::metadata(path).ok()?.dev();
    Some((libc::major(dev), libc::minor(dev)))
}

pub fn io_counters(path: &Path) -> Option<IoCounters> {
    let (major, minor) = mount_device(path)?;
    parse_diskstats(&fs::read_to_string("/proc/diskstats").ok()?, major, minor)
}
