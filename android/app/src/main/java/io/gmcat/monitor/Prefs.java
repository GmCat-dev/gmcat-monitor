package io.gmcat.monitor;

import android.content.Context;
import android.content.SharedPreferences;

public final class Prefs {
    public static SharedPreferences of(Context c) { return c.getSharedPreferences("gmcat-monitor", Context.MODE_PRIVATE); }
    public static boolean themed(Context c) { return of(c).getBoolean("themed", true); }
    /** The cat's own sentence. Without the cat the plain status word always shows. */
    public static boolean words(Context c) { return !themed(c) || of(c).getBoolean("words", true); }
    /** Closed with the Close button: nothing is read or updated until the app is opened again. */
    public static boolean closed(Context c) { return of(c).getBoolean("closed", false); }
    /** who sits on the monitor: "gmcat", "sage" or "biscuit" */
    public static String friend(Context c) { String f = of(c).getString("friend", "gmcat"); return f.equals("sage") || f.equals("biscuit") ? f : "gmcat"; }
    public static boolean left(Context c) { return of(c).getBoolean("left", false); }
    public static float scale(Context c) { return of(c).getFloat("scale", 1f); }
    /** Up to 0.2.8 the picture was only a link to the original. Picture.migrate() turns it into our own copy. */
    public static String oldPhotoLink(Context c) { return of(c).getString("photo", null); }
    public static boolean notify(Context c) { return of(c).getBoolean("notify", false); }
    public static boolean clearPanel(Context c) { return of(c).getBoolean("clearPanel", false); }
    public static boolean clearWidget(Context c) { return of(c).getBoolean("clearWidget", false); }
    public static boolean fahrenheit(Context c) { return of(c).getBoolean("fahrenheit", false); }
    /** extra readings: "power", "net", "uptime", "health" */
    public static boolean extra(Context c, String k) { return of(c).getBoolean("x_" + k, true); }
}
