//! Graphics cards: how busy, how warm, how much of their own memory is used. Only read while "Show graphics card" is on.
//! Windows: the same system counters Task Manager uses (every brand). Linux: NVIDIA's own library, and the kernel's files for
//! the rest. Mac: how busy, from the system's own report.
use serde::Serialize;
use std::collections::{HashMap, VecDeque};

#[derive(Serialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Gpu {
    pub id: String,
    pub name: String,
    pub asleep: bool,           // a laptop's second card that is switched off to save power (never woken up by us)
    pub usage: Option<f64>,
    pub temp: Option<f64>,      // Celsius
    pub mem_used: Option<u64>,
    pub mem_total: Option<u64>,
    pub power: Option<f64>,     // watts
    pub fan: Option<String>,
    pub hist: Vec<f64>,
}

#[derive(Default)]
pub struct GpuReader { sys: sys::Sys, hist: HashMap<String, VecDeque<f64>> }
impl GpuReader {
    /// Every card in this computer, for the list in Settings.
    pub fn list(&mut self) -> Vec<Gpu> { self.sys.read(true) }
    /// The cards that are shown, with their graphs.
    pub fn shown(&mut self, off: &[String]) -> Vec<Gpu> {
        let mut v = self.sys.read(false);
        v.retain(|g| !off.contains(&g.id));
        for g in &mut v {
            let h = self.hist.entry(g.id.clone()).or_default();
            if g.asleep || g.usage.is_some() {
                h.push_back(g.usage.unwrap_or(0.0));
                if h.len() > crate::stats::HISTORY { h.pop_front(); }
            }
            g.hist = h.iter().copied().collect();
        }
        v
    }
}

/// "NVIDIA GeForce RTX 3070 Ti Laptop GPU" -> "RTX 3070 Ti Laptop": the part people know, short enough for the panel
#[allow(dead_code)]
pub fn short_name(n: &str) -> String {
    let mut s = n.replace("(R)", "").replace("(TM)", "").replace("(tm)", "");
    for cut in ["NVIDIA ", "GeForce ", "AMD "] { if let Some(r) = s.trim_start().strip_prefix(cut) { s = r.to_string(); } }
    if let Some(r) = s.trim_end().strip_suffix(" GPU") { s = r.to_string(); }
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.is_empty() { "Graphics card".into() } else { s }
}

// ------------------------------------------------------------------ Linux
#[cfg(target_os = "linux")]
mod sys {
    use super::{short_name, Gpu};
    use nvml_wrapper::{enum_wrappers::device::TemperatureSensor, Nvml};
    use std::path::{Path, PathBuf};
    use std::time::Instant;
    #[derive(Default)]
    pub struct Sys { nvml: Option<Nvml>, tried: Option<Instant>, names: std::collections::HashMap<String, String> }
    fn text(p: impl AsRef<Path>) -> Option<String> { std::fs::read_to_string(p).ok().map(|t| t.trim().to_string()) }
    fn num(p: impl AsRef<Path>) -> Option<f64> { text(p)?.parse().ok() }

