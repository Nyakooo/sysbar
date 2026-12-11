//! CPU identity and topology from kernel-provided information.
use std::collections::HashSet;
use std::fs;
use std::path::Path;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct CpuInfo {
    pub model: Option<String>,
    pub logical_cores: usize,
    pub physical_cores: Option<usize>,
    pub frequency_mhz: Option<f64>,
}

pub fn read(cpuinfo: &str, sysfs: &Path) -> CpuInfo {
    let model = cpuinfo
        .lines()
        .filter_map(|line| line.split_once(':'))
        .find_map(|(key, value)| {
            matches!(key.trim(), "model name" | "Hardware" | "Processor")
                .then(|| value.trim())
                .filter(|v| !v.is_empty())
                .map(str::to_owned)
        });
    let mut cores = HashSet::new();
    let mut logical = 0;
    let mut topology_count = 0;
    let mut frequencies = Vec::new();
    for entry in fs::read_dir(sysfs).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let Some(index) = name.strip_prefix("cpu") else {
            continue;
        };
        if index.is_empty() || !index.bytes().all(|c| c.is_ascii_digit()) {
            continue;
        }
        let path = entry.path();
        if fs::read_to_string(path.join("online"))
            .ok()
            .is_some_and(|v| v.trim() == "0")
        {
            continue;
        }
        logical += 1;
        let package = fs::read_to_string(path.join("topology/physical_package_id"));
        let core = fs::read_to_string(path.join("topology/core_id"));
        if let (Ok(package), Ok(core)) = (package, core) {
            cores.insert((package.trim().to_owned(), core.trim().to_owned()));
            topology_count += 1;
        }
        if let Some(khz) = fs::read_to_string(path.join("cpufreq/scaling_cur_freq"))
            .ok()
            .and_then(|v| v.trim().parse::<u64>().ok())
        {
            frequencies.push(khz);
        }
    }
    let frequency_mhz = if frequencies.is_empty() {
        cpuinfo
            .lines()
            .filter_map(|line| line.split_once(':'))
            .find_map(|(key, value)| {
                (key.trim() == "cpu MHz")
                    .then(|| value.trim().parse::<f64>().ok())
                    .flatten()
            })
    } else {
        Some(frequencies.iter().map(|v| *v as f64).sum::<f64>() / frequencies.len() as f64 / 1000.0)
    };
    CpuInfo {
        model,
        logical_cores: logical,
        physical_cores: (logical > 0 && topology_count == logical).then_some(cores.len()),
        frequency_mhz,
    }
}
