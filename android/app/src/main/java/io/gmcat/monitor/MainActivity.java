package io.gmcat.monitor;

import android.Manifest;
import android.app.Activity;
import android.app.WallpaperManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

/**
 * The app screen: a small live picture of the wallpaper, then the settings in groups, in the order people need them.
 * The rarely used things (updates, closing) come last.
 */
public class MainActivity extends Activity {
    static final int PICK_PHOTO = 7, ASK_NOTIFY = 8, LINE_UP = 9;
    private PanelView preview;
    private Ui u;
    private TextView wallTitle, readings;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        u = new Ui(this);
        ScrollView sv = u.page(); LinearLayout col = u.col;

        LinearLayout head = new LinearLayout(this); head.setGravity(Gravity.CENTER_VERTICAL);
        logo = new ImageView(this); logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        head.addView(logo, new LinearLayout.LayoutParams(u.px(52), u.px(52)));
        TextView name = u.text("GmCat Monitor", 28, u.ink, true); name.setPadding(u.px(10), 0, 0, 0); head.addView(name);
        col.addView(head);

        preview = new PanelView(this);
        preview.setContentDescription("How your live wallpaper looks. Tap to move or resize things.");
        preview.setOnClickListener(v -> lineUp());
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(-1, u.px(300)); plp.topMargin = u.px(14); col.addView(preview, plp);
        TextView cap = u.text("Live wallpaper preview. Tap to move things.", 13, u.muted, false); cap.setGravity(Gravity.CENTER); cap.setPadding(0, u.px(8), 0, 0); col.addView(cap);

        LinearLayout g = u.group("Cat");
        themed = u.toggle(g, "Show the mood cat", null, Prefs.themed(this), (c, on) -> { save("themed", on); Ui.dim(words, on); Ui.dim(who, on); });
        who = new LinearLayout(this); who.setOrientation(LinearLayout.VERTICAL); who.setPadding(u.px(10), u.px(4), u.px(10), u.px(8)); u.add(g, who);
        LinearLayout row = new LinearLayout(this); who.addView(row);
        friend(row, "gmcat", "GmCat"); friend(row, "sage", "Sage"); friend(row, "biscuit", "Biscuit");
        words = u.toggle(g, "Show the cat's words", null, Prefs.of(this).getBoolean("words", true), (c, on) -> save("words", on));
        Ui.dim(words, Prefs.themed(this)); Ui.dim(who, Prefs.themed(this));
        showFriend();
        u.note("The cat's mood follows your phone.");

        g = u.group("Widget");
        u.action(g, "Add small widget", "3 numbers", v -> addWidget(CatWidget.class));
        u.action(g, "Add big widget", "All the readings", v -> addWidget(MoreWidget.class));
        clearWidget = u.toggle(g, "See-through", null, Prefs.clearWidget(this), (c, on) -> save("clearWidget", on));
        widgets = new LinearLayout(this); widgets.setOrientation(LinearLayout.VERTICAL); g.addView(widgets);
        u.note("Sits on the wallpaper you already have. Updates about once a minute.");

        g = u.group("Live wallpaper"); wallTitle = u.title;
        u.action(g, "Choose my picture", "The numbers go on top", v -> pickPhoto());
        u.action(g, "Use the GmCat night picture", null, v -> { Picture.clear(this); shown(); setWallpaper(); });
        u.link(g, "Move and resize", null, v -> lineUp());
        readings = u.link(g, "Readings", null, v -> startActivity(new Intent(this, WidgetSetupActivity.class).putExtra("wallpaper", true)));
        u.toggle(g, "See-through", null, Prefs.clearPanel(this), (c, on) -> save("clearPanel", on));
        u.note("Replaces your phone's wallpaper setting. Updates every 2 seconds. To keep a picture that came with your phone, use the widget.");

        g = u.group("General");
        notifySwitch = u.toggle(g, "Show in notifications", "Uses a little battery", Prefs.notify(this), (c, on) -> setNotify(on));
        if (Prefs.notify(this)) setNotify(true); // keep it running after the app was closed
        u.choice(g, "Temperature", new String[]{"°C", "°F"}, new String[]{"Celsius", "Fahrenheit"}, Prefs.fahrenheit(this) ? 1 : 0, i -> save("fahrenheit", i == 1));

        g = u.group("About");
        u.link(g, "Source code and website", null, v -> open("https://apps.gmcat.io/monitor/"));
        u.note("Nothing ever leaves your phone: this app has no internet permission. Android doesn't let apps read the processor, so I watch memory, swap, battery and heat.");

        g = u.group("Updates");
        u.link(g, "Check for updates", "You have version " + BuildInfo.version(this), v -> open("https://apps.gmcat.io/monitor/#android-" + BuildInfo.version(this)));
        u.note("Opens our download page in your browser.");

