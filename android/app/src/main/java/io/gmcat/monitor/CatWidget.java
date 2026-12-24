package io.gmcat.monitor;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.WallpaperColors;
import android.app.WallpaperManager;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Home-screen widget in three shapes, picked by its size: one row (cat + numbers), a list, or the whole panel with graphs.
 * Text shrinks to fit its line, so nothing is cut off, also with the phone's largest text size.
 */
public class CatWidget extends AppWidgetProvider {
    static final String TICK = "io.gmcat.monitor.TICK";

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { if (Prefs.closed(c)) push(c, m, ids); else { schedule(c); fresh(c); } }
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { push(c, m, new int[]{id}); }
    @Override public void onDisabled(Context c) { if (ids(c).length == 0) stop(c); }
    @Override public void onDeleted(Context c, int[] ids) {
        android.content.SharedPreferences.Editor e = Prefs.of(c).edit();
        for (int id : ids) e.remove("w" + id);
        e.apply();
    }
    @Override public void onReceive(Context c, Intent i) { if (TICK.equals(i.getAction())) { if (Prefs.closed(c)) stop(c); else fresh(c); } else super.onReceive(c, i); }

    private static PendingIntent tick(Context c) {
        return PendingIntent.getBroadcast(c, 1, new Intent(c, CatWidget.class).setAction(TICK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
    /** About once a minute, only while the phone is awake anyway: this kind of alarm never wakes it. */
    private static void schedule(Context c) {
        c.getSystemService(AlarmManager.class).setInexactRepeating(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + 60000, 60000, tick(c));
    }

    private static void stop(Context c) { c.getSystemService(AlarmManager.class).cancel(tick(c)); }
    /** The Close button: no more updates, and the widgets say so instead of showing old numbers. */
    static void close(Context c) { stop(c); refreshAll(c); }
    static void reopen(Context c) { if (ids(c).length > 0) schedule(c); refreshAll(c); }

    /** New readings, then draw. Network speed needs two readings, so take a second one when Android had closed the app. */
    private void fresh(Context c) {
        Context app = c.getApplicationContext();
        PendingResult hold = goAsync();
        new Thread(() -> {
            try {
                Stats s = Stats.get(); s.update(app);
                if (s.down < 0 && Prefs.extra(app, "net")) { Thread.sleep(1200); s.update(app); }
                refreshAll(app);
            } catch (InterruptedException ignored) {
            } finally { if (hold != null) hold.finish(); }
        }).start();
    }

    /** Every widget on the home screen, basic and big. */
    static int[] ids(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] a = m.getAppWidgetIds(new ComponentName(c, CatWidget.class)), b = m.getAppWidgetIds(new ComponentName(c, MoreWidget.class));
        int[] all = java.util.Arrays.copyOf(a, a.length + b.length);
        System.arraycopy(b, 0, all, a.length, b.length);
        return all;
    }
    public static void refreshAll(Context c) { push(c, AppWidgetManager.getInstance(c), ids(c)); }

    /** What this widget shows: the person's own choice, or everything that fits. */
    static List<String> chosen(Context c, int id) {
        String own = Prefs.of(c).getString("w" + id, null);
        List<String> l = new ArrayList<>();
        for (String k : Stats.KEYS)
            if (own != null ? ("," + own + ",").contains("," + k + ",") : !k.equals("storage") && (!k.matches("power|net|uptime|health") || Prefs.extra(c, k))) l.add(k);
        if (l.isEmpty()) l.add("mem");
        return l;
    }

    static void push(Context c, AppWidgetManager m, int[] ids) {
        if (ids.length == 0) return;
        if (Prefs.closed(c)) { for (int id : ids) m.updateAppWidget(id, resting(c, m.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH))); return; }
        if (Stats.get().updatedAt == 0) Stats.get().update(c);
        boolean dark = Prefs.clearWidget(c) && lightWallpaper(c);
        for (int id : ids) {
            Bundle o = m.getAppWidgetOptions(id);
            RemoteViews v = null;
            List<String> show = chosen(c, id);
            if (Build.VERSION.SDK_INT >= 31) {
                ArrayList<SizeF> sizes = o.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
                if (sizes != null && !sizes.isEmpty()) {
                    Map<SizeF, RemoteViews> all = new HashMap<>();
                    for (SizeF s : sizes) if (all.size() < 4) all.put(s, build(c, s.getWidth(), s.getHeight(), dark, show));
                    v = new RemoteViews(all);
                }
            }
            if (v == null) {
                float w0 = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), w1 = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH);
                float h0 = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT), h1 = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
                if (w0 <= 0 || h1 <= 0) v = build(c, 200, 70, dark, show);
                else v = new RemoteViews(build(c, Math.max(w0, w1), h0 > 0 ? h0 : h1, dark, show), build(c, w0, h1, dark, show)); // sideways, upright
            }
            m.updateAppWidget(id, v);
        }
    }

    /** Asks Android only for the wallpaper's main colors, which needs no permission. */
    private static boolean lightWallpaper(Context c) {
        if (Build.VERSION.SDK_INT < 27) return false;
        try {
            WallpaperColors w = WallpaperManager.getInstance(c).getWallpaperColors(WallpaperManager.FLAG_SYSTEM);
            if (w == null) return false;
            if (Build.VERSION.SDK_INT >= 31) return (w.getColorHints() & WallpaperColors.HINT_SUPPORTS_DARK_TEXT) != 0;
            return Color.luminance(w.getPrimaryColor().toArgb()) > 0.5;
        } catch (Exception e) { return false; }
    }

    private static final int[] ROWS = {R.id.w_r1, R.id.w_r2, R.id.w_r3, R.id.w_r4, R.id.w_r5, R.id.w_r6, R.id.w_r7, R.id.w_r8, R.id.w_r9};
    private static final int[] NAMES = {R.id.w_n1, R.id.w_n2, R.id.w_n3, R.id.w_n4, R.id.w_n5, R.id.w_n6, R.id.w_n7, R.id.w_n8, R.id.w_n9};
    private static final int[] VALUES = {R.id.w_v1, R.id.w_v2, R.id.w_v3, R.id.w_v4, R.id.w_v5, R.id.w_v6, R.id.w_v7, R.id.w_v8, R.id.w_v9};

    /** What a widget shows after Close. */
    static RemoteViews resting(Context c, float w) {
        RemoteViews v = new RemoteViews(c.getPackageName(), Prefs.clearWidget(c) && lightWallpaper(c) ? R.layout.widget_list_dark : R.layout.widget_list);
        String line = "Stopped. Tap to start.";
        v.setTextViewText(R.id.w_line, line); v.setContentDescription(R.id.w_root, "GmCat Monitor. " + line);
        for (int r : ROWS) v.setViewVisibility(r, View.GONE);
        v.setViewVisibility(R.id.w_cat, Prefs.themed(c) && (w <= 0 || w >= 180) ? View.VISIBLE : View.GONE);
        v.setImageViewResource(R.id.w_cat, MoodKeeper.art(c, "sleepy"));
        v.setInt(R.id.w_root, "setBackgroundResource", Prefs.clearWidget(c) ? 0 : R.drawable.widget_bg);
        v.setOnClickPendingIntent(R.id.w_root, open(c));
        return v;
    }
    private static PendingIntent open(Context c) { return PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }

    static RemoteViews build(Context c, float w, float h, boolean dark, List<String> show) {
        Stats s = Stats.get();
        String mood = s.mood.mood;
        boolean themed = Prefs.themed(c), clear = Prefs.clearWidget(c), words = Prefs.words(c);
        List<String[]> all = new ArrayList<>();
        for (String k : show) all.add(s.reading(c, k));
        String line = themed ? MoodKeeper.line(c, mood) : "Phone · " + MoodKeeper.word(mood);

        // the panel only when its small print is still readable; otherwise the list
        Renderer size = new Renderer(c); size.only = show;
        boolean graphs = show.contains("mem") || show.contains("swap") || show.contains("heat");
        boolean panel = graphs && Math.min(Math.min(w, 340), (h - 4) * 270 / size.height(270, 1, themed)) >= 165;
        RemoteViews v;
        if (panel) {
            v = new RemoteViews(c.getPackageName(), R.layout.widget_panel);
            v.setImageViewBitmap(R.id.w_panel, panel(c, w, h, themed, clear, dark, show));
        } else if (h >= 110) {
            v = new RemoteViews(c.getPackageName(), dark ? R.layout.widget_list_dark : R.layout.widget_list);
            float big = Math.max(1, Math.min(1.5f, c.getResources().getConfiguration().fontScale));
            int fit = Math.max(2, Math.min(ROWS.length, (int) ((h - 20) / (19 * big)) - (words ? 1 : 0)));
            v.setTextViewText(R.id.w_line, line); v.setViewVisibility(R.id.w_line, words ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.w_cat, themed && w >= 230 ? View.VISIBLE : View.GONE);
            for (int i = 0; i < ROWS.length; i++) {
                boolean on = i < fit && i < all.size();
                v.setViewVisibility(ROWS[i], on ? View.VISIBLE : View.GONE);
                if (on) { v.setTextViewText(NAMES[i], all.get(i)[0]); v.setTextViewText(VALUES[i], all.get(i)[1]); }
            }
        } else {
            v = new RemoteViews(c.getPackageName(), dark ? R.layout.widget_row_dark : R.layout.widget_row);
            v.setTextViewText(R.id.w_line, line);
            v.setViewVisibility(R.id.w_line, words && w >= 180 && h >= 56 ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.w_cat, themed && w >= 180 ? View.VISIBLE : View.GONE);
            int columns = w >= 330 ? 4 : w >= 230 ? 3 : 2;
            for (int i = 0; i < 4; i++) {
                boolean on = i < columns && i < show.size();
                v.setViewVisibility(ROWS[i], on ? View.VISIBLE : View.GONE);
                if (!on) continue;
                String value = all.get(i)[1];
                v.setTextViewText(NAMES[i], all.get(i)[0]); v.setTextViewText(VALUES[i], show.get(i).equals("health") ? value.replaceAll(" · .*", "") : value); // short words for the narrow columns
            }
        }
        if (themed && !panel) v.setImageViewResource(R.id.w_cat, MoodKeeper.art(c, mood));
        v.setInt(R.id.w_root, "setBackgroundResource", clear || panel ? 0 : R.drawable.widget_bg);
        StringBuilder say = new StringBuilder(line);
        for (String[] a : all) say.append(", ").append(a[0]).append(' ').append(a[1]);
        v.setContentDescription(R.id.w_root, say);
        v.setOnClickPendingIntent(R.id.w_root, open(c));
        return v;
    }

    /** The same panel the live wallpaper draws, as a picture. Its graphs hold about the last 90 minutes. */
    private static Bitmap panel(Context c, float w, float h, boolean themed, boolean clear, boolean dark, List<String> show) {
        float dp = Math.min(2.5f, c.getResources().getDisplayMetrics().density); // keeps the picture small enough for Android's widget limit
        Renderer r = new Renderer(c); r.clear = clear; r.dark = dark; r.only = show;
        float pw = Math.min(w, 340) * dp - 4 * dp, ph = r.height(pw, dp, themed), max = h * dp - 4 * dp;
        if (ph > max) { pw = pw * max / ph; ph = r.height(pw, dp, themed); }
        android.util.DisplayMetrics d = c.getResources().getDisplayMetrics();
        double small = Math.sqrt(0.35 * d.widthPixels * d.heightPixels / ((pw + 4 * dp) * (ph + 4 * dp))); // Android refuses widgets with too many pixels
        if (small < 1) { dp *= small; pw *= small; ph = r.height(pw, dp, themed); }
        Bitmap b = Bitmap.createBitmap(Math.round(pw + 4 * dp), Math.round(ph + 4 * dp), Bitmap.Config.ARGB_8888);
        Stats s = Stats.get();
        r.draw(new Canvas(b), 2 * dp, 2 * dp, pw, dp, themed, s, s.mood.mood, s.minute);
        return b;
    }
}
