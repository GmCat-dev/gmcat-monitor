//! Settings, saved as settings.json in the app's config folder.
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub theme: String,          // "gmcat" | "plain"
    pub friend: String,         // who the mood cat is: "gmcat" | "sage" | "biscuit"
    pub show_desktop: bool,
    pub side: String,           // "right" | "left"
    pub scale: f64,             // 0.7 .. 1.6
    pub refresh_seconds: u64,   // 1 .. 10
    pub tray_numbers: bool,     // Mac menu bar text / tooltip detail
    pub pin_to_wallpaper: bool, // Windows only, experimental
    pub welcomed: bool,
    pub locked: bool,           // desktop panel can't be dragged
    pub pos: Option<(i32, i32)>,// where the panel was dragged to (screen pixels); None = use the side
    pub show_drives: bool,      // drive cards under Swap on the desktop panel
    pub drives: Vec<String>,    // which drives (where they are mounted); empty = the main drive
    pub show_gpu: bool,         // graphics card cards under Swap on the desktop panel
    pub gpus_off: Vec<String>,  // cards switched off in Settings (computers with more than one)
    pub fahrenheit: bool,       // temperatures in °F instead of °C
    pub skip_version: Option<String>, // "Skip this version": don't offer this update again
}

impl Default for Settings {
    fn default() -> Self {
        Settings { theme: "gmcat".into(), friend: "gmcat".into(), show_desktop: true, side: "right".into(), scale: 1.0, refresh_seconds: 2,
                   tray_numbers: true, pin_to_wallpaper: false, welcomed: false, locked: false, pos: None,
                   show_drives: false, drives: vec![], show_gpu: false, gpus_off: vec![], fahrenheit: false, skip_version: None }
    }
}

impl Settings {
    pub fn clean(mut self) -> Self {
        if self.theme != "plain" { self.theme = "gmcat".into(); }
        if !["sage", "biscuit"].contains(&self.friend.as_str()) { self.friend = "gmcat".into(); }
        if self.side != "left" { self.side = "right".into(); }
        self.scale = self.scale.clamp(0.7, 1.6);
        self.refresh_seconds = self.refresh_seconds.clamp(1, 10);
        let mut seen = std::collections::HashSet::new();
        self.drives.retain(|d| seen.insert(d.clone()));
        self.drives.truncate(8);
        self.gpus_off.truncate(16);
        self
    }
    pub fn load(path: &PathBuf) -> Self {
        std::fs::read_to_string(path).ok().and_then(|t| serde_json::from_str::<Settings>(&t).ok()).unwrap_or_default().clean()
    }
    pub fn save(&self, path: &PathBuf) {
        if let Some(dir) = path.parent() { let _ = std::fs::create_dir_all(dir); }
        let _ = std::fs::write(path, serde_json::to_string_pretty(self).unwrap_or_default());
    }
}
