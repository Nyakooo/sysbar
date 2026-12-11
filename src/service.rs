use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use sysbar::{MonitorConfig, Sample, Sampler};
use zbus::blocking::{connection::Builder, fdo::DBusProxy};
use zbus::message::Header;
use zbus::zvariant::OwnedValue;
use zbus::{fdo, interface};

const NAME: &str = "io.github.Nyakooo.SysBar";
const PATH: &str = "/io/github/Nyakooo/SysBar";
const INTERFACE: &str = "io.github.Nyakooo.SysBar1";

#[derive(Default)]
struct State {
    clients: HashSet<String>,
    config: MonitorConfig,
    capabilities: Vec<String>,
    sample: Sample,
    history: HashMap<String, sysbar::history::History<(u64, f64)>>,
}

struct Service(Arc<Mutex<State>>);

#[interface(name = "io.github.Nyakooo.SysBar1")]
impl Service {
    fn get_version(&self) -> &str {
        env!("CARGO_PKG_VERSION")
    }

    fn get_snapshot(&self) -> HashMap<String, OwnedValue> {
        let state = self.0.lock().unwrap();
        snapshot_values(&state.sample)
    }

    fn get_capabilities(&self) -> Vec<String> {
        self.0.lock().unwrap().capabilities.clone()
    }

    fn get_history(&self, metric: &str) -> Vec<(u64, f64)> {
        let state = self.0.lock().unwrap();
        state
            .history
            .get(metric)
            .map(|history| history.iter().copied().collect())
            .unwrap_or_default()
    }

