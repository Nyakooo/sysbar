mod service;

use std::{env, thread, time::Duration};
use sysbar::{Sampler, fans_at, physical_interfaces};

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
            if fans.is_empty() {
                println!("No accessible fan sensors");
            }
            for fan in fans {
                println!("{} / {}: {} RPM", fan.chip, fan.label, fan.rpm);
            }
        }
        Some("interfaces") => {
            for interface in physical_interfaces() {
                println!("{interface}");
            }
        }
        Some("snapshot") => {
            let mut sampler = Sampler::default();
            sampler.sample();
            thread::sleep(Duration::from_secs(1));
            println!("{:#?}", sampler.sample());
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
