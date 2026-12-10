use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use sysbar::{Sample, Sampler};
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
    async fn metrics_updated(context: &zbus::object_server::SignalContext<'_>) -> zbus::Result<()>;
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
    insert_optional!("network_rx_bytes_per_second", sample.rx_per_second);
    insert_optional!("network_tx_bytes_per_second", sample.tx_per_second);
    insert_optional!("disk_read_bytes_per_second", sample.disk_read_per_second);
    insert_optional!("disk_write_bytes_per_second", sample.disk_write_per_second);
    insert_optional!("cpu_temperature_celsius", sample.cpu_temperature);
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
    if let Some(fan) = sample.fans.first() {
        values.insert("fan_rpm".into(), fan.rpm.into());
    }
    if let Some(battery) = sample.batteries.first() {
        insert_optional!("battery_percent", battery.percent);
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
        let clients = state.lock().unwrap().clients.clone();
        if Instant::now() >= next_cleanup {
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
            let sample = sampler.sample();
            {
                let mut state = state.lock().unwrap();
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
                state.sample = sample;
            }
            connection.emit_signal(None::<&str>, PATH, INTERFACE, "MetricsUpdated", &())?;
        }
        std::thread::sleep(Duration::from_secs(1));
    }
    Ok(())
}
