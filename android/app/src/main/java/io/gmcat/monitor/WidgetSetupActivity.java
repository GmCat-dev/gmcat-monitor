package io.gmcat.monitor;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

/** Pick what one widget shows. Opened from the app, or from the widget's own settings on the home screen. */
public class WidgetSetupActivity extends Activity {
    private static final String[] NAMES = {"Memory", "Battery level", "Heat", "Swap", "Storage", "Charging speed", "Network speed", "Time since restart", "Battery health"};
    private final CheckBox[] boxes = new CheckBox[Stats.KEYS.length];

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        Intent result = new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        setResult(RESULT_CANCELED, result);
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        float dp = getResources().getDisplayMetrics().density; int pad = (int) (18 * dp);
        getWindow().setStatusBarColor(0xFF17121E); getWindow().setNavigationBarColor(0xFF17121E);
        ScrollView sv = new ScrollView(this); sv.setBackgroundColor(0xFF17121E); sv.setFitsSystemWindows(true); sv.setFillViewport(true);
        LinearLayout col = new LinearLayout(this); col.setOrientation(LinearLayout.VERTICAL); col.setPadding(pad, pad, pad, pad); sv.addView(col);
        col.addView(text("What should this widget show?", 22, 0xFFF1ECF7));
        col.addView(text("One row tall shows the first 3 you tick (4 when it is wide). Make the widget taller to see them all. To resize, press and hold it on your home screen.", 15, 0xFFA99FB8));
        List<String> now = CatWidget.chosen(this, id);
        for (int i = 0; i < boxes.length; i++) {
            CheckBox c = boxes[i] = new CheckBox(this);
            c.setText(NAMES[i]); c.setTextSize(17); c.setTextColor(0xFFF1ECF7); c.setChecked(now.contains(Stats.KEYS[i]));
            c.setButtonTintList(android.content.res.ColorStateList.valueOf(0xFFF08A4B)); c.setPadding((int) (10 * dp), 0, 0, 0);
            col.addView(c, new LinearLayout.LayoutParams(-1, (int) (50 * dp)));
        }
        Button save = new Button(this); save.setText("Save"); save.setAllCaps(false); save.setTextSize(16); save.setTextColor(0xFF2A1408);
        GradientDrawable d = new GradientDrawable(); d.setColor(0xFFF08A4B); d.setCornerRadius(10 * dp); save.setBackground(d);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, (int) (52 * dp)); lp.topMargin = pad; col.addView(save, lp);
        save.setOnClickListener(v -> {
            List<String> l = new ArrayList<>();
            for (int i = 0; i < boxes.length; i++) if (boxes[i].isChecked()) l.add(Stats.KEYS[i]);
            if (l.isEmpty()) { new android.app.AlertDialog.Builder(this).setMessage("Tick at least one reading.").setPositiveButton("OK", null).show(); return; }
            Prefs.of(this).edit().putString("w" + id, String.join(",", l)).apply();
            CatWidget.push(this, AppWidgetManager.getInstance(this), new int[]{id});
            setResult(RESULT_OK, result); finish();
        });
        setContentView(sv);
    }
    private TextView text(String t, float sp, int color) {
        TextView v = new TextView(this); v.setText(t); v.setTextSize(sp); v.setTextColor(color); v.setPadding(0, 0, 0, (int) (12 * getResources().getDisplayMetrics().density)); return v;
    }
}
