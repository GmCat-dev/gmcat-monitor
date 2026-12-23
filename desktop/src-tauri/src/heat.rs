//! Processor temperature. Linux: the kernel's own sensor files. Mac: the system sensors.
//! Windows gives apps no safe way to read it (it needs a system driver), so there it is simply not shown.

/// Which reading of a sensor chip is the processor as a whole (lower = better).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn rank(chip: &str, label: &str) -> Option<u8> {
    match chip {
        "k10temp" | "zenpower" => Some(match label { "Tdie" => 0, "Tctl" | "" => 1, _ => 3 }),
        "coretemp" => Some(if label.starts_with("Package") { 0 } else { 2 }),
        "cpu_thermal" | "cpu-thermal" | "soc_thermal" => Some(4),
        _ => None,
    }
}
fn sane(c: f64) -> Option<f64> { (c > 0.0 && c < 130.0).then_some(c) }

#[cfg(target_os = "linux")]
#[derive(Default)]
pub struct CpuHeat { file: Option<std::path::PathBuf>, looked: Option<std::time::Instant> }
#[cfg(target_os = "linux")]
impl CpuHeat {
    pub fn read(&mut self) -> Option<f64> {
        let text = |p: &std::path::Path| std::fs::read_to_string(p).ok().map(|t| t.trim().to_string());
        if self.file.is_none() && self.looked.map_or(true, |t| t.elapsed().as_secs() >= 60) {
            self.looked = Some(std::time::Instant::now());
            let mut best: Option<(u8, std::path::PathBuf)> = None;
            for d in std::fs::read_dir("/sys/class/hwmon").ok()?.flatten().map(|e| e.path()) {
                let Some(chip) = text(&d.join("name")) else { continue };
                for i in 1..=16 {
                    let f = d.join(format!("temp{i}_input"));
                    if !f.exists() { continue; }
                    let Some(r) = rank(&chip, &text(&d.join(format!("temp{i}_label"))).unwrap_or_default()) else { continue };
                    if best.as_ref().map_or(true, |(b, _)| r < *b) { best = Some((r, f)); }
                }
            }
            self.file = best.map(|b| b.1);
        }
        let v = text(self.file.as_ref()?).and_then(|t| t.parse::<f64>().ok());
        if v.is_none() { self.file = None; } // sensor went away (sleep, driver reload): look again later
        sane(v? / 1000.0)
    }
}

#[cfg(target_os = "macos")]
#[derive(Default)]
pub struct CpuHeat { parts: Option<sysinfo::Components> }
#[cfg(target_os = "macos")]
impl CpuHeat {
    pub fn read(&mut self) -> Option<f64> {
        let parts = self.parts.get_or_insert_with(sysinfo::Components::new_with_refreshed_list);
        parts.refresh(false);
        parts.iter().filter(|c| { let l = c.label(); l.contains("CPU") || l.contains("tdie") || l.starts_with("pACC") || l.starts_with("eACC") })
            .filter_map(|c| sane(c.temperature()? as f64)).fold(None, |m: Option<f64>, v| Some(m.map_or(v, |x| x.max(v))))
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
#[derive(Default)]
pub struct CpuHeat;
#[cfg(not(any(target_os = "linux", target_os = "macos")))]
impl CpuHeat { pub fn read(&mut self) -> Option<f64> { let _ = (rank, sane); None } }

/// "62°C" or "144°F"
pub fn text(c: f64, fahrenheit: bool) -> String {
    if fahrenheit { format!("{:.0}°F", c * 1.8 + 32.0) } else { format!("{c:.0}°C") }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn whole_processor_wins() {
        assert!(rank("coretemp", "Package id 0") < rank("coretemp", "Core 3"));
        assert!(rank("k10temp", "Tdie") < rank("k10temp", "Tccd1"));
        assert_eq!(rank("nvme", "Composite"), None);
        assert_eq!(rank("amdgpu", "edge"), None);
    }
    #[test]
    fn words() { assert_eq!(text(62.4, false), "62°C"); assert_eq!(text(100.0, true), "212°F"); assert_eq!(sane(0.0), None); }
}