    fn subscribe(&self, #[zbus(header)] header: Header<'_>) -> fdo::Result<()> {
        let sender = header
            .sender()
            .ok_or_else(|| fdo::Error::Failed("Missing sender".into()))?;
        self.0.lock().unwrap().clients.insert(sender.to_string());
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn set_config(
        &self,
        metrics: Vec<String>,
        interfaces: Vec<String>,
        mount: String,
        intervals: Vec<u32>,
        temperature_sensor: String,
        #[zbus(header)] header: Header<'_>,
        #[zbus(signal_context)] context: zbus::object_server::SignalContext<'_>,
    ) -> fdo::Result<()> {
        let sender = header
            .sender()
            .ok_or_else(|| fdo::Error::Failed("Missing sender".into()))?;
        let config = MonitorConfig::from_selection(
            &metrics,
            interfaces,
            mount,
            intervals,
            temperature_sensor,
        )
        .map_err(|e| fdo::Error::InvalidArgs(e.into()))?;
        let changed = {
            let mut state = self.0.lock().unwrap();
            if !state.clients.contains(sender.as_str()) {
                return Err(fdo::Error::AccessDenied("Subscribe first".into()));
            }
            if state.config != config {
                state.history.clear();
                state.config = config;
                true
            } else {
                false
            }
        };
        if changed {
            Self::config_changed(&context)
                .await
                .map_err(|error| fdo::Error::Failed(error.to_string()))?;
        }
        Ok(())
    }

    fn unsubscribe(&self, #[zbus(header)] header: Header<'_>) -> fdo::Result<()> {
        let sender = header
            .sender()
            .ok_or_else(|| fdo::Error::Failed("Missing sender".into()))?;
        self.0.lock().unwrap().clients.remove(sender.as_str());
        Ok(())
    }

    fn get_health(&self) -> &str {
        "running"
    }

    #[zbus(signal)]
    async fn capabilities_changed(
        context: &zbus::object_server::SignalContext<'_>,
    ) -> zbus::Result<()>;

    #[zbus(signal)]
    async fn config_changed(context: &zbus::object_server::SignalContext<'_>) -> zbus::Result<()>;

    #[zbus(signal)]
    async fn metrics_updated(context: &zbus::object_server::SignalContext<'_>) -> zbus::Result<()>;
}

fn available_metrics(sample: &Sample) -> Vec<String> {
    let mut result = Vec::new();
    for (name, present) in [
        (
            "cpu",
            sample.cpu_info.is_some() || sample.cpu_percent.is_some(),
        ),
        ("memory", sample.memory.is_some()),
        ("network", sample.network_rx_bytes_total.is_some()),
        ("disk", sample.disk.is_some()),
        ("temperature", sample.cpu_temperature.is_some()),
        ("fan", !sample.fans.is_empty()),
        ("battery", !sample.batteries.is_empty()),
        (
            "gpu",
            sample.gpus.iter().any(|gpu| {
                gpu.usage_percent.is_some()
                    || gpu.temperature_celsius.is_some()
                    || gpu.memory_total_bytes.is_some()
            }),
        ),
    ] {
        if present {
            result.push(name.to_owned());
        }
    }
    result
}

fn snapshot_values(sample: &Sample) -> HashMap<String, OwnedValue> {
    let mut values = HashMap::new();
    macro_rules! insert_optional {
        ($name:expr, $value:expr) => {
            if let Some(value) = $value {
                values.insert($name.to_owned(), OwnedValue::from(value));
            }
        };
    }
    insert_optional!(
        "sampled_at_boot_microseconds",
        sample.sampled_at_boot_microseconds
    );
    insert_optional!("cpu_percent", sample.cpu_percent);
    for (name, value) in &sample.cpu_cores {
        values.insert(format!("{name}_percent"), (*value).into());
    }
    insert_optional!("network_rx_bytes_per_second", sample.rx_per_second);
    insert_optional!("network_tx_bytes_per_second", sample.tx_per_second);
    insert_optional!("network_rx_bytes_total", sample.network_rx_bytes_total);
    insert_optional!("network_tx_bytes_total", sample.network_tx_bytes_total);
    insert_optional!("disk_read_bytes_per_second", sample.disk_read_per_second);
    insert_optional!("disk_write_bytes_per_second", sample.disk_write_per_second);
    insert_optional!("cpu_temperature_celsius", sample.cpu_temperature);
    if let Some(info) = &sample.cpu_info {
        if let Some(model) = &info.model {
            values.insert(
                "cpu_model".into(),
                zbus::zvariant::Str::from(model.as_str()).into(),
            );
        }
        values.insert(
            "cpu_logical_cores".into(),
            (info.logical_cores as u64).into(),
        );
        insert_optional!("cpu_physical_cores", info.physical_cores.map(|v| v as u64));
        insert_optional!("cpu_frequency_mhz", info.frequency_mhz);
    }
    if let Some(memory) = sample.memory {
        values.insert("memory_total_bytes".into(), memory.total.into());
        values.insert("memory_available_bytes".into(), memory.available.into());
        values.insert("swap_total_bytes".into(), memory.swap_total.into());
        values.insert("swap_used_bytes".into(), memory.swap_used().into());
    }
    if let Some(disk) = sample.disk {
        values.insert("disk_total_bytes".into(), disk.total.into());
        values.insert("disk_used_bytes".into(), disk.used.into());
        values.insert("disk_available_bytes".into(), disk.available.into());
    }
    values.insert("fan_count".into(), (sample.fans.len() as u64).into());
    for (index, fan) in sample.fans.iter().enumerate() {
        values.insert(
            format!("fan_{index}_name"),
            zbus::zvariant::Str::from(format!("{} / {}", fan.chip, fan.label)).into(),
        );
        values.insert(format!("fan_{index}_rpm"), fan.rpm.into());
    }
    values.insert(
        "battery_count".into(),
        (sample.batteries.len() as u64).into(),
    );
    for (index, battery) in sample.batteries.iter().enumerate() {
        values.insert(
            format!("battery_{index}_name"),
            zbus::zvariant::Str::from(battery.name.as_str()).into(),
        );
        if let Some(status) = &battery.status {
            values.insert(
                format!("battery_{index}_status"),
                zbus::zvariant::Str::from(status.as_str()).into(),
            );
        }
        if let Some(value) = battery.percent {
            values.insert(format!("battery_{index}_percent"), value.into());
        }
        if let Some(value) = battery.health_percent {
            values.insert(format!("battery_{index}_health_percent"), value.into());
        }
        if let Some(value) = battery.power_watts {
            values.insert(format!("battery_{index}_power_watts"), value.into());
        }
        if let Some(value) = battery.seconds_remaining {
            values.insert(format!("battery_{index}_seconds_remaining"), value.into());
        }
    }
    if let Some(fan) = sample.fans.first() {
        values.insert("fan_rpm".into(), fan.rpm.into());
    }
    if let Some(battery) = sample.batteries.first() {
        insert_optional!("battery_percent", battery.percent);
    }
    if let Some(gpu) = sample.gpus.iter().find(|gpu| {
        gpu.usage_percent.is_some()
            || gpu.temperature_celsius.is_some()
            || gpu.memory_total_bytes.is_some()
    }) {
        insert_optional!("gpu_percent", gpu.usage_percent);
        insert_optional!("gpu_temperature_celsius", gpu.temperature_celsius);
        insert_optional!("gpu_memory_used_bytes", gpu.memory_used_bytes);
        insert_optional!("gpu_memory_total_bytes", gpu.memory_total_bytes);
    }
    values
}

pub fn run() -> zbus::Result<()> {
    let state = Arc::new(Mutex::new(State::default()));
    let connection = Builder::session()?
        .serve_at(PATH, Service(state.clone()))?
        .name(NAME)?
        .build()?;
    let bus = DBusProxy::new(&connection)?;
    let mut sampler = Sampler::default();
    let mut idle_since = Instant::now();
    let mut next_cleanup = Instant::now();
    loop {
        if Instant::now() >= next_cleanup {
            let clients = state.lock().unwrap().clients.clone();
            for client in clients {
                let alive = client
                    .as_str()
                    .try_into()
                    .ok()
                    .and_then(|name| bus.name_has_owner(name).ok())
                    .unwrap_or(false);
                if !alive {
                    state.lock().unwrap().clients.remove(&client);
                }
            }
            next_cleanup = Instant::now() + Duration::from_secs(5);
        }
        if state.lock().unwrap().clients.is_empty() {
            if idle_since.elapsed() >= Duration::from_secs(30) {
                break;
            }
        } else {
            idle_since = Instant::now();
            sampler.set_config(state.lock().unwrap().config.clone());
            if let Some(sample) = sampler.refresh() {
                let capabilities_changed = {
                    let mut state = state.lock().unwrap();
                    let capabilities = available_metrics(sample);
                    let changed = capabilities != state.capabilities;
                    state.capabilities = capabilities;
                    if let Some(timestamp) = sample.sampled_at_boot_microseconds {
                        let memory_percent = sample.memory.and_then(|m| {
                            (m.total > 0).then(|| m.used() as f64 * 100.0 / m.total as f64)
                        });
                        for (key, value) in [
                            ("cpu", sample.cpu_percent),
                            ("memory", memory_percent),
                            ("network_rx", sample.rx_per_second),
                            ("network_tx", sample.tx_per_second),
                            ("disk_read", sample.disk_read_per_second),
                            ("disk_write", sample.disk_write_per_second),
                        ] {
                            if let Some(value) = value {
                                state
                                    .history
                                    .entry(key.to_string())
                                    .or_insert_with(|| sysbar::history::History::new(300))
                                    .push((timestamp, value));
                            }
                        }
                    }
                    state.sample = sample.clone();
                    changed
                };
                if capabilities_changed {
                    connection.emit_signal(
                        None::<&str>,
                        PATH,
                        INTERFACE,
                        "CapabilitiesChanged",
                        &(),
                    )?;
                }
                connection.emit_signal(None::<&str>, PATH, INTERFACE, "MetricsUpdated", &())?;
            }
        }
        std::thread::sleep(Duration::from_secs(1));
    }
    Ok(())
}
