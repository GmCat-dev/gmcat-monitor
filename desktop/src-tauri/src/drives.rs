//! Reads used and free space on the computer's drives (inside ones and plugged-in ones).
//! Only drives the person can store files on are listed: system bits like /boot, snap packages
//! and Mac system volumes are left out.
use serde::Serialize;
use std::collections::HashMap;
use std::time::{Duration, Instant};
use sysinfo::{DiskRefreshKind, Disks};

/// Drive sizes change slowly, and asking a sleeping USB drive too often wakes it: read every 10 seconds.
const EVERY: Duration = Duration::from_secs(10);
/// "In use" check: the system's own read/write counters (they never wake a sleeping drive).
const IO_EVERY: Duration = Duration::from_millis(900);
/// Stay "In use" a few seconds after the last read or write, so the word doesn't flicker.
const IO_HOLD: Duration = Duration::from_secs(4);

#[derive(Serialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Drive {
    pub id: String,       // where it is mounted (C:\, /, /media/me/USB); this is what Settings remembers
    pub name: String,     // what the person sees
    pub external: bool,   // plugged in (USB etc.), as far as the system can tell
    pub main: bool,       // the drive the system runs from
    pub present: bool,    // false: picked in Settings but not plugged in right now
    pub total: u64,
    pub free: u64,
    pub used: u64,
    pub pct: f64,
    pub busy: bool,       // the drive read or wrote something in the last few seconds ("In use")
}

pub struct DriveReader {
    disks: Disks,
    last: Option<Instant>,
    all: Vec<Drive>,
    io_last: Option<Instant>,
    io_total: HashMap<String, u64>,       // bytes read + written so far, per mount point
    io_active: HashMap<String, Instant>,  // when each drive last read or wrote
}

fn skip(mount: &str, fs: &str) -> bool {
    let fs = fs.to_ascii_lowercase();
    if ["squashfs", "overlay", "tmpfs", "devtmpfs", "ramfs", "efivarfs", "autofs", "iso9660", "udf"].contains(&fs.as_str()) { return true; }
    if cfg!(target_os = "macos") {
        return mount.starts_with("/System/Volumes/") || mount == "/private/var/vm" || mount.starts_with("/Volumes/Recovery")
            || mount.starts_with("/Library/Developer/");
    }
    if cfg!(windows) { return false; }
    ["/boot", "/snap", "/var/snap", "/var/lib/snapd", "/run/user", "/proc", "/sys", "/dev"]
        .iter().any(|p| mount == *p || mount.starts_with(&format!("{p}/")))
}

fn main_mount() -> &'static str {
    if cfg!(windows) { "C:\\" } else { "/" }
}

fn nice_name(mount: &str, label: &str) -> String {
    let label = label.trim();
    if cfg!(windows) {
        let letter = mount.trim_end_matches('\\');
        return if label.is_empty() { format!("{letter} drive") } else { format!("{label} ({letter})") };
    }
    if mount == "/" { return "Main drive".into(); }
    if mount == "/home" { return "Home".into(); }
    let base = mount.rsplit('/').find(|s| !s.is_empty()).unwrap_or(mount);
    if !base.is_empty() { base.to_string() } else if !label.is_empty() && !label.starts_with("/dev/") { label.to_string() } else { mount.to_string() }
}

fn looks_external(mount: &str, removable: bool) -> bool {
    if removable { return true; }
    if cfg!(target_os = "macos") { return mount.starts_with("/Volumes/"); }
    if cfg!(windows) { return false; }
    mount.starts_with("/media/") || mount.starts_with("/run/media/")
}

pub fn pct(used: u64, free: u64) -> f64 {
    let t = used + free;
    if t == 0 { 0.0 } else { 100.0 * used as f64 / t as f64 }
}

impl DriveReader {
    pub fn new() -> Self { DriveReader { disks: Disks::new(), last: None, all: vec![], io_last: None, io_total: HashMap::new(), io_active: HashMap::new() } }

    /// Every drive that can be picked, main drive first. Reads again at most every 10 seconds.
    pub fn all(&mut self) -> Vec<Drive> {
        if self.last.map_or(true, |t| t.elapsed() >= EVERY) { self.read(); }
        self.all.clone()
    }

    fn read(&mut self) {
        self.disks.refresh_specifics(true, DiskRefreshKind::nothing().with_storage());
        let mut out: Vec<Drive> = Vec::new();
        for d in self.disks.list() {
            let mount = d.mount_point().to_string_lossy().to_string();
            let fs = d.file_system().to_string_lossy().to_string();
            if skip(&mount, &fs) || d.total_space() == 0 { continue; }
            if out.iter().any(|o| o.id == mount) { continue; }
            let total = d.total_space();
            let free = d.available_space().min(total);
            let used = total - free;
            out.push(Drive {
                id: mount.clone(),
                name: nice_name(&mount, &d.name().to_string_lossy()),
                external: looks_external(&mount, d.is_removable()),
                main: mount == main_mount(),
                present: true, total, free, used, pct: pct(used, free), busy: false,
            });
        }
        out.sort_by(|a, b| b.main.cmp(&a.main).then(a.external.cmp(&b.external)).then(a.id.cmp(&b.id)));
        self.all = out;
        self.last = Some(Instant::now());
    }

    /// Reads the read/write counters of every listed drive. The first reading of a drive
    /// only sets the starting point, so nothing shows "In use" just because the app started.
    fn read_io(&mut self) {
        if self.io_last.map_or(false, |t| t.elapsed() < IO_EVERY) { return; }
        self.io_last = Some(Instant::now());
        let now = Instant::now();
        for d in self.disks.list_mut() {
            d.refresh_specifics(DiskRefreshKind::nothing().with_io_usage());
            let u = d.usage();
            let total = u.total_read_bytes + u.total_written_bytes;
            let mount = d.mount_point().to_string_lossy().to_string();
            if let Some(before) = self.io_total.insert(mount.clone(), total) {
                if total != before { self.io_active.insert(mount, now); }
            }
        }
    }

    fn is_busy(&self, id: &str) -> bool {
        self.io_active.get(id).map_or(false, |t| t.elapsed() < IO_HOLD)
    }

    /// The drives picked in Settings, in the order of the list (none picked = the main drive).
    /// A picked drive that is not plugged in still gets a card that says so.
    pub fn picked(&mut self, ids: &[String]) -> Vec<Drive> {
        let all = self.all();
        self.read_io();
        let want: Vec<String> = if ids.is_empty() {
            all.iter().find(|d| d.main).or(all.first()).map(|d| vec![d.id.clone()]).unwrap_or_default()
        } else { ids.to_vec() };
        let mut out: Vec<Drive> = all.iter().filter(|d| want.contains(&d.id)).cloned()
            .map(|mut d| { d.busy = self.is_busy(&d.id); d }).collect();
        for id in &want {
            if !out.iter().any(|d| &d.id == id) {
                out.push(Drive { id: id.clone(), name: nice_name(id, ""), present: false, ..Default::default() });
            }
        }
        out
    }
}
