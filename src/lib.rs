//! Linux system metrics, sampled without launching external processes.
pub mod cpu;
pub mod disk;
pub mod hardware;
pub mod history;
mod nvml;

use std::collections::HashMap;
use std::fs;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Memory {
    pub total: u64,
    pub available: u64,
    pub swap_total: u64,
    pub swap_free: u64,
}

impl Memory {
    pub fn used(self) -> u64 {
        self.total.saturating_sub(self.available)
    }
    pub fn swap_used(self) -> u64 {
        self.swap_total.saturating_sub(self.swap_free)
    }
}

pub fn parse_memory(input: &str) -> Option<Memory> {
    let mut values = HashMap::new();
    for line in input.lines() {
        let (name, value) = line.split_once(':')?;
        let mut parts = value.split_whitespace();
        if let Some(number) = parts.next().and_then(|n| n.parse::<u64>().ok())
            && parts.next() == Some("kB")
        {
            values.insert(name, number.checked_mul(1024)?);
        }
    }
    Some(Memory {
        total: *values.get("MemTotal")?,
        available: *values.get("MemAvailable")?,
        swap_total: *values.get("SwapTotal")?,
        swap_free: *values.get("SwapFree")?,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CpuTimes {
    pub total: u64,
    pub idle: u64,
}

pub fn parse_cpu(input: &str) -> HashMap<String, CpuTimes> {
    input
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let name = fields.next()?;
            if name != "cpu"
                && !(name.starts_with("cpu")
                    && name[3..].chars().all(|c| c.is_ascii_digit())
                    && name.len() > 3)
            {
                return None;
            }
            let numbers: Vec<u64> = fields.map(str::parse).collect::<Result<_, _>>().ok()?;
            if numbers.len() < 4 {
                return None;
            }
            // guest and guest_nice are already included in user and nice.
            let total = numbers
                .iter()
                .take(8)
                .try_fold(0_u64, |sum, n| sum.checked_add(*n))?;
            let idle = numbers[3].checked_add(numbers.get(4).copied().unwrap_or(0))?;
            Some((name.to_owned(), CpuTimes { total, idle }))
        })
        .collect()
}

pub fn cpu_usage(previous: CpuTimes, current: CpuTimes) -> Option<f64> {
    let total = current.total.checked_sub(previous.total)?;
    let idle = current.idle.checked_sub(previous.idle)?;
    if total == 0 || idle > total {
        return None;
    }
    Some((total - idle) as f64 * 100.0 / total as f64)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct NetworkCounters {
    pub rx: u64,
    pub tx: u64,
}

pub fn parse_network(input: &str) -> HashMap<String, NetworkCounters> {
    input
        .lines()
        .filter_map(|line| {
            let (name, values) = line.split_once(':')?;
            let fields: Vec<&str> = values.split_whitespace().collect();
            Some((
                name.trim().to_owned(),
                NetworkCounters {
                    rx: fields.first()?.parse().ok()?,
                    tx: fields.get(8)?.parse().ok()?,
                },
            ))
        })
        .collect()
}

pub fn rate(previous: u64, current: u64, elapsed: Duration) -> Option<f64> {
    if elapsed.is_zero() {
        return None;
    }
    Some(current.checked_sub(previous)? as f64 / elapsed.as_secs_f64())
}

pub fn physical_interfaces() -> Vec<String> {
    let mut result: Vec<_> = fs::read_dir("/sys/class/net")
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !path.join("device").exists()
                || fs::read_to_string(path.join("operstate")).ok()?.trim() != "up"
            {
                return None;
            }
            entry.file_name().into_string().ok()
        })
        .collect();
    result.sort();
    result
}

