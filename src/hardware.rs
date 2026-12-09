//! Optional hardware data from the kernel's hwmon and power-supply interfaces.
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, PartialEq)]
pub struct Temperature {
    pub chip: String,
    pub label: String,
    pub celsius: f64,
}

/// Read temperatures with their hardware labels. A missing or invalid input is absent.
pub fn temperatures_at(root: &Path) -> Vec<Temperature> {
    let mut temperatures = Vec::new();
    for chip in fs::read_dir(root).into_iter().flatten().flatten() {
        let path = chip.path();
        let name = read_text(path.join("name"))
            .unwrap_or_else(|| chip.file_name().to_string_lossy().into_owned());
        for entry in fs::read_dir(&path).into_iter().flatten().flatten() {
            let filename = entry.file_name();
            let filename = filename.to_string_lossy();
            let Some(index) = filename
                .strip_prefix("temp")
                .and_then(|s| s.strip_suffix("_input"))
            else {
                continue;
            };
            if index.is_empty() || !index.chars().all(|c| c.is_ascii_digit()) {
                continue;
            }
            let Some(value) = read_number::<i64>(entry.path()) else {
                continue;
            };
            let label = read_text(path.join(format!("temp{index}_label")))
                .unwrap_or_else(|| format!("Temperature {index}"));
            temperatures.push(Temperature {
                chip: name.clone(),
                label,
                celsius: value as f64 / 1000.0,
            });
        }
    }
    temperatures.sort_by(|a, b| (&a.chip, &a.label).cmp(&(&b.chip, &b.label)));
    temperatures
}

/// Prefer explicitly labelled package sensors on recognized CPU monitoring chips.
pub fn cpu_temperature(temperatures: &[Temperature]) -> Option<f64> {
    temperatures
        .iter()
        .filter_map(|sensor| {
            let chip = sensor.chip.to_ascii_lowercase();
            let label = sensor.label.to_ascii_lowercase();
            let is_cpu = [
                "coretemp",
                "k10temp",
                "zenpower",
                "cpu_thermal",
                "cpu-thermal",
                "soc_thermal",
                "soc-thermal",
            ]
            .iter()
            .any(|name| chip.contains(name));
            if !is_cpu {
                return None;
            }
            let priority = if label.contains("package") || label == "tdie" {
                0
            } else if label == "tctl" {
                1
            } else {
                2
            };
            Some((priority, sensor.celsius))
        })
        .min_by_key(|(priority, _)| *priority)
        .map(|(_, value)| value)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Battery {
    pub name: String,
    pub percent: Option<f64>,
    pub status: Option<String>,
    pub health_percent: Option<f64>,
    pub power_watts: Option<f64>,
    pub seconds_remaining: Option<u64>,
}

fn read_text(path: PathBuf) -> Option<String> {
    fs::read_to_string(path)
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
}
fn read_number<T: std::str::FromStr>(path: PathBuf) -> Option<T> {
    read_text(path)?.parse().ok()
}
fn ratio(numerator: Option<u64>, denominator: Option<u64>) -> Option<f64> {
    let (n, d) = (numerator?, denominator?);
    (d != 0).then(|| 100.0 * n as f64 / d as f64)
}

/// Read each battery separately; absent attributes remain unavailable.
pub fn batteries_at(root: &Path) -> Vec<Battery> {
    let mut batteries = Vec::new();
    for device in fs::read_dir(root).into_iter().flatten().flatten() {
        let path = device.path();
        if read_text(path.join("type")).as_deref() != Some("Battery")
            || read_number::<u8>(path.join("present")) == Some(0)
        {
            continue;
        }
        let read = |name: &str| read_number::<u64>(path.join(name));
        let energy_now = read("energy_now");
        let energy_full = read("energy_full");
        let charge_now = read("charge_now");
        let charge_full = read("charge_full");
        let percent = read("capacity")
            .filter(|n| *n <= 100)
            .map(|n| n as f64)
            .or_else(|| ratio(energy_now, energy_full))
            .or_else(|| ratio(charge_now, charge_full));
        let health_percent = ratio(energy_full, read("energy_full_design"))
            .or_else(|| ratio(charge_full, read("charge_full_design")));
        let status = read_text(path.join("status"));
        let power_uw = read("power_now").or_else(|| {
            let current = read("current_now")? as u128;
            let voltage = read("voltage_now")? as u128;
            u64::try_from(current.checked_mul(voltage)? / 1_000_000).ok()
        });
        let seconds_remaining = if status.as_deref() == Some("Discharging") {
            match (energy_now, power_uw) {
                (Some(energy), Some(power)) if power > 0 => {
                    u64::try_from((energy as u128) * 3600 / power as u128).ok()
                }
                _ => match (charge_now, read("current_now")) {
                    (Some(charge), Some(current)) if current > 0 => {
                        u64::try_from((charge as u128) * 3600 / current as u128).ok()
                    }
                    _ => None,
                },
            }
        } else {
            None
        };
        batteries.push(Battery {
            name: device.file_name().to_string_lossy().into_owned(),
            percent,
            status,
            health_percent,
            power_watts: power_uw.map(|p| p as f64 / 1_000_000.0),
            seconds_remaining,
        });
    }
    batteries.sort_by(|a, b| a.name.cmp(&b.name));
    batteries
}
