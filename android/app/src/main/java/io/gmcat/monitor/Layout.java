package io.gmcat.monitor;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** Where everything sits on the wallpaper: the whole panel in one spot, or every piece in its own. */
public final class Layout {
    static final String ALL = "all";
    static final String[] PIECES = {"cat", "mem", "swap", "heat", "more"};

    /** Width in dp, and how far across and down the free space it sits (0..1). */
    static final class Spot {
        final float dp, x, y;
        Spot(float dp, float x, float y) { this.dp = dp; this.x = x; this.y = y; }
    }

    boolean split;
    final Map<String, Spot> spots = new LinkedHashMap<>(); // missing = our own usual spot
    boolean onLeft; float scale = 1;                       // the two settings up to 0.2.8, only for the usual spot

    static Layout load(Context c) {
        SharedPreferences p = Prefs.of(c);
        Layout l = unpack(p.getString("layout", ""));
        l.onLeft = Prefs.left(c); l.scale = Prefs.scale(c);
        if (!p.contains("layout") && p.contains("panelDp")) l.spots.put(ALL, new Spot(p.getFloat("panelDp", 200), p.getFloat("panelX", 1), p.getFloat("panelY", 0)));
        return l;
    }
    void save(Context c) {
        Prefs.of(c).edit().putString("layout", pack()).putBoolean("left", onLeft).putFloat("scale", scale)
                .remove("panelDp").remove("panelX").remove("panelY").apply();
    }
    void reset() { split = false; spots.clear(); onLeft = false; scale = 1; }

    String pack() {
        StringBuilder b = new StringBuilder(split ? "split" : "one");
        for (Map.Entry<String, Spot> e : spots.entrySet()) b.append(String.format(Locale.US, ";%s,%.2f,%.4f,%.4f", e.getKey(), e.getValue().dp, e.getValue().x, e.getValue().y));
        return b.toString();
    }
    static Layout unpack(String t) {
        Layout l = new Layout();
        String[] all = t == null ? new String[0] : t.split(";");
        l.split = all.length > 0 && "split".equals(all[0]);
        for (int i = 1; i < all.length; i++) {
            String[] v = all[i].split(",");
            if (v.length == 4) try { l.spots.put(v[0], new Spot(Float.parseFloat(v[1]), Float.parseFloat(v[2]), Float.parseFloat(v[3]))); } catch (NumberFormatException ignored) { }
        }
        return l;
    }
}
