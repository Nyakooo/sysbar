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
            "SysBar {}\n\nUsage: sysbar [--help|--version|snapshot|interfaces|sensors|serve]",
            env!("CARGO_PKG_VERSION")
        ),
        Some(command) => {
            eprintln!("Unknown command: {command}");
            std::process::exit(2);
        }
    }
}