#[derive(Clone, Debug, Default)]
pub struct Sample {
    pub sampled_at_boot_microseconds: Option<u64>,
    pub memory: Option<Memory>,
    pub cpu_percent: Option<f64>,
    pub cpu_info: Option<cpu::CpuInfo>,
    pub cpu_cores: HashMap<String, f64>,
    pub rx_per_second: Option<f64>,
    pub tx_per_second: Option<f64>,
    pub network_rx_bytes_total: Option<u64>,
    pub network_tx_bytes_total: Option<u64>,
    pub disk: Option<disk::Capacity>,
    pub disk_read_per_second: Option<f64>,
    pub disk_write_per_second: Option<f64>,
    pub cpu_temperature: Option<f64>,
    pub fans: Vec<Fan>,
    pub batteries: Vec<hardware::Battery>,
    pub gpus: Vec<hardware::Gpu>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MonitorConfig {
    pub cpu: bool,
    pub memory: bool,
    pub network: bool,
    pub disk: bool,
    pub temperature: bool,
    pub fan: bool,
    pub battery: bool,
    pub gpu: bool,
    /// Empty means automatically select active physical interfaces.
    pub interfaces: Vec<String>,
    pub mount: String,
    pub temperature_sensor: String,
    /// CPU, network, memory, disk I/O, temperature, GPU, capacity, battery, in seconds.
    pub intervals: [u32; 8],
}

impl Default for MonitorConfig {
    fn default() -> Self {
        Self {
            cpu: true,
            memory: true,
            network: true,
            disk: true,
            temperature: true,
            fan: true,
            battery: true,
            gpu: false,
            interfaces: Vec::new(),
            mount: "/".into(),
            temperature_sensor: String::new(),
            intervals: [2, 2, 2, 2, 5, 5, 10, 15],
        }
    }
}

impl MonitorConfig {
    pub fn from_selection(
        metrics: &[String],
        interfaces: Vec<String>,
        mount: String,
        intervals: Vec<u32>,
        temperature_sensor: String,
    ) -> Result<Self, &'static str> {
        const VALID: &[&str] = &[
            "cpu",
            "memory",
            "network",
            "disk",
            "temperature",
            "fan",
            "battery",
            "gpu",
        ];
        if metrics.len() > VALID.len() || metrics.iter().any(|m| !VALID.contains(&m.as_str())) {
            return Err("unknown monitor");
        }
        if interfaces.len() > 32
            || interfaces.iter().any(|name| {
                name.is_empty()
                    || name.len() > 15
                    || name == "."
                    || name == ".."
                    || name
                        .bytes()
                        .any(|b| b == b'/' || b == 0 || b.is_ascii_whitespace())
            })
        {
            return Err("invalid network interface name");
        }
        if mount.len() > 4096 || !std::path::Path::new(&mount).is_absolute() || mount.contains('\0')
        {
            return Err("invalid disk mount path");
        }
        if temperature_sensor.len() > 255
            || temperature_sensor.contains('\0')
            || temperature_sensor.contains('\n')
        {
            return Err("invalid temperature sensor");
        }
        let intervals: [u32; 8] = intervals
            .try_into()
            .map_err(|_| "expected eight sampling intervals")?;
        if intervals.iter().any(|seconds| !(1..=300).contains(seconds)) {
            return Err("sampling intervals must be between 1 and 300 seconds");
        }
        let enabled = |name: &str| metrics.iter().any(|m| m == name);
        let mut interfaces = interfaces;
        interfaces.sort();
        interfaces.dedup();
        Ok(Self {
            cpu: enabled("cpu"),
            memory: enabled("memory"),
            network: enabled("network"),
            disk: enabled("disk"),
            temperature: enabled("temperature"),
            fan: enabled("fan"),
            battery: enabled("battery"),
            gpu: enabled("gpu"),
            interfaces,
            mount,
            intervals,
            temperature_sensor,
        })
    }
}

#[derive(Default)]
pub struct Sampler {
    config: MonitorConfig,
    previous_cpu: HashMap<String, CpuTimes>,
    cpu_info_time: Option<Instant>,
    previous_network: HashMap<String, NetworkCounters>,
    previous_time: Option<Instant>,
    cpu_time: Option<Instant>,
    network_time: Option<Instant>,
    previous_boot_time: Option<Duration>,
    previous_disk: Option<(disk::IoCounters, Instant)>,
    memory_time: Option<Instant>,
    disk_capacity_time: Option<Instant>,
    disk_pending: Option<std::sync::mpsc::Receiver<DiskReading>>,
    disk_io_time: Option<Instant>,
    sensor_time: Option<Instant>,
    battery_time: Option<Instant>,
    gpu_time: Option<Instant>,
    hardware_pending: Option<std::sync::mpsc::Receiver<HardwareReading>>,
    sample: Sample,
    config_changed: bool,
}

struct HardwareReading {
    config: MonitorConfig,
    temperature: Option<Option<f64>>,
    fans: Option<Vec<Fan>>,
    batteries: Option<Vec<hardware::Battery>>,
    gpus: Option<Vec<hardware::Gpu>>,
}