        g = u.group("Force stop");
        u.action(g, "Force stop GmCat Monitor", null, v -> askClose());
        u.note("Swiping the app away leaves the widget, wallpaper and notification running. Force stop ends them all until you open the app again.");
        setContentView(sv);
        Picture.migrate(this); shown();
    }

    private void save(String k, boolean on) { Prefs.of(this).edit().putBoolean(k, on).apply(); preview.invalidate(); CatWidget.refreshAll(this); }

    private ImageView logo;
    private final java.util.Map<String, LinearLayout> friends = new java.util.LinkedHashMap<>();
    /** One picture button. */
    private void friend(LinearLayout row, String id, String name) {
        LinearLayout b = new LinearLayout(this); b.setOrientation(LinearLayout.VERTICAL); b.setGravity(Gravity.CENTER); b.setPadding(u.px(6), u.px(10), u.px(6), u.px(8));
        ImageView i = new ImageView(this); i.setImageResource(MoodKeeper.art(id, "happy"));
        b.addView(i, new LinearLayout.LayoutParams(u.px(72), u.px(72)));
        TextView t = u.text(name, 14, u.ink, false); t.setGravity(Gravity.CENTER); t.setPadding(0, u.px(4), 0, 0); b.addView(t);
        b.setClickable(true); b.setFocusable(true); b.setContentDescription(name);
        b.setOnClickListener(v -> { if (!Prefs.themed(this)) return; Prefs.of(this).edit().putString("friend", id).apply(); showFriend(); preview.invalidate(); CatWidget.refreshAll(this); });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1); lp.setMargins(u.px(4), u.px(4), u.px(4), u.px(4));
        row.addView(b, lp); friends.put(id, b);
    }
    private void showFriend() {
        String now = Prefs.friend(this); logo.setImageResource(MoodKeeper.art(now, "happy"));
        for (String id : friends.keySet()) {
            boolean on = id.equals(now); LinearLayout b = friends.get(id); b.setSelected(on);
            GradientDrawable d = u.round(on ? u.soft : 0, 12); if (on) d.setStroke(u.px(2), u.accent);
            b.setBackground(u.press(d));
            ((TextView) b.getChildAt(1)).setTypeface(on ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        }
    }

    /** Opening the app again starts everything the Close button stopped (the notification starts in onCreate). */
    @Override protected void onStart() {
        super.onStart();
        if (!Prefs.closed(this)) return;
        Prefs.of(this).edit().putBoolean("closed", false).commit();
        CatWidget.reopen(this);
    }
    private void askClose() {
        u.ask("Force stop GmCat Monitor?", "The widget, wallpaper and notification stop showing numbers. Your picture and settings stay. Open the app to start again.", "Cancel", "Force stop", this::close);
    }
    private void close() {
        Prefs.of(this).edit().putBoolean("closed", true).commit();
        stopService(new Intent(this, StatusService.class));
        CatWidget.close(this);
        boolean ours = wallpaperOn();
        finishAndRemoveTask();
        // Leave memory too. Not while Android shows our wallpaper: it would only start us again to draw the picture.
        android.content.Context app = getApplicationContext();
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
            if (!Prefs.closed(app)) return; // opened again already
            app.getSystemService(android.app.NotificationManager.class).cancelAll(); // in case the last update was still on its way
        }, 700);
        if (!ours) new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> { if (Prefs.closed(app)) android.os.Process.killProcess(android.os.Process.myPid()); }, 1500);
    }

    private Switch themed, words, clearWidget; private LinearLayout who, widgets;
    /** One button for each widget on the home screen, to pick what it shows. */
    @Override protected void onResume() {
        super.onResume();
        widgets.removeAllViews();
        int[] ids = CatWidget.ids(this);
        for (int i = 0; i < ids.length; i++) {
            int id = ids[i]; u.rule(widgets); LinearLayout one = new LinearLayout(this); one.setOrientation(LinearLayout.VERTICAL); widgets.addView(one);
            u.link(one, ids.length == 1 ? "Readings" : "Readings, widget " + (i + 1), null, v -> startActivity(new Intent(this, WidgetSetupActivity.class).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)))
                    .setText(kind(id));
        }
        wallTitle.setText(wallpaperOn() ? "LIVE WALLPAPER · ON" : "LIVE WALLPAPER");
        int n = 3; for (String k : new String[]{"power", "net", "uptime", "health"}) if (Prefs.extra(this, k)) n++;
        readings.setText(n + " on"); preview.invalidate();
    }
    private boolean wallpaperOn() {
        android.app.WallpaperInfo w = getSystemService(WallpaperManager.class).getWallpaperInfo();
        return w != null && getPackageName().equals(w.getPackageName());
    }
    private String kind(int id) {
        android.appwidget.AppWidgetProviderInfo i = AppWidgetManager.getInstance(this).getAppWidgetInfo(id);
        return i != null && i.provider.getClassName().endsWith("MoreWidget") ? "Big" : "Small";
    }
    private void lineUp() { startActivityForResult(new Intent(this, LineUpActivity.class), LINE_UP); }
    private void shown() { preview.invalidate(); }
    /** Already our wallpaper? Then it changes by itself and Android's chooser isn't needed. */
    private void finishWallpaper() {
        if (wallpaperOn()) android.widget.Toast.makeText(this, "Saved. Your home screen has it now.", android.widget.Toast.LENGTH_LONG).show();
        else setWallpaper();
    }
    private void open(String url) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
        catch (Exception e) { say("I couldn't open a browser. The page is apps.gmcat.io/monitor"); }
    }
    private void say(String t) { u.ask(null, t, null, "OK", null); }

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
        if (!Prefs.of(this).contains("clearWidget")) clearWidget.setChecked(true); // the first widget starts see-through, on their own wallpaper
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
}
