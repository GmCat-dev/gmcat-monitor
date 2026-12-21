#!/usr/bin/env python3
"""Writes dist/latest.json, the small file GmCat Monitor reads when someone presses "Check for updates".
It lists the new version, its notes and, per system, the signed file to install. A system whose signed file is
missing (for example the Mac build didn't run) is simply left out, so those computers see no update yet.
Usage: latest_json.py DIST_DIR TAG REPO NOTES_FILE"""
import datetime
import json
import sys
from pathlib import Path

dist, tag, repo, notes_file = Path(sys.argv[1]), sys.argv[2], sys.argv[3], Path(sys.argv[4])
ver = tag.lstrip("v")
base = f"https://github.com/{repo}/releases/download/{tag}/"
files = {
    "windows-x86_64": f"GmCat-Monitor-{ver}-windows-setup.exe",
    "darwin-aarch64": f"GmCat-Monitor-{ver}-mac.app.tar.gz",
    "darwin-x86_64": f"GmCat-Monitor-{ver}-mac.app.tar.gz",
    "linux-x86_64": f"GmCat-Monitor-{ver}-linux.AppImage",
}
platforms = {}
for key, name in files.items():
    sig = dist / (name + ".sig")
    if (dist / name).exists() and sig.exists():
        platforms[key] = {"signature": sig.read_text().strip(), "url": base + name}
notes = notes_file.read_text().strip() if notes_file.exists() else ""
if not platforms:
    print("No signed update files: no latest.json (the in-app updater will keep saying up to date)")
    sys.exit(0)
(dist / "latest.json").write_text(json.dumps({
    "version": ver, "notes": notes,
    "pub_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "platforms": platforms}, indent=2) + "\n")
print("latest.json for:", ", ".join(platforms))