    impl Sys {
        pub fn read(&mut self, only_names: bool) -> Vec<Gpu> {
            let mut out = vec![];
            let mut slots: Vec<PathBuf> = std::fs::read_dir("/sys/bus/pci/devices").map(|d| d.flatten().map(|e| e.path())
                .filter(|p| text(p.join("class")).map_or(false, |c| c.starts_with("0x03"))).collect()).unwrap_or_default();
            slots.sort();
            for d in slots {
                let id = d.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                let vendor = text(d.join("vendor")).unwrap_or_default();
                let mut g = Gpu { id: id.clone(), ..Default::default() };
                if vendor == "0x10de" {
                    let Some(info) = text(format!("/proc/driver/nvidia/gpus/{id}/information")) else { continue }; // no NVIDIA driver running
                    g.name = short_name(info.lines().find_map(|l| l.strip_prefix("Model:")).unwrap_or(""));
                    g.asleep = text(d.join("power/runtime_status")).as_deref() == Some("suspended");
                    if !g.asleep && !only_names { self.nvidia(&mut g); }
                } else {
                    if !d.join("drm").exists() { continue; }
                    let device = text(d.join("device")).unwrap_or_default();
                    g.name = self.names.entry(id).or_insert_with(|| pci_name(&vendor, &device)).clone();
                    g.asleep = text(d.join("power/runtime_status")).as_deref() == Some("suspended");
                    if !g.asleep { files(&d, &mut g); }
                    if !g.asleep && g.usage.is_none() && g.temp.is_none() && g.mem_total.is_none() { continue; } // nothing to show
                }
                out.push(g);
            }
            out
        }
        fn nvidia(&mut self, g: &mut Gpu) {
            if self.nvml.is_none() && self.tried.map_or(true, |t| t.elapsed().as_secs() >= 30) {
                self.tried = Some(Instant::now());
                self.nvml = Nvml::init().or_else(|_| Nvml::builder().lib_path("libnvidia-ml.so.1".as_ref()).init()).ok();
            }
            let Some(n) = &self.nvml else { return };
            let Ok(d) = n.device_by_pci_bus_id(g.id.as_str()) else { self.nvml = None; return };
            g.usage = d.utilization_rates().ok().map(|u| u.gpu as f64);
            g.temp = d.temperature(TemperatureSensor::Gpu).ok().map(|t| t as f64);
            if let Ok(m) = d.memory_info() { g.mem_used = Some(m.used); g.mem_total = Some(m.total); }
            g.power = d.power_usage().ok().map(|mw| mw as f64 / 1000.0);
            g.fan = d.fan_speed(0).ok().map(|p| format!("{p}%"));
            if g.usage.is_none() && g.temp.is_none() { self.nvml = None; } // driver was updated or reset: start again next time
        }
    }
    /// AMD (and what Intel offers) straight from the kernel
    fn files(d: &Path, g: &mut Gpu) {
        g.usage = num(d.join("gpu_busy_percent")).map(|v| v.clamp(0.0, 100.0));
        g.mem_total = num(d.join("mem_info_vram_total")).filter(|t| *t > 0.0).map(|v| v as u64);
        g.mem_used = g.mem_total.and(num(d.join("mem_info_vram_used"))).map(|v| v as u64);
        for h in std::fs::read_dir(d.join("hwmon")).into_iter().flatten().flatten().map(|e| e.path()) {
            g.temp = num(h.join("temp1_input")).map(|v| v / 1000.0).filter(|c| *c > 0.0 && *c < 150.0).or(g.temp);
            g.power = num(h.join("power1_average")).or_else(|| num(h.join("power1_input"))).map(|v| v / 1e6).filter(|w| *w > 0.0).or(g.power);
            if let (Some(p), Some(max)) = (num(h.join("pwm1")), num(h.join("pwm1_max"))) { if max > 0.0 { g.fan = Some(format!("{:.0}%", 100.0 * p / max)); } }
        }
    }
    /// the card's name from the system's list of devices
    fn pci_name(vendor: &str, device: &str) -> String {
        let brand = match vendor { "0x1002" => "AMD", "0x8086" => "Intel", _ => "" };
        let ids = ["/usr/share/misc/pci.ids", "/usr/share/hwdata/pci.ids"].iter().find_map(|p| std::fs::read(p).ok()).map(|b| String::from_utf8_lossy(&b).to_string()).unwrap_or_default();
        super::from_pci_ids(&ids, vendor.trim_start_matches("0x"), device.trim_start_matches("0x")).unwrap_or_else(|| format!("{brand} graphics").trim().to_string())
    }
}
/// looks a card up in pci.ids: "Navi 32 [Radeon RX 7700 XT / 7800 XT]" -> "Radeon RX 7700 XT / 7800 XT"
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn from_pci_ids(ids: &str, vendor: &str, device: &str) -> Option<String> {
    let mut mine = false;
    for l in ids.lines() {
        if l.starts_with('#') || l.is_empty() { continue; }
        if !l.starts_with('\t') { if mine { return None; } mine = l.starts_with(vendor); continue; }
        if !mine || l.starts_with("\t\t") { continue; }
        if let Some(n) = l.trim_start().strip_prefix(device) {
            let n = n.trim();
            return Some(match (n.find('['), n.rfind(']')) { (Some(a), Some(b)) if a < b => n[a + 1..b].to_string(), _ => return None });
        }
    }
    None
}

