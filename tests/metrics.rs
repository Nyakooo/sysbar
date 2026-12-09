use std::time::Duration;
use sysbar::{CpuTimes, cpu_usage, parse_cpu, parse_memory, parse_network, rate};

#[test]
fn cpu_counts_guest_once_and_rejects_resets() {
    let cpu = parse_cpu("cpu 100 20 30 400 10 3 2 5 9 1\ncpu0 50 10 15 200 5 1 1 2 4 0\n");
    assert_eq!(
        cpu["cpu"],
        CpuTimes {
            total: 570,
            idle: 410
        }
    );
    assert_eq!(
        cpu_usage(
            CpuTimes {
                total: 100,
                idle: 60
            },
            CpuTimes {
                total: 200,
                idle: 85
            }
        ),
        Some(75.0)
    );
    assert_eq!(
        cpu_usage(
            CpuTimes {
                total: 200,
                idle: 60
            },
            CpuTimes {
                total: 100,
                idle: 70
            }
        ),
        None
    );
}

#[test]
fn memory_uses_available_and_reports_swap() {
    let m = parse_memory(
        "MemTotal: 1000 kB\nMemAvailable: 400 kB\nSwapTotal: 200 kB\nSwapFree: 50 kB\n",
    )
    .unwrap();
    assert_eq!(m.used(), 600 * 1024);
    assert_eq!(m.swap_used(), 150 * 1024);
    assert!(parse_memory("MemTotal: broken kB\n").is_none());
}

#[test]
fn network_rates_use_elapsed_time_and_reject_resets() {
    let net = parse_network("  eth0: 1200 0 0 0 0 0 0 0 2400 0 0 0 0 0 0 0\n");
    assert_eq!(net["eth0"].tx, 2400);
    assert_eq!(rate(100, 400, Duration::from_millis(1500)), Some(200.0));
    assert_eq!(rate(400, 100, Duration::from_secs(1)), None);
    assert_eq!(rate(1, 2, Duration::ZERO), None);
}

#[test]
fn fan_sensors_use_hwmon_labels_and_ignore_invalid_inputs() {
    let root = std::env::temp_dir().join(format!("sysbar-fan-test-{}", std::process::id()));
    let chip = root.join("hwmon0");
    std::fs::create_dir_all(&chip).unwrap();
    std::fs::write(chip.join("name"), "testchip\n").unwrap();
    std::fs::write(chip.join("fan1_input"), "1350\n").unwrap();
    std::fs::write(chip.join("fan1_label"), "CPU fan\n").unwrap();
    std::fs::write(chip.join("fan2_input"), "invalid\n").unwrap();
    let fans = sysbar::fans_at(&root);
    assert_eq!(
        fans,
        vec![sysbar::Fan {
            chip: "testchip".into(),
            label: "CPU fan".into(),
            rpm: 1350
        }]
    );
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn hardware_sensors_keep_missing_data_distinct_from_zero() {
    use sysbar::hardware::{batteries_at, cpu_temperature, temperatures_at};
    let root = std::env::temp_dir().join(format!("sysbar-hardware-test-{}", std::process::id()));
    let hwmon = root.join("hwmon/hwmon0");
    let battery = root.join("power/BAT0");
    std::fs::create_dir_all(&hwmon).unwrap();
    std::fs::create_dir_all(&battery).unwrap();
    for (name, value) in [
        ("name", "coretemp"),
        ("temp1_input", "48000"),
        ("temp1_label", "Package id 0"),
        ("temp2_input", "bad"),
    ] {
        std::fs::write(hwmon.join(name), value).unwrap();
    }
    for (name, value) in [
        ("type", "Battery"),
        ("status", "Discharging"),
        ("energy_now", "30000000"),
        ("energy_full", "50000000"),
        ("energy_full_design", "60000000"),
        ("power_now", "10000000"),
    ] {
        std::fs::write(battery.join(name), value).unwrap();
    }
    let temps = temperatures_at(&root.join("hwmon"));
    assert_eq!(temps.len(), 1);
    assert_eq!(cpu_temperature(&temps), Some(48.0));
    let batteries = batteries_at(&root.join("power"));
    assert_eq!(batteries.len(), 1);
    assert_eq!(batteries[0].percent, Some(60.0));
    assert_eq!(batteries[0].power_watts, Some(10.0));
    assert_eq!(batteries[0].seconds_remaining, Some(10800));
    std::fs::remove_file(battery.join("power_now")).unwrap();
    assert_eq!(batteries_at(&root.join("power"))[0].power_watts, None);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn disk_io_uses_only_the_selected_device_and_kernel_sector_units() {
    use sysbar::disk::parse_diskstats;
    let input = "8 0 sda 10 0 100 0 20 0 300 0 0 0 0\n8 1 sda1 5 0 10 0 4 0 20 0 0 0 0\n";
    let io = parse_diskstats(input, 8, 1).unwrap();
    assert_eq!(io.read_bytes, 5120);
    assert_eq!(io.written_bytes, 10240);
    assert_eq!(parse_diskstats(input, 9, 0), None);
    assert_eq!(parse_diskstats("8 1 broken", 8, 1), None);
}

#[test]
fn filesystem_capacity_matches_real_root_filesystem() {
    let root = sysbar::disk::capacity(std::path::Path::new("/")).unwrap();
    assert!(root.total > 0);
    assert!(root.used <= root.total);
    assert!(root.available <= root.total);
    assert!(
        sysbar::disk::capacity(std::path::Path::new("/sysbar-path-that-does-not-exist")).is_none()
    );
}

#[test]
fn history_keeps_only_the_most_recent_values_in_order() {
    let mut history = sysbar::history::History::new(3);
    for sample in 1..=5 {
        history.push(sample);
    }
    assert_eq!(history.iter().copied().collect::<Vec<_>>(), vec![3, 4, 5]);
    let mut empty = sysbar::history::History::new(0);
    empty.push(1);
    assert_eq!(empty.iter().count(), 0);
}