struct DiskReading {
    mount: String,
    captured: Instant,
    capacity: Option<Option<disk::Capacity>>,
    io: Option<disk::IoCounters>,
}

fn due(last: Option<Instant>, now: Instant, interval: Duration) -> bool {
    last.is_none_or(|last| now.duration_since(last) >= interval)
}

fn boot_time() -> Option<Duration> {
    let mut time = std::mem::MaybeUninit::<libc::timespec>::uninit();
    // CLOCK_BOOTTIME includes suspend, whereas Instant on Linux does not.
    if unsafe { libc::clock_gettime(libc::CLOCK_BOOTTIME, time.as_mut_ptr()) } != 0 {
        return None;
    }
    let time = unsafe { time.assume_init() };
    Some(Duration::new(
        u64::try_from(time.tv_sec).ok()?,
        u32::try_from(time.tv_nsec).ok()?,
    ))
}

impl Sampler {
    pub fn set_config(&mut self, config: MonitorConfig) {
        if self.config != config {
            self.config = config;
            self.previous_cpu.clear();
            self.cpu_time = None;
            self.network_time = None;
            self.cpu_info_time = None;
            self.previous_network.clear();
            self.previous_disk = None;
            self.memory_time = None;
            self.disk_capacity_time = None;
            self.disk_io_time = None;
            self.sensor_time = None;
            self.battery_time = None;
            self.gpu_time = None;
            self.sample = Sample::default();
            self.config_changed = true;
        }
    }

    pub fn sample(&mut self) -> Sample {
        self.refresh();
        self.sample.clone()
    }