// ------------------------------------------------------------------ Windows
/// "pid_5348_luid_0x00000000_0x0000BC36_phys_0_eng_3_engtype_3D" -> (which card, which engine)
#[cfg_attr(not(windows), allow(dead_code))]
fn counter_place(n: &str) -> Option<((u32, u32), String)> {
    let n = n.to_ascii_lowercase();
    let r = &n[n.find("luid_0x")? + 5..];
    let mut p = r.split('_');
    let hex = |s: Option<&str>| u32::from_str_radix(s?.strip_prefix("0x")?, 16).ok();
    let id = (hex(p.next())?, hex(p.next())?);
    let engine = r.find("phys_").map(|i| r[i..].split("_engtype").next().unwrap_or("").to_string()).unwrap_or_default();
    Some((id, engine))
}
/// Task Manager's way: add up all programs per engine, the busiest engine is how busy the card is
#[cfg_attr(not(windows), allow(dead_code))]
fn busiest(items: &[(String, f64)]) -> HashMap<(u32, u32), f64> {
    let mut eng: HashMap<((u32, u32), String), f64> = HashMap::new();
    for (n, v) in items { if let Some(k) = counter_place(n) { *eng.entry(k).or_default() += v.max(0.0); } }
    let mut out: HashMap<(u32, u32), f64> = HashMap::new();
    for ((id, _), v) in eng { let o = out.entry(id).or_default(); *o = o.max(v.min(100.0)); }
    out
}
#[cfg(windows)]
mod sys {
    use super::{busiest, counter_place, short_name, Gpu};
    use std::{collections::HashMap, mem::{size_of, zeroed}, ptr::null_mut, time::Instant};
    use windows_sys::{Wdk::Graphics::Direct3D::*, Win32::Foundation::LUID, Win32::System::Performance::*};
    struct Card { luid: LUID, id: String, name: String, own: u64, shared: u64 }
    pub struct Sys { cards: Vec<Card>, looked: Option<Instant>, query: isize, load: isize, mem: isize, smem: isize }
    impl Default for Sys { fn default() -> Self { Sys { cards: vec![], looked: None, query: 0, load: 0, mem: 0, smem: 0 } } }
    impl Drop for Sys { fn drop(&mut self) { if self.query != 0 { unsafe { PdhCloseQuery(self.query); } } } }

    fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() }
    unsafe fn ask<T>(card: u32, what: KMTQUERYADAPTERINFOTYPE, into: &mut T) -> bool {
        let mut q = D3DKMT_QUERYADAPTERINFO { hAdapter: card, Type: what, pPrivateDriverData: into as *mut T as *mut _, PrivateDriverDataSize: size_of::<T>() as u32 };
        D3DKMTQueryAdapterInfo(&mut q) >= 0
    }
    fn cards() -> Vec<Card> {
        let mut out: Vec<Card> = vec![];
        unsafe {
            let mut e = D3DKMT_ENUMADAPTERS2 { NumAdapters: 0, pAdapters: null_mut() };
            if D3DKMTEnumAdapters2(&mut e) < 0 || e.NumAdapters == 0 { return out; }
            let mut list: Vec<D3DKMT_ADAPTERINFO> = vec![zeroed(); e.NumAdapters as usize];
            e.pAdapters = list.as_mut_ptr();
            if D3DKMTEnumAdapters2(&mut e) < 0 { return out; }
            for a in list.iter().take(e.NumAdapters as usize) {
                let mut kind = 0u32; // bit 0: can draw, bit 2: not a real card
                let mut reg: D3DKMT_ADAPTERREGISTRYINFO = zeroed();
                let mut seg: D3DKMT_SEGMENTSIZEINFO = zeroed();
                if ask(a.hAdapter, KMTQAITYPE_ADAPTERTYPE, &mut kind) && kind & 1 != 0 && kind & 4 == 0 && ask(a.hAdapter, KMTQAITYPE_ADAPTERREGISTRYINFO, &mut reg) {
                    ask(a.hAdapter, KMTQAITYPE_GETSEGMENTSIZE, &mut seg);
                    let full: String = String::from_utf16_lossy(&reg.AdapterString).split('\0').next().unwrap_or("").trim().to_string();
                    let twin = out.iter().filter(|c| c.id.starts_with(&format!("{full}#"))).count();
                    out.push(Card { luid: a.AdapterLuid, id: format!("{full}#{twin}"), name: short_name(&full), own: seg.DedicatedVideoMemorySize + seg.DedicatedSystemMemorySize, shared: seg.SharedSystemMemorySize });
                }
                D3DKMTCloseAdapter(&D3DKMT_CLOSEADAPTER { hAdapter: a.hAdapter });
            }
        }
        out
    }
    /// temperature and fan, from the graphics driver (Windows 10 1803 and newer; not every driver answers)
    fn heat(luid: LUID) -> (Option<f64>, Option<String>) {
        unsafe {
            let mut o = D3DKMT_OPENADAPTERFROMLUID { AdapterLuid: luid, hAdapter: 0 };
            if D3DKMTOpenAdapterFromLuid(&mut o) < 0 { return (None, None); }
            let mut p: D3DKMT_ADAPTER_PERFDATA = zeroed();
            let ok = ask(o.hAdapter, KMTQAITYPE_ADAPTERPERFDATA, &mut p);
            D3DKMTCloseAdapter(&D3DKMT_CLOSEADAPTER { hAdapter: o.hAdapter });
            if !ok { return (None, None); }
            let c = p.Temperature as f64 / 10.0;
            ((c > 0.0 && c < 150.0).then_some(c), (p.FanRPM > 0 && p.FanRPM < 20000).then(|| format!("{} rpm", p.FanRPM)))
        }
    }
    fn values(counter: isize) -> Vec<(String, f64)> {
        unsafe {
            let (mut size, mut n) = (0u32, 0u32);
            if counter == 0 || PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut n, null_mut()) != PDH_MORE_DATA || size == 0 { return vec![]; }
            let mut buf = vec![0u64; size as usize / 8 + 1]; // u64: the list needs 8-byte alignment
            let items = buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
            if PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut n, items) != 0 { return vec![]; }
            std::slice::from_raw_parts(items, n as usize).iter().filter(|i| i.FmtValue.CStatus <= 1).map(|i| {
                let len = (0..512).take_while(|k| *i.szName.add(*k) != 0).count();
                (String::from_utf16_lossy(std::slice::from_raw_parts(i.szName, len)), i.FmtValue.Anonymous.doubleValue)
            }).collect()
        }
    }
    impl Sys {
        pub fn read(&mut self, only_names: bool) -> Vec<Gpu> {
            if self.looked.map_or(true, |t| t.elapsed().as_secs() >= 30) { self.cards = cards(); self.looked = Some(Instant::now()); } // a driver update gives cards a new number
            if only_names { return self.cards.iter().map(|c| Gpu { id: c.id.clone(), name: c.name.clone(), ..Default::default() }).collect(); }
            unsafe {
                if self.query == 0 && PdhOpenQueryW(std::ptr::null(), 0, &mut self.query) == 0 {
                    PdhAddEnglishCounterW(self.query, wide(r"\GPU Engine(*)\Utilization Percentage").as_ptr(), 0, &mut self.load);
                    PdhAddEnglishCounterW(self.query, wide(r"\GPU Adapter Memory(*)\Dedicated Usage").as_ptr(), 0, &mut self.mem);
                    PdhAddEnglishCounterW(self.query, wide(r"\GPU Adapter Memory(*)\Shared Usage").as_ptr(), 0, &mut self.smem);
                    PdhCollectQueryData(self.query); // "how busy" needs two readings; the first one is this
                }
                PdhCollectQueryData(self.query);
            }
            let load = busiest(&values(self.load));
            let sum = |c: isize| { let mut m: HashMap<(u32, u32), f64> = HashMap::new(); for (n, v) in values(c) { if let Some((k, _)) = counter_place(&n) { *m.entry(k).or_default() += v; } } m };
            let (own, shared) = (sum(self.mem), sum(self.smem));
            self.cards.iter().map(|c| {
                let k = (c.luid.HighPart as u32, c.luid.LowPart);
                let built_in = c.own < 1 << 30; // graphics inside the processor borrow the computer's memory
                let (temp, fan) = heat(c.luid);
                let used = own.get(&k).map(|v| *v + if built_in { shared.get(&k).copied().unwrap_or(0.0) } else { 0.0 });
                let total = if built_in { c.own + c.shared } else { c.own };
                Gpu { id: c.id.clone(), name: c.name.clone(), usage: load.get(&k).copied(), temp, fan, mem_used: used.map(|v| v as u64), mem_total: (total > 0).then_some(total), ..Default::default() }
            }).collect()
        }
    }
}

