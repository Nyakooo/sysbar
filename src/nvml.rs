//! Optional NVIDIA metrics. The caller must verify the PCI device is runtime-active.
use std::ffi::{CStr, CString, c_void};

#[derive(Default)]
pub struct Metrics {
    pub usage: Option<f64>,
    pub temperature: Option<f64>,
    pub used: Option<u64>,
    pub total: Option<u64>,
}

#[repr(C)]
struct Utilization {
    gpu: u32,
    memory: u32,
}
#[repr(C)]
struct Memory {
    total: u64,
    free: u64,
    used: u64,
}

pub fn read(pci_address: &str) -> Option<Metrics> {
    let address = CString::new(pci_address).ok()?;
    // NVML is optional and is never linked as a mandatory runtime dependency.
    unsafe {
        let library = libc::dlopen(
            c"libnvidia-ml.so.1".as_ptr(),
            libc::RTLD_LAZY | libc::RTLD_LOCAL,
        );
        if library.is_null() {
            return None;
        }
        let result = read_library(library, &address);
        libc::dlclose(library);
        result
    }
}

unsafe fn read_library(library: *mut c_void, address: &CStr) -> Option<Metrics> {
    unsafe fn symbol(library: *mut c_void, name: &CStr) -> Option<*mut c_void> {
        let pointer = unsafe { libc::dlsym(library, name.as_ptr()) };
        (!pointer.is_null()).then_some(pointer)
    }
    unsafe {
        let init: unsafe extern "C" fn() -> i32 =
            std::mem::transmute(symbol(library, c"nvmlInit_v2")?);
        let shutdown: unsafe extern "C" fn() -> i32 =
            std::mem::transmute(symbol(library, c"nvmlShutdown")?);
        let handle_by_pci: unsafe extern "C" fn(*const libc::c_char, *mut *mut c_void) -> i32 =
            std::mem::transmute(symbol(library, c"nvmlDeviceGetHandleByPciBusId_v2")?);
        let utilization: unsafe extern "C" fn(*mut c_void, *mut Utilization) -> i32 =
            std::mem::transmute(symbol(library, c"nvmlDeviceGetUtilizationRates")?);
        let temperature: unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32 =
            std::mem::transmute(symbol(library, c"nvmlDeviceGetTemperature")?);
        let memory: unsafe extern "C" fn(*mut c_void, *mut Memory) -> i32 =
            std::mem::transmute(symbol(library, c"nvmlDeviceGetMemoryInfo")?);
        if init() != 0 {
            return None;
        }
        let mut device = std::ptr::null_mut();
        let result = if handle_by_pci(address.as_ptr(), &mut device) == 0 && !device.is_null() {
            let mut util = Utilization { gpu: 0, memory: 0 };
            let mut temp = 0;
            let mut mem = Memory {
                total: 0,
                free: 0,
                used: 0,
            };
            let usage =
                (utilization(device, &mut util) == 0 && util.gpu <= 100).then_some(util.gpu as f64);
            let temperature = (temperature(device, 0, &mut temp) == 0).then_some(temp as f64);
            let memory_ok = memory(device, &mut mem) == 0;
            Some(Metrics {
                usage,
                temperature,
                used: memory_ok.then_some(mem.used),
                total: memory_ok.then_some(mem.total),
            })
        } else {
            None
        };
        shutdown();
        result
    }
}