    pub fn refresh(&mut self) -> Option<&Sample> {
        let now = Instant::now();
        let boot = boot_time();
        let elapsed = self.previous_time.map(|time| now.duration_since(time));
        let suspended = boot.zip(self.previous_boot_time).zip(elapsed).is_some_and(
            |((now, previous), active)| {
                now.saturating_sub(previous).saturating_sub(active) > Duration::from_secs(2)
            },
        );
        let mut updated = self.previous_time.is_none() || self.config_changed || suspended;
        if suspended {
            self.previous_cpu.clear();
            self.previous_network.clear();
            self.cpu_time = None;
            self.network_time = None;
            self.sample.cpu_percent = None;
            self.sample.cpu_cores.clear();
            self.sample.rx_per_second = None;
            self.sample.tx_per_second = None;
        }
        let cpu_interval = Duration::from_secs(self.config.intervals[0] as u64);
        if self.config.cpu
            && due(
                self.cpu_info_time,
                now,
                cpu_interval.max(Duration::from_secs(5)),
            )
        {
            updated = true;
            self.sample.cpu_info = fs::read_to_string("/proc/cpuinfo")
                .ok()
                .map(|v| cpu::read(&v, std::path::Path::new("/sys/devices/system/cpu")));
            self.cpu_info_time = Some(now);
        }
        if self.config.cpu && due(self.cpu_time, now, cpu_interval) {
            updated = true;
            let cpu = fs::read_to_string("/proc/stat")
                .map(|v| parse_cpu(&v))
                .unwrap_or_default();
            let valid = self.cpu_time.is_some_and(|time| {
                now.duration_since(time)
                    <= cpu_interval.saturating_mul(3).max(Duration::from_secs(30))
            });
            self.sample.cpu_percent = valid
                .then(|| cpu.get("cpu").zip(self.previous_cpu.get("cpu")))
                .flatten()
                .and_then(|(c, p)| cpu_usage(*p, *c));
            self.sample.cpu_cores = if valid {
                cpu.iter()
                    .filter(|(name, _)| name.as_str() != "cpu")
                    .filter_map(|(name, current)| {
                        self.previous_cpu
                            .get(name)
                            .and_then(|old| cpu_usage(*old, *current))
                            .map(|value| (name.clone(), value))
                    })
                    .collect()
            } else {
                HashMap::new()
            };
            self.previous_cpu = cpu;
            self.cpu_time = Some(now);
        }
        let network_interval = Duration::from_secs(self.config.intervals[1] as u64);
        if self.config.network && due(self.network_time, now, network_interval) {
            updated = true;
            let network = fs::read_to_string("/proc/net/dev")
                .map(|v| parse_network(&v))
                .unwrap_or_default();
            let elapsed = self
                .network_time
                .map(|time| now.duration_since(time))
                .filter(|d| {
                    *d <= network_interval
                        .saturating_mul(3)
                        .max(Duration::from_secs(30))
                });
            let mut rx = 0.0;
            let mut tx = 0.0;
            let mut found = false;
            let mut totals = None::<(u64, u64)>;
            let interfaces = if self.config.interfaces.is_empty() {
                physical_interfaces()
            } else {
                self.config.interfaces.clone()
            };
            for name in interfaces {
                if let Some(current) = network.get(&name) {
                    let (r, t) = totals.unwrap_or((0, 0));
                    totals = Some((r.saturating_add(current.rx), t.saturating_add(current.tx)));
                }
                if let (Some(old), Some(new), Some(dt)) = (
                    self.previous_network.get(&name),
                    network.get(&name),
                    elapsed,
                ) && let (Some(r), Some(t)) =
                    (rate(old.rx, new.rx, dt), rate(old.tx, new.tx, dt))
                {
                    rx += r;
                    tx += t;
                    found = true;
                }
            }
            self.sample.rx_per_second = found.then_some(rx);
            self.sample.tx_per_second = found.then_some(tx);
            self.sample.network_rx_bytes_total = totals.map(|v| v.0);
            self.sample.network_tx_bytes_total = totals.map(|v| v.1);
            self.previous_network = network;
            self.network_time = Some(now);
        }
        if self.config.memory
            && due(
                self.memory_time,
                now,
                Duration::from_secs(self.config.intervals[2] as u64),
            )
        {
            updated = true;
            self.sample.memory = fs::read_to_string("/proc/meminfo")
                .ok()
                .and_then(|v| parse_memory(&v));
            self.memory_time = Some(now);
        }
        if suspended {
            self.previous_disk = None;
            self.sample.disk_read_per_second = None;
            self.sample.disk_write_per_second = None;
        }
        if let Some(receiver) = &self.disk_pending {
            match receiver.try_recv() {
                Ok(reading) => {
                    if self.config.disk && reading.mount == self.config.mount {
                        updated = true;
                        if let Some(capacity) = reading.capacity {
                            self.sample.disk = capacity;
                        }
                        let rates =
                            self.previous_disk
                                .zip(reading.io)
                                .and_then(|((old, time), new)| {
                                    let dt = reading.captured.saturating_duration_since(time);
                                    if dt
                                        > Duration::from_secs(
                                            (self.config.intervals[3] as u64 * 3).max(30),
                                        )
                                        || suspended
                                    {
                                        return None;
                                    }
                                    Some((
                                        rate(old.read_bytes, new.read_bytes, dt)?,
                                        rate(old.written_bytes, new.written_bytes, dt)?,
                                    ))
                                });
                        self.sample.disk_read_per_second = rates.map(|v| v.0);
                        self.sample.disk_write_per_second = rates.map(|v| v.1);
                        self.previous_disk = reading.io.map(|io| (io, reading.captured));
                    }
                    self.disk_pending = None;
                }
                Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                    updated = true;
                    self.sample.disk = None;
                    self.sample.disk_read_per_second = None;
                    self.sample.disk_write_per_second = None;
                    self.disk_pending = None;
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => {}
            }
        }
        if self.config.disk
            && self.disk_pending.is_none()
            && due(
                self.disk_io_time,
                now,
                Duration::from_secs(self.config.intervals[3] as u64),
            )
        {
            let (sender, receiver) = std::sync::mpsc::sync_channel(1);
            let mount = self.config.mount.clone();
            let read_capacity = due(
                self.disk_capacity_time,
                now,
                Duration::from_secs(self.config.intervals[6] as u64),
            );
            std::thread::spawn(move || {
                let path = std::path::Path::new(&mount);
                let capacity = read_capacity.then(|| disk::capacity(path));
                let io = disk::io_counters(path);
                let _ = sender.send(DiskReading {
                    mount,
                    captured: Instant::now(),
                    capacity,
                    io,
                });
            });
            self.disk_pending = Some(receiver);
            self.disk_io_time = Some(now);
            if read_capacity {
                self.disk_capacity_time = Some(now);
            }
        }
        if let Some(receiver) = &self.hardware_pending {
            match receiver.try_recv() {
                Ok(reading) => {
                    if reading.config == self.config {
                        updated = true;
                        if let Some(value) = reading.temperature {
                            self.sample.cpu_temperature = value;
                        }
                        if let Some(value) = reading.fans {
                            self.sample.fans = value;
                        }
                        if let Some(value) = reading.batteries {
                            self.sample.batteries = value;
                        }
                        if let Some(value) = reading.gpus {
                            self.sample.gpus = value;
                        }
                    }
                    self.hardware_pending = None;
                }
                Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                    self.hardware_pending = None;
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => {}
            }
        }
        let sensors_due = (self.config.temperature || self.config.fan)
            && due(
                self.sensor_time,
                now,
                Duration::from_secs(self.config.intervals[4] as u64),
            );
        let battery_due = self.config.battery
            && due(
                self.battery_time,
                now,
                Duration::from_secs(self.config.intervals[7] as u64),
            );
        let gpu_due = self.config.gpu
            && due(
                self.gpu_time,
                now,
                Duration::from_secs(self.config.intervals[5] as u64),
            );
        if self.hardware_pending.is_none() && (sensors_due || battery_due || gpu_due) {
            let (sender, receiver) = std::sync::mpsc::sync_channel(1);
            let config = self.config.clone();
            std::thread::spawn(move || {
                let hwmon = std::path::Path::new("/sys/class/hwmon");
                let temperature = (sensors_due && config.temperature).then(|| {
                    let sensors = hardware::temperatures_at(hwmon);
                    if config.temperature_sensor.is_empty() {
                        hardware::cpu_temperature(&sensors).or_else(|| {
                            hardware::thermal_cpu_temperature(std::path::Path::new(
                                "/sys/class/thermal",
                            ))
                        })
                    } else {
                        sensors
                            .iter()
                            .find(|sensor| {
                                format!("{} / {}", sensor.chip, sensor.label)
                                    == config.temperature_sensor
                            })
                            .map(|sensor| sensor.celsius)
                    }
                });
                let fans = (sensors_due && config.fan).then(|| fans_at(hwmon));
                let batteries = battery_due.then(|| {
                    hardware::batteries_at(std::path::Path::new("/sys/class/power_supply"))
                });
                let gpus =
                    gpu_due.then(|| hardware::gpus_at(std::path::Path::new("/sys/class/drm")));
                let _ = sender.send(HardwareReading {
                    config,
                    temperature,
                    fans,
                    batteries,
                    gpus,
                });
            });
            self.hardware_pending = Some(receiver);
            if sensors_due {
                self.sensor_time = Some(now);
            }
            if battery_due {
                self.battery_time = Some(now);
            }
            if gpu_due {
                self.gpu_time = Some(now);
            }
        }
        self.previous_time = Some(now);
        self.previous_boot_time = boot;
        self.config_changed = false;
        if updated {
            self.sample.sampled_at_boot_microseconds =
                boot.and_then(|time| u64::try_from(time.as_micros()).ok());
        }
        updated.then_some(&self.sample)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Fan {
    pub chip: String,
    pub label: String,
    pub rpm: u64,
}

/// Discover accessible hwmon fan inputs. Missing and invalid inputs are omitted.
pub fn fans_at(root: &std::path::Path) -> Vec<Fan> {
    let mut fans = Vec::new();
    for chip in fs::read_dir(root).into_iter().flatten().flatten() {
        let path = chip.path();
        let name = fs::read_to_string(path.join("name"))
            .unwrap_or_else(|_| chip.file_name().to_string_lossy().into_owned())
            .trim()
            .to_owned();
        for entry in fs::read_dir(&path).into_iter().flatten().flatten() {
            let filename = entry.file_name();
            let filename = filename.to_string_lossy();
            let Some(index) = filename
                .strip_prefix("fan")
                .and_then(|s| s.strip_suffix("_input"))
            else {
                continue;
            };
            if index.is_empty() || !index.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let Some(rpm) = fs::read_to_string(entry.path())
                .ok()
                .and_then(|s| s.trim().parse().ok())
            else {
                continue;
            };
            let label = fs::read_to_string(path.join(format!("fan{index}_label")))
                .unwrap_or_else(|_| format!("Fan {index}"))
                .trim()
                .to_owned();
            fans.push(Fan {
                chip: name.clone(),
                label,
                rpm,
            });
        }
    }
    fans.sort_by(|a, b| (&a.chip, &a.label).cmp(&(&b.chip, &b.label)));
    fans
}
