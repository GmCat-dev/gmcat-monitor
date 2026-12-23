package io.gmcat.monitor;

import android.Manifest;
import android.app.Activity;
import android.app.WallpaperManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.CompoundButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

/** The app screen: live preview, set as wallpaper, add the widget, and the settings. */
public class MainActivity extends Activity {
    static final int PICK_PHOTO = 7, ASK_NOTIFY = 8, LINE_UP = 9;
    private PanelView preview;
    private LinearLayout col;
    private float dp;
    private static final int INK = 0xFFF1ECF7, MUTED = 0xFFA99FB8, ACCENT = 0xFFF08A4B, CARD = 0xFF221A2C;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        dp = getResources().getDisplayMetrics().density;
        getWindow().setStatusBarColor(0xFF17121E);
        getWindow().setNavigationBarColor(0xFF17121E);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(0xFF17121E);
        sv.setFitsSystemWindows(true);
        col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        int pad = px(18);
        col.setPadding(pad, pad, pad, pad);
        sv.addView(col);

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        logo = new ImageView(this);
        head.addView(logo, new LinearLayout.LayoutParams(px(56), px(56)));
        LinearLayout ht = new LinearLayout(this); ht.setOrientation(LinearLayout.VERTICAL); ht.setPadding(px(12), 0, 0, 0);
        ht.addView(text("GmCat Monitor", 22, INK, true));
        ht.addView(text("Your phone's mood, at a glance.", 14, MUTED, false));
        head.addView(ht);
        col.addView(head);

