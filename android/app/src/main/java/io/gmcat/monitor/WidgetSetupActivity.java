package io.gmcat.monitor;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

/** Pick what one widget shows, or (from the app, with "wallpaper") what the live wallpaper shows. Every switch counts right away. */
public class WidgetSetupActivity extends Activity {
    private static final String[] NAMES = {"Memory", "Battery level", "Heat", "Swap", "Storage", "Charging speed", "Network speed", "Time since restart", "Battery health"};
    private final Switch[] all = new Switch[Stats.KEYS.length];

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        boolean wall = getIntent().getBooleanExtra("wallpaper", false);
        int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(wall ? RESULT_OK : RESULT_CANCELED);
        if (!wall && id == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        if (!wall) setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); // a new widget already has a good list, so leaving is fine too

        Ui u = new Ui(this); ScrollView sv = u.page();
        TextView head = u.text(wall ? "Wallpaper readings" : "Widget readings", 28, u.ink, true); head.setPadding(u.px(14), u.px(8), u.px(14), 0); u.col.addView(head);
        LinearLayout g = u.group(null);
        List<String> now = wall ? null : CatWidget.chosen(this, id);
        for (int i = 0; i < all.length; i++) {
            String k = Stats.KEYS[i];
            if (wall && !k.matches("power|net|uptime|health")) continue;
            all[i] = u.toggle(g, NAMES[i], null, wall ? Prefs.extra(this, k) : now.contains(k), (c, on) -> {
                if (wall) { Prefs.of(this).edit().putBoolean("x_" + k, on).apply(); CatWidget.refreshAll(this); } else keep(id);
            });
        }
        if (!wall) last();
        u.note(wall ? "Memory, swap and heat always show, each with a graph." : "One row tall shows the first 3 that are on, or 4 when it's wide. Make the widget taller to see them all: press and hold it on your home screen.");
        TextView done = u.big("Done", true, v -> finish());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2); lp.topMargin = u.px(24); u.col.addView(done, lp);
        setContentView(sv);
    }
    private void keep(int id) {
        List<String> l = new ArrayList<>();
        for (int i = 0; i < all.length; i++) if (all[i].isChecked()) l.add(Stats.KEYS[i]);
        Prefs.of(this).edit().putString("w" + id, String.join(",", l)).apply();
        CatWidget.push(this, AppWidgetManager.getInstance(this), new int[]{id}); last();
    }
    /** A widget needs one reading, so the last one that is on can't be switched off. */
    private void last() { int n = 0; for (Switch s : all) if (s.isChecked()) n++; for (Switch s : all) Ui.dim(s, n > 1 || !s.isChecked()); }
}
