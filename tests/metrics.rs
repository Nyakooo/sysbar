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

#[test]
fn monitor_configuration_validates_selection_and_deduplicates_interfaces() {
    let cfg = sysbar::MonitorConfig::from_selection(
        &["cpu".into(), "network".into(), "gpu".into()],
        vec!["lo".into(), "lo".into()],
        "/".into(),
        vec![1, 1, 2, 2, 5, 5, 10, 15],
        String::new(),
    )
    .unwrap();
    assert!(cfg.cpu && cfg.network && cfg.gpu);
    assert!(!cfg.disk && !cfg.memory);
    assert_eq!(cfg.interfaces, vec!["lo"]);
    assert!(
        sysbar::MonitorConfig::from_selection(&[], vec![], "/".into(), vec![0; 8], String::new())
            .is_err()
    );
    assert!(
        sysbar::MonitorConfig::from_selection(&[], vec![], "/".into(), vec![1; 7], String::new())
            .is_err()
    );
    assert!(
        sysbar::MonitorConfig::from_selection(
            &["bogus".into()],
            vec![],
            "/".into(),
            vec![1; 8],
            String::new()
        )
        .is_err()
    );
    assert!(
        sysbar::MonitorConfig::from_selection(
            &[],
            vec!["../eth0".into()],
            "/".into(),
            vec![1; 8],
            String::new()
        )
        .is_err()
    );
    assert!(
        sysbar::MonitorConfig::from_selection(
            &[],
            vec![],
            "relative".into(),
            vec![1; 8],
            String::new()
        )
        .is_err()
    );
}

#[test]
fn thermal_and_gpu_sensors_respect_labels_and_suspended_devices() {
    let root = std::env::temp_dir().join(format!("sysbar-devices-{}", std::process::id()));
    let thermal = root.join("thermal/thermal_zone0");
    let cpu = root.join("thermal/thermal_zone1");
    let gpu = root.join("drm/card0/device");
    std::fs::create_dir_all(&thermal).unwrap();
    std::fs::create_dir_all(&cpu).unwrap();
    std::fs::create_dir_all(gpu.join("power")).unwrap();
    std::fs::write(thermal.join("type"), "wifi").unwrap();
    std::fs::write(thermal.join("temp"), "92000").unwrap();
    std::fs::write(cpu.join("type"), "cpu-thermal").unwrap();
    std::fs::write(cpu.join("temp"), "45000").unwrap();
    std::fs::write(gpu.join("power/runtime_status"), "suspended").unwrap();
    std::fs::write(gpu.join("gpu_busy_percent"), "55").unwrap();
    assert_eq!(
        sysbar::hardware::thermal_cpu_temperature(&root.join("thermal")),
        Some(45.0)
    );
    assert!(sysbar::hardware::gpus_at(&root.join("drm")).is_empty());
    std::fs::write(gpu.join("power/runtime_status"), "active").unwrap();
    assert_eq!(
        sysbar::hardware::gpus_at(&root.join("drm"))[0].usage_percent,
        Some(55.0)
    );
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn cpu_topology_and_frequency_are_read_from_online_cores() {
    let root = std::env::temp_dir().join(format!("sysbar-cpu-{}", std::process::id()));
    for (index, core) in [(0, 0), (1, 0), (2, 1)] {
        let path = root.join(format!("cpu{index}"));
        std::fs::create_dir_all(path.join("topology")).unwrap();
        std::fs::create_dir_all(path.join("cpufreq")).unwrap();
        std::fs::write(path.join("topology/physical_package_id"), "0").unwrap();
        std::fs::write(path.join("topology/core_id"), core.to_string()).unwrap();
        std::fs::write(path.join("cpufreq/scaling_cur_freq"), "2000000").unwrap();
    }
    let cpu = sysbar::cpu::read("model name : Example CPU\n", &root);
    assert_eq!(cpu.model.as_deref(), Some("Example CPU"));
    assert_eq!(cpu.logical_cores, 3);
    assert_eq!(cpu.physical_cores, Some(2));
    assert_eq!(cpu.frequency_mhz, Some(2000.0));
    std::fs::remove_file(root.join("cpu2/topology/core_id")).unwrap();
    assert_eq!(sysbar::cpu::read("", &root).physical_cores, None);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn disabled_monitors_do_not_report_stale_data() {
    let mut sampler = sysbar::Sampler::default();
    sampler.sample();
    let config =
        sysbar::MonitorConfig::from_selection(&[], vec![], "/".into(), vec![1; 8], String::new())
            .unwrap();
    sampler.set_config(config);
    let sample = sampler.sample();
    assert!(sample.cpu_percent.is_none() && sample.cpu_info.is_none());
    assert!(sample.memory.is_none() && sample.disk.is_none());
    assert!(sample.network_rx_bytes_total.is_none());
    assert!(sample.fans.is_empty() && sample.batteries.is_empty() && sample.gpus.is_empty());
}