        preview = new PanelView(this);
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(460));
        plp.topMargin = px(16);
                preview.setContentDescription("How your live wallpaper looks. Tap to move or resize the panel.");
        preview.setOnClickListener(v -> lineUp());
        col.addView(preview, plp);
        col.addView(button("Move, resize or separate the pieces", false, v -> lineUp()));

        LinearLayout who = card(col);
        who.addView(text("Who's on your monitor?", 17, INK, true));
        LinearLayout row = new LinearLayout(this); who.addView(row);
        friend(row, "gmcat", "GmCat"); friend(row, "sage", "Sage"); friend(row, "biscuit", "Biscuit");
        showFriend();

        LinearLayout keep = card(col);
        keep.addView(text("Two ways to keep your wallpaper", 17, INK, true));
        keep.addView(text("See-through widget", 15, INK, true));
        keep.addView(text("Your wallpaper isn't touched. The numbers sit right on it and update about once a minute.", 14, MUTED, false));
        keep.addView(button("Add the basic widget (3 numbers)", true, v -> { save("clearWidget", true); clearWidget.setChecked(true); addWidget(CatWidget.class); }));
        keep.addView(button("Add the bigger widget (all readings)", true, v -> { save("clearWidget", true); clearWidget.setChecked(true); addWidget(MoreWidget.class); }));
        widgets = new LinearLayout(this); widgets.setOrientation(LinearLayout.VERTICAL); keep.addView(widgets);
        TextView live = text("Live wallpaper", 15, INK, true); live.setPadding(0, px(18), 0, px(4));
        keep.addView(live);
        keep.addView(text("Choose the same picture you use now and I'll put the numbers on top, where you want them. Updates every 2 seconds. This replaces your phone's wallpaper setting. If the picture came with your phone and isn't in your photos, use the widget.", 14, MUTED, false));
        keep.addView(button("Choose my picture…", true, v -> pickPhoto()));
        keep.addView(button("Use the GmCat night picture", false, v -> { Picture.clear(this); shown(); setWallpaper(); }));

        LinearLayout box = card(col);
        themed = toggle("Show the mood cat", Prefs.themed(this), (c, on) -> save("themed", on));
        box.addView(themed);
        box.addView(toggle("See-through panel on the wallpaper", Prefs.clearPanel(this), (c, on) -> save("clearPanel", on)));
        clearWidget = toggle("See-through widget", Prefs.clearWidget(this), (c, on) -> save("clearWidget", on));
        box.addView(clearWidget);
        notifySwitch = toggle("Show in notifications (uses a little battery)", Prefs.notify(this), (c, on) -> setNotify(on));
        box.addView(notifySwitch);
        if (Prefs.notify(this)) setNotify(true); // keep it running after the app was closed

        LinearLayout more = card(col);
        more.addView(text("More readings on the wallpaper", 17, INK, true));
        more.addView(text("Each widget has its own list. You'll find it under the widget buttons above.", 14, MUTED, false));
        more.addView(toggle("Charging speed (watts)", Prefs.extra(this, "power"), (c, on) -> save("x_power", on)));
        more.addView(toggle("Network speed (bytes a second)", Prefs.extra(this, "net"), (c, on) -> save("x_net", on)));
        more.addView(toggle("Time since restart", Prefs.extra(this, "uptime"), (c, on) -> save("x_uptime", on)));
        more.addView(toggle("Battery health", Prefs.extra(this, "health"), (c, on) -> save("x_health", on)));
        more.addView(toggle("Show heat in °F", Prefs.fahrenheit(this), (c, on) -> save("fahrenheit", on)));

        LinearLayout upd = card(col);
        upd.addView(text("Updates", 17, INK, true));
        upd.addView(text("You have version " + BuildInfo.version(this) + ". I have no internet permission, so the check opens our download page in your browser.", 14, MUTED, false));
        upd.addView(button("Check for updates", false, v -> open("https://apps.gmcat.io/monitor/#android-" + BuildInfo.version(this))));

        LinearLayout info = card(col);
        info.addView(text("Android doesn't let apps read the processor, so on a phone I watch memory, swap, battery and heat instead. I get sweaty when the phone runs hot.", 14, MUTED, false));
        info.addView(text("No internet permission: nothing ever leaves your phone.", 14, MUTED, false));
        TextView src = text("Source code · apps.gmcat.io", 14, ACCENT, true);
        src.setPadding(0, px(8), 0, 0);
        src.setOnClickListener(v -> open("https://apps.gmcat.io/monitor/"));
        info.addView(src);
        setContentView(sv);
        Picture.migrate(this); shown();
    }

    private void save(String k, boolean on) { Prefs.of(this).edit().putBoolean(k, on).apply(); preview.invalidate(); CatWidget.refreshAll(this); }

    private ImageView logo;
    private final java.util.Map<String, LinearLayout> friends = new java.util.LinkedHashMap<>();
    /** One picture button in "Who's on your monitor?". */
    private void friend(LinearLayout row, String id, String name) {
        LinearLayout b = new LinearLayout(this); b.setOrientation(LinearLayout.VERTICAL); b.setGravity(Gravity.CENTER); b.setPadding(px(8), px(12), px(8), px(6));
        ImageView i = new ImageView(this); i.setImageResource(MoodKeeper.art(id, "happy"));
        b.addView(i, new LinearLayout.LayoutParams(px(84), px(84)));
        TextView t = text(name, 15, INK, true); t.setGravity(Gravity.CENTER); b.addView(t);
        b.setClickable(true); b.setFocusable(true); b.setContentDescription(name);
        b.setOnClickListener(v -> {
            android.content.SharedPreferences.Editor e = Prefs.of(this).edit().putString("friend", id);
            if (!Prefs.themed(this)) { e.putBoolean("themed", true); } // picking a cat means wanting to see the cat
            e.apply(); themed.setChecked(true); showFriend(); preview.invalidate(); CatWidget.refreshAll(this);
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); lp.setMargins(px(3), px(6), px(3), px(4));
        row.addView(b, lp); friends.put(id, b);
    }
    private void showFriend() {
        String now = Prefs.friend(this); logo.setImageResource(MoodKeeper.art(now, "happy"));
        for (String id : friends.keySet()) {
            boolean on = id.equals(now); LinearLayout b = friends.get(id); b.setSelected(on);
            GradientDrawable d = new GradientDrawable(); d.setCornerRadius(px(12)); d.setColor(on ? 0xFF3D2C4C : 0xFF1B1524); d.setStroke(px(on ? 3 : 1), on ? ACCENT : 0xFF352D40);
            b.setBackground(d);
        }
    }

    private Switch themed;
    private Switch clearWidget; private LinearLayout widgets;
    /** One button for each widget on the home screen, to pick what it shows. */
    @Override protected void onResume() {
        super.onResume();
        widgets.removeAllViews();
        int[] ids = CatWidget.ids(this);
        for (int i = 0; i < ids.length; i++) {
            int id = ids[i];
            widgets.addView(button(ids.length == 1 ? "Choose what my widget shows" : "Choose what widget " + (i + 1) + " shows (" + kind(id) + ")", false,
                    v -> startActivity(new Intent(this, WidgetSetupActivity.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))));
        }
    }
    private String kind(int id) {
        android.appwidget.AppWidgetProviderInfo i = AppWidgetManager.getInstance(this).getAppWidgetInfo(id);
        return i != null && i.provider.getClassName().endsWith("MoreWidget") ? "bigger" : "basic";
    }
    private void lineUp() { startActivityForResult(new Intent(this, LineUpActivity.class), LINE_UP); }
    private void shown() { preview.invalidate(); }
    /** Already our wallpaper? Then it changes by itself and Android's chooser isn't needed. */
    private void finishWallpaper() {
        android.app.WallpaperInfo w = getSystemService(WallpaperManager.class).getWallpaperInfo();
        if (w != null && getPackageName().equals(w.getPackageName())) android.widget.Toast.makeText(this, "Saved. Your home screen has it now.", android.widget.Toast.LENGTH_LONG).show();
        else setWallpaper();
    }
    private void open(String url) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
        catch (Exception e) { say("I couldn't open a browser. The page is apps.gmcat.io/monitor"); }
    }
    private void say(String t) { new android.app.AlertDialog.Builder(this).setMessage(t).setPositiveButton("OK", null).show(); }

    private void setWallpaper() {
        try {
            Intent i = new Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER);
            i.putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT, new ComponentName(this, CatWallpaper.class));
            startActivity(i);
        } catch (Exception e) {
            try { startActivity(new Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER)); } catch (Exception ignored) { }
        }
    }

    private void addWidget(Class<?> which) {
        AppWidgetManager m = getSystemService(AppWidgetManager.class);
        if (m != null && m.isRequestPinAppWidgetSupported()) m.requestPinAppWidget(new ComponentName(this, which), null, null);
        else say("Long-press your home screen, tap Widgets, and find GmCat Monitor.");
    }

    private void pickPhoto() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("image/*");
        startActivityForResult(i, PICK_PHOTO);
    }

    private Switch notifySwitch;

    private void setNotify(boolean on) {
        Prefs.of(this).edit().putBoolean("notify", on).apply();
        Intent svc = new Intent(this, StatusService.class);
        if (!on) { stopService(svc); return; }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFY); // starts after "Allow"
            return;
        }
        startForegroundService(svc);
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        if (req != ASK_NOTIFY) return;
        if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) startForegroundService(new Intent(this, StatusService.class));
        else {
            Prefs.of(this).edit().putBoolean("notify", false).apply();
            if (notifySwitch != null) notifySwitch.setChecked(false);
            say("Notifications are off for GmCat Monitor. You can allow them in Android Settings → Apps.");
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == PICK_PHOTO && res == RESULT_OK && data != null && data.getData() != null) {
            Uri u = data.getData();
            new Thread(() -> { // a big photo takes a moment
                try {
                    Picture.copy(this, u, Picture.draft(this));
                    runOnUiThread(() -> startActivityForResult(new Intent(this, LineUpActivity.class).putExtra("fresh", true), LINE_UP));
                } catch (Exception | OutOfMemoryError e) { runOnUiThread(() -> { if (!isFinishing()) say("I couldn't open that picture. Please try another one."); }); }
            }).start();
        }
        if (req == LINE_UP && res == RESULT_OK) { shown(); finishWallpaper(); }
    }

    // ---- small view helpers
    private int px(float v) { return Math.round(v * dp); }
    private TextView text(String t, float sp, int color, boolean bold) {
        TextView v = new TextView(this); v.setText(t); v.setTextSize(sp); v.setTextColor(color);
        if (bold) v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setPadding(0, px(4), 0, px(4));
        return v;
    }
    private Button button(String t, boolean primary, View.OnClickListener l) {
        Button b = new Button(this); b.setText(t); b.setAllCaps(false); b.setTextSize(15);
        b.setTextColor(primary ? 0xFF2A1408 : INK);
        GradientDrawable d = new GradientDrawable(); d.setCornerRadius(px(10)); d.setColor(primary ? ACCENT : CARD); d.setStroke(px(1), primary ? ACCENT : 0xFF352D40);
        b.setBackground(d); b.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(48));
        lp.topMargin = px(10); lp.leftMargin = px(2); lp.rightMargin = px(2);
        b.setLayoutParams(lp);
        return b;
    }
    private Switch toggle(String t, boolean on, CompoundButton.OnCheckedChangeListener l) {
        Switch s = new Switch(this); s.setText(t); s.setTextColor(INK); s.setTextSize(15); s.setChecked(on);
        s.setPadding(0, px(10), 0, px(10)); s.setOnCheckedChangeListener(l);
        return s;
    }
    private LinearLayout card(LinearLayout parent) {
        LinearLayout c = new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable d = new GradientDrawable(); d.setCornerRadius(px(14)); d.setColor(CARD); d.setStroke(px(1), 0xFF352D40);
        c.setBackground(d); c.setPadding(px(16), px(10), px(16), px(12));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = px(14); parent.addView(c, lp);
        return c;
    }
}
