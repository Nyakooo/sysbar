mod service;

use std::{
    env, thread,
    time::{Duration, Instant},
};
use sysbar::{MonitorConfig, Sampler, fans_at};

fn main() {
    match env::args().nth(1).as_deref() {
        Some("--version" | "-V") => println!("sysbar {}", env!("CARGO_PKG_VERSION")),
        Some("serve") => {
            if let Err(error) = service::run() {
                eprintln!("Service failed: {error}");
                std::process::exit(1);
            }
        }
        Some("status") => match service_status() {
            Ok(true) => println!("SysBar service is running"),
            Ok(false) => {
                println!("SysBar service is not running");
                std::process::exit(1);
            }
            Err(error) => {
                eprintln!("Session D-Bus unavailable: {error}");
                std::process::exit(1);
            }
        },
        Some("doctor") => {
            println!(
                "Linux system interfaces: {}",
                if std::path::Path::new("/proc/stat").is_file() {
                    "available"
                } else {
                    "unavailable"
                }
            );
            println!(
                "Session D-Bus: {}",
                match service_status() {
                    Ok(true) => "available; service running",
                    Ok(false) => "available; service idle",
                    Err(_) => "unavailable",
                }
            );
            println!(
                "Desktop session: {}",
                env::var("XDG_CURRENT_DESKTOP").unwrap_or_else(|_| "unknown".into())
            );
            println!(
                "Session type: {}",
                env::var("XDG_SESSION_TYPE").unwrap_or_else(|_| "unknown".into())
            );
        }
        Some("sensors") => {
            let fans = fans_at(std::path::Path::new("/sys/class/hwmon"));
            let temperatures =
                sysbar::hardware::temperatures_at(std::path::Path::new("/sys/class/hwmon"));
            if fans.is_empty() && temperatures.is_empty() {
                println!("No accessible hardware sensors");
            }
            for sensor in temperatures {
                println!(
                    "{} / {}: {:.1} °C",
                    sensor.chip, sensor.label, sensor.celsius
                );
            }
            for fan in fans {
                println!("{} / {}: {} RPM", fan.chip, fan.label, fan.rpm);
            }
        }
        Some("interfaces") => {
            let mut interfaces: Vec<_> = std::fs::read_dir("/sys/class/net")
                .into_iter()
                .flatten()
                .flatten()
                .collect();
            interfaces.sort_by_key(|entry| entry.file_name());
            for interface in interfaces {
                let path = interface.path();
                let state = std::fs::read_to_string(path.join("operstate"))
                    .unwrap_or_else(|_| "unknown".into());
                let kind = if path.join("device").exists() {
                    "physical"
                } else {
                    "virtual"
                };
                println!(
                    "{}: {} ({kind})",
                    interface.file_name().to_string_lossy(),
                    state.trim()
                );
            }
        }
        Some("snapshot") => {
            let mut config = MonitorConfig::default();
            config.intervals[..4].fill(1);
            let mut sampler = Sampler::default();
            sampler.set_config(config);
            sampler.sample();
            thread::sleep(Duration::from_secs(1));
            let mut sample = sampler.sample();
            let deadline = Instant::now() + Duration::from_millis(250);
            // The second disk read runs on a worker. Give it time to return.
            while sample.disk_read_per_second.is_none() && Instant::now() < deadline {
                thread::sleep(Duration::from_millis(20));
                sample = sampler.sample();
            }
            match env::args().nth(2).as_deref() {
                Some("--json") => {
                    let cpu_info = sample.cpu_info.as_ref().map(|c| serde_json::json!({"model": c.model, "logical_cores": c.logical_cores, "physical_cores": c.physical_cores, "frequency_mhz": c.frequency_mhz}));
                    let memory = sample.memory.map(|m| serde_json::json!({"total_bytes": m.total, "available_bytes": m.available, "used_bytes": m.used(), "swap_total_bytes": m.swap_total, "swap_used_bytes": m.swap_used()}));
                    let disk = sample.disk.map(|d| serde_json::json!({"total_bytes": d.total, "used_bytes": d.used, "available_bytes": d.available}));
                    let fans: Vec<_> = sample.fans.iter().map(|fan| serde_json::json!({"chip": fan.chip, "label": fan.label, "rpm": fan.rpm})).collect();
                    let batteries: Vec<_> = sample.batteries.iter().map(|b| serde_json::json!({"name": b.name, "percent": b.percent, "status": b.status, "health_percent": b.health_percent, "power_watts": b.power_watts, "seconds_remaining": b.seconds_remaining})).collect();
                    println!(
                        "{}",
                        serde_json::json!({"sampled_at_boot_microseconds": sample.sampled_at_boot_microseconds, "cpu_percent": sample.cpu_percent, "cpu_info": cpu_info, "cpu_cores": sample.cpu_cores, "memory": memory, "network_rx_bytes_per_second": sample.rx_per_second, "network_tx_bytes_per_second": sample.tx_per_second, "network_rx_bytes_total": sample.network_rx_bytes_total, "network_tx_bytes_total": sample.network_tx_bytes_total, "disk": disk, "disk_read_bytes_per_second": sample.disk_read_per_second, "disk_write_bytes_per_second": sample.disk_write_per_second, "cpu_temperature_celsius": sample.cpu_temperature, "fans": fans, "batteries": batteries})
                    );
                }
                None => println!("{sample:#?}"),
                Some(arg) => {
                    eprintln!("Unknown snapshot option: {arg}");
                    std::process::exit(2);
                }
            }
        }
        None | Some("--help" | "-h") => println!(
            "SysBar {}\n\nUsage: sysbar [--help|--version|snapshot|interfaces|sensors|status|doctor|serve]",
            env!("CARGO_PKG_VERSION")
        ),
        Some(command) => {
            eprintln!("Unknown command: {command}");
            std::process::exit(2);
        }
    }
}

fn service_status() -> zbus::Result<bool> {
    let connection = zbus::blocking::Connection::session()?;
    let bus = zbus::blocking::fdo::DBusProxy::new(&connection)?;
    bus.name_has_owner("io.github.Nyakooo.SysBar".try_into()?)
        .map_err(Into::into)
}
