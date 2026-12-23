package io.gmcat.monitor;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.TrafficStats;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.os.StatFs;
import android.os.SystemClock;
import java.io.BufferedReader;
import java.io.FileReader;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** What Android lets an app read without any permission. Android 8+ hides the processor. */
public final class Stats {
    private static Stats one;
    public static synchronized Stats get() { if (one == null) one = new Stats(); return one; }

    public double mem, swap, storage, battery = -1, temp = -1;
    public long memUsed, memTotal, swapUsed, swapTotal, storeUsed, storeTotal;
    public boolean charging, full, swapKnown;
    public int thermal = -1;       // PowerManager THERMAL_STATUS_* (Android 10+), -1 unknown
    public double watts = -1;      // power into or out of the battery, -1 when the phone doesn't say
    public int health = -1, cycles = -1;
    public double down = -1, up = -1; // bytes a second, -1 until there are two readings
    public long updatedAt;
    public final History live = new History(), minute = new History(); // every 2 s / about once a minute
    public final MoodKeeper mood = new MoodKeeper();
    private long netAt, rx0, tx0, minuteAt; private boolean minuteLoaded;

    public synchronized void update(Context c) {
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(mi);
        memTotal = mi.totalMem; memUsed = mi.totalMem - mi.availMem;
        mem = memTotal > 0 ? 100.0 * memUsed / memTotal : 0;

        swapKnown = false;
        try (BufferedReader r = new BufferedReader(new FileReader("/proc/meminfo"))) {
            long st = -1, sf = -1; String l;
            while ((l = r.readLine()) != null) {
                if (l.startsWith("SwapTotal:")) st = kb(l); else if (l.startsWith("SwapFree:")) sf = kb(l);
            }
            if (st >= 0 && sf >= 0) { swapTotal = st; swapUsed = st - sf; swapKnown = true; }
        } catch (Exception ignored) { }
        swap = swapKnown && swapTotal > 0 ? 100.0 * swapUsed / swapTotal : 0;

        try {
            StatFs fs = new StatFs(Environment.getDataDirectory().getPath());
            storeTotal = fs.getTotalBytes(); storeUsed = storeTotal - fs.getAvailableBytes();
            storage = storeTotal > 0 ? 100.0 * storeUsed / storeTotal : 0;
        } catch (Exception ignored) { }

        Intent b = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (b != null) {
            int lvl = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), sc = b.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            battery = lvl >= 0 && sc > 0 ? 100.0 * lvl / sc : -1;
            int t = b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Integer.MIN_VALUE);
            temp = t == Integer.MIN_VALUE ? -1 : t / 10.0;
            int st = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            full = st == BatteryManager.BATTERY_STATUS_FULL;
            charging = st == BatteryManager.BATTERY_STATUS_CHARGING || full;
            health = b.getIntExtra(BatteryManager.EXTRA_HEALTH, -1);
            if (Build.VERSION.SDK_INT >= 34) cycles = b.getIntExtra(BatteryManager.EXTRA_CYCLE_COUNT, -1);
            readPower(c, b.getIntExtra(BatteryManager.EXTRA_VOLTAGE, -1));
        }
        if (Build.VERSION.SDK_INT >= 29) {
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            thermal = pm.getCurrentThermalStatus();
        }
        readNetwork();

        long now = System.currentTimeMillis();
        double dt = updatedAt == 0 ? 60 : Math.max(0, Math.min(60, (now - updatedAt) / 1000.0));
        updatedAt = now;
        double second = swapKnown && swapTotal > 0 ? swap : storage;
        live.push(mem, second, heatPct());
        if (!minuteLoaded) { minuteLoaded = true; minute.load(Prefs.of(c).getString("hist", null)); }
        long up = SystemClock.elapsedRealtime();
        if (minuteAt == 0 || up - minuteAt >= 50000) {
            minuteAt = up; minute.push(mem, second, heatPct());
            Prefs.of(c).edit().putString("hist", minute.save()).apply();
        }
        mood.judge(this, dt);
    }

    /** Android asks phones for microamps, but many Samsungs answer in milliamps. A big number proves microamps, and we remember it. */
    private void readPower(Context c, int millivolts) {
        BatteryManager bm = (BatteryManager) c.getSystemService(Context.BATTERY_SERVICE);
        int raw = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW);
        if (raw == Integer.MIN_VALUE || raw == 0 || millivolts <= 0) { watts = -1; return; }
        boolean micro = Prefs.of(c).getBoolean("micro", false);
        if (!micro && Math.abs(raw) > 20000) { micro = true; Prefs.of(c).edit().putBoolean("micro", true).apply(); }
        watts = watts(raw, millivolts, micro, "samsung".equalsIgnoreCase(Build.MANUFACTURER));
    }
    static double watts(int raw, int millivolts, boolean provenMicro, boolean samsung) {
        double amps = Math.abs((double) raw) / (!provenMicro && samsung ? 1e3 : 1e6);
        double volts = millivolts < 100 ? millivolts : millivolts / 1000.0; // a few phones answer in whole volts
        return amps * volts;
    }

    private void readNetwork() {
        long rx = TrafficStats.getTotalRxBytes(), tx = TrafficStats.getTotalTxBytes(), now = SystemClock.elapsedRealtime();
        if (rx < 0 || tx < 0) { down = up = -1; return; }
        if (Build.VERSION.SDK_INT >= 31) for (String i : TWICE) { // a VPN's traffic is counted on its own line and again on Wi-Fi
            rx -= Math.max(0, TrafficStats.getRxBytes(i)); tx -= Math.max(0, TrafficStats.getTxBytes(i));
        }
        long gap = now - netAt;
        if (netAt != 0 && gap < 500) return;
        if (netAt != 0 && gap <= 150000 && rx >= rx0 && tx >= tx0) { down = (rx - rx0) * 1000.0 / gap; up = (tx - tx0) * 1000.0 / gap; }
        else down = up = -1;
        netAt = now; rx0 = rx; tx0 = tx;
    }
    private static final String[] TWICE = {"tun0", "tun1", "tun2", "tun3", "ppp0", "ipsec0", "wg0"};

    /** battery temperature 20..50 °C shown as 0..100 for the graph */
    public double heatPct() { return temp < 0 ? 0 : Math.max(0, Math.min(100, (temp - 20) * 100 / 30.0)); }

    public String tempText(Context c) {
        if (temp < 0) return "–";
        return Prefs.fahrenheit(c) ? Math.round(temp * 9 / 5 + 32) + "°F" : Math.round(temp) + "°C";
    }

    public String thermalWord() {
        switch (thermal) {
            case 0: return "cool"; case 1: return "warm"; case 2: return "hot"; case 3: return "very hot";
            case 4: case 5: case 6: return "too hot"; default: return null;
        }
    }

    /** Everything a widget can show, in this order. */
    static final String[] KEYS = {"mem", "battery", "heat", "swap", "storage", "power", "net", "uptime", "health"};

    /** One reading as {name, value}. */
    public synchronized String[] reading(Context c, String k) {
        switch (k) {
            case "mem": return new String[]{"Memory", Math.round(mem) + "%"};
            case "battery": return new String[]{"Battery", battery < 0 ? "–" : Math.round(battery) + "%"};
            case "heat": return new String[]{"Heat", tempText(c)};
            case "swap": return new String[]{"Swap", swapKnown && swapTotal > 0 ? Math.round(swap) + "%" : "none"};
            case "storage": return new String[]{"Storage", Math.round(storage) + "%"};
            case "power": return new String[]{charging ? "Charging" : "Using", full ? "Full" : watts < 0 ? "not shared" : String.format(Locale.US, "%.1f W", watts)};
            case "net": return new String[]{"Network", down < 0 ? "–" : "↓" + speed(down) + " ↑" + speed(up)};
            case "uptime": return new String[]{"On for", lasted(SystemClock.elapsedRealtime())};
            default: return new String[]{"Battery is", healthWord() + (cycles > 0 ? " · " + cycles + " charges" : "")};
        }
    }

    /** The extra readings that are switched on for the wallpaper. */
    public synchronized List<String[]> extras(Context c) {
        List<String[]> l = new ArrayList<>();
        for (String k : new String[]{"power", "net", "uptime", "health"}) if (Prefs.extra(c, k)) l.add(reading(c, k));
        return l;
    }
    String healthWord() {
        switch (health) {
            case BatteryManager.BATTERY_HEALTH_GOOD: return "good";
            case BatteryManager.BATTERY_HEALTH_OVERHEAT: return "overheating";
            case BatteryManager.BATTERY_HEALTH_COLD: return "too cold";
            case BatteryManager.BATTERY_HEALTH_DEAD: return "worn out";
            case BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE: return "over voltage";
            case BatteryManager.BATTERY_HEALTH_UNSPECIFIED_FAILURE: return "failing";
            default: return "not shared";
        }
    }
    static String speed(double b) {
        if (b < 1000) return "0K";
        if (b < 999500) return Math.round(b / 1000) + "K";
        return String.format(Locale.US, b < 9950000 ? "%.1fM" : "%.0fM", b / 1e6);
    }
    static String lasted(long ms) {
        long m = ms / 60000, h = m / 60, d = h / 24;
        return d > 0 ? d + "d " + h % 24 + "h" : h > 0 ? h + "h " + m % 60 + "m" : m + "m";
    }

    private static long kb(String l) { return Long.parseLong(l.replaceAll("[^0-9]", "")) * 1024L; }
    public static String gb(long b) { return String.format(Locale.US, "%.1f", b / 1073741824.0); }
}
