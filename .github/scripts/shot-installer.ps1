# GmCat Windows installer kit: opens a real installer on a Windows machine (GitHub runner), presses Enter through
# its pages and saves a screenshot of each page, so the installer look can be checked before a release.
# Usage: pwsh shot-installer.ps1 -Exe path\to\setup.exe -Out shots -Pages 7
param([Parameter(Mandatory)] [string]$Exe, [string]$Out = "installer-shots", [int]$Pages = 7)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
[W]::SetProcessDPIAware() | Out-Null
New-Item -ItemType Directory -Force -Path $Out | Out-Null
function Shot([string]$name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $h = [W]::GetForegroundWindow(); $r = New-Object W+RECT
  if ($h -ne [IntPtr]::Zero -and [W]::GetWindowRect($h, [ref]$r) -and ($r.Right - $r.Left) -gt 200) {
    $x = [Math]::Max(0, $r.Left); $y = [Math]::Max(0, $r.Top)
    $w = [Math]::Min($b.Width, $r.Right) - $x; $hh = [Math]::Min($b.Height, $r.Bottom) - $y
  } else { $x = 0; $y = 0; $w = $b.Width; $hh = $b.Height }
  $bmp = New-Object System.Drawing.Bitmap $w, $hh
  $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($x, $y, 0, 0, $bmp.Size)
  $bmp.Save((Join-Path $Out "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
  Write-Host "saved $name.png (${w}x${hh})"
}
# the file icon as Explorer shows it
$ico = [System.Drawing.Icon]::ExtractAssociatedIcon((Resolve-Path $Exe))
$ico.ToBitmap().Save((Join-Path $Out "00-file-icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$t0 = Get-Date
$p = Start-Process -FilePath $Exe -PassThru
$shell = New-Object -ComObject WScript.Shell
# Inno Setup runs its window in a second process (is-XXXX.tmp), so look for any window started after launch
function Find-Win {
  Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.StartTime -ge $t0.AddSeconds(-1) -and
    ($_.Id -eq $p.Id -or $_.ProcessName -like "*.tmp" -or $_.ProcessName -like "is-*" -or $_.MainWindowTitle -match "Setup|Install") } |
    Sort-Object StartTime | Select-Object -Last 1
}
$win = $null
for ($i = 0; $i -lt 60 -and -not $win; $i++) { Start-Sleep -Milliseconds 500; $win = Find-Win }
Start-Sleep -Seconds 2
for ($n = 1; $n -le $Pages; $n++) {
  $win = Find-Win; if (-not $win) { Write-Host "installer closed after page $($n-1)"; break }
  [W]::SetForegroundWindow($win.MainWindowHandle) | Out-Null; $shell.AppActivate($win.Id) | Out-Null
  Start-Sleep -Milliseconds 800
  Shot ("{0:D2}-page" -f $n)
  $shell.SendKeys("{ENTER}")
  Start-Sleep -Seconds 4
}
$w = Find-Win; if ($w) { $w | Stop-Process -Force -ErrorAction SilentlyContinue }
Get-Process | Where-Object { $_.Id -eq $p.Id } | Stop-Process -Force -ErrorAction SilentlyContinue