// ------------------------------------------------------------------ Mac
/// reads `ioreg`'s report: one entry per graphics chip, with "model" and "Device Utilization %"
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn from_ioreg(t: &str) -> Vec<(String, Option<f64>)> {
    t.split("+-o ").skip(1).filter_map(|e| {
        let model = e.lines().find_map(|l| l.trim_start_matches([' ', '|']).strip_prefix("\"model\" = ")).map(|v| v.trim_matches(['<', '>', '"']).to_string());
        let use_ = e.split("\"Device Utilization %\"=").nth(1).and_then(|r| r.split(|c: char| !c.is_ascii_digit()).next()?.parse::<f64>().ok());
        (model.is_some() || use_.is_some()).then(|| (model.unwrap_or_else(|| "Graphics".into()), use_.map(|v| v.min(100.0))))
    }).collect()
}
#[cfg(target_os = "macos")]
mod sys {
    use super::{from_ioreg, short_name, Gpu};
    #[derive(Default)]
    pub struct Sys;
    impl Sys {
        pub fn read(&mut self, _only_names: bool) -> Vec<Gpu> {
            let Ok(o) = std::process::Command::new("/usr/sbin/ioreg").args(["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"]).output() else { return vec![] };
            from_ioreg(&String::from_utf8_lossy(&o.stdout)).into_iter().enumerate()
                .map(|(i, (n, u))| Gpu { id: format!("{n}#{i}"), name: short_name(&n), usage: u, ..Default::default() }).collect()
        }
    }
}
#[cfg(not(any(target_os = "linux", windows, target_os = "macos")))]
mod sys { #[derive(Default)] pub struct Sys; impl Sys { pub fn read(&mut self, _: bool) -> Vec<super::Gpu> { vec![] } } }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names() {
        assert_eq!(short_name("NVIDIA GeForce RTX 3070 Ti Laptop GPU"), "RTX 3070 Ti Laptop");
        assert_eq!(short_name("AMD Radeon RX 7800 XT"), "Radeon RX 7800 XT");
        assert_eq!(short_name("Intel(R) UHD Graphics 770"), "Intel UHD Graphics 770");
        assert_eq!(short_name(""), "Graphics card");
    }
    #[test]
    fn device_list() {
        let t = "# x\n1002  AMD\n\t164c  Lucienne\n\t747e  Navi 32 [Radeon RX 7700 XT / 7800 XT]\n\t\t1002 747e  Other\n10de  NVIDIA\n\t747e  Wrong [Wrong]\n";
        assert_eq!(from_pci_ids(t, "1002", "747e").as_deref(), Some("Radeon RX 7700 XT / 7800 XT"));
        assert_eq!(from_pci_ids(t, "1002", "164c"), None);
        assert_eq!(from_pci_ids(t, "8086", "747e"), None);
    }
    #[test]
    fn windows_counters() {
        let i = |s: &str, v: f64| (s.to_string(), v);
        let m = busiest(&[
            i("pid_10_luid_0x00000000_0x0000BC36_phys_0_eng_0_engtype_3D", 20.0), i("pid_11_luid_0x00000000_0x0000BC36_phys_0_eng_0_engtype_3D", 15.0),
            i("pid_12_luid_0x00000000_0x0000BC36_phys_0_eng_7_engtype_Cuda", 97.0), i("pid_12_luid_0x00000000_0x0000AAAA_phys_0_eng_0_engtype_3D", 3.0), i("_Total", 500.0)]);
        assert_eq!(m[&(0, 0xBC36)], 97.0);
        assert_eq!(m[&(0, 0xAAAA)], 3.0);
        assert_eq!(m.len(), 2);
        assert_eq!(counter_place("luid_0x00000000_0x0000BC36_phys_0").unwrap().0, (0, 0xBC36));
    }
    #[test]
    fn mac_report() {
        let t = "+-o AGXAcceleratorG13G  <class AGX>\n    {\n      \"model\" = \"Apple M1\"\n      \"PerformanceStatistics\" = {\"In use system memory\"=5,\"Device Utilization %\"=42,\"x\"=1}\n    }\n";
        assert_eq!(from_ioreg(t), vec![("Apple M1".to_string(), Some(42.0))]);
    }
}
