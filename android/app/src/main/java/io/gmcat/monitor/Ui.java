package io.gmcat.monitor;

import android.app.Activity;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.CompoundButton;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

/** The settings look, shared by every screen: grouped lists, one short line per row, a change counts right away. */
final class Ui {
    final Activity a; final float dp; final int bg, card, ink, muted, line, accent, accentInk, soft;
    LinearLayout col;

    Ui(Activity a) {
        this.a = a; dp = a.getResources().getDisplayMetrics().density;
        bg = a.getColor(R.color.bg); card = a.getColor(R.color.card); ink = a.getColor(R.color.ink); muted = a.getColor(R.color.muted);
        line = a.getColor(R.color.line); accent = a.getColor(R.color.accent); accentInk = a.getColor(R.color.accent_ink); soft = a.getColor(R.color.soft);
    }
    int px(float v) { return Math.round(v * dp); }

    /** An empty page that scrolls; everything goes into col. */
    ScrollView page() {
        boolean night = (a.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        a.getWindow().setStatusBarColor(bg); a.getWindow().setNavigationBarColor(bg);
        a.getWindow().getDecorView().setSystemUiVisibility(night ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        ScrollView sv = new ScrollView(a); sv.setBackgroundColor(bg); sv.setFitsSystemWindows(true);
        col = new LinearLayout(a); col.setOrientation(LinearLayout.VERTICAL); col.setPadding(px(16), px(16), px(16), px(28)); sv.addView(col);
        return sv;
    }

    TextView text(String t, float sp, int color, boolean bold) {
        TextView v = new TextView(a); v.setText(t); v.setTextSize(sp); v.setTextColor(color); if (bold) v.setTypeface(Typeface.DEFAULT_BOLD); return v;
    }
    /** The row's words, with an optional smaller explanation under them. */
    private CharSequence label(String t, String small) {
        if (small == null) return t;
        SpannableStringBuilder b = new SpannableStringBuilder(t).append("\n"); int at = b.length(); b.append(small);
        b.setSpan(new RelativeSizeSpan(.82f), at, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE); b.setSpan(new ForegroundColorSpan(muted), at, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return b;
    }

    TextView title;
    LinearLayout group(String name) {
        title = null;
        if (name != null) {
            title = text(name.toUpperCase(java.util.Locale.ROOT), 13, muted, true); title.setLetterSpacing(.04f); title.setPadding(px(14), px(24), px(14), px(7));
            if (Build.VERSION.SDK_INT >= 28) title.setAccessibilityHeading(true);
            col.addView(title);
        }
        LinearLayout g = new LinearLayout(a); g.setOrientation(LinearLayout.VERTICAL); g.setBackground(round(card, 14)); g.setClipToOutline(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2); if (name == null) lp.topMargin = px(24);
        col.addView(g, lp); return g;
    }
    void note(String t) { TextView v = text(t, 13, muted, false); v.setPadding(px(14), px(7), px(14), 0); col.addView(v); }
    void add(LinearLayout g, View row) {
        if (g.getChildCount() > 0) rule(g);
        g.addView(row, new LinearLayout.LayoutParams(-1, -2));
    }
    void rule(LinearLayout g) {
        View l = new View(a); l.setBackgroundColor(line);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, Math.max(1, px(.7f))); lp.leftMargin = px(16); g.addView(l, lp);
    }

    /** Opens another screen: words, what is chosen now, and an arrow. */
    TextView link(LinearLayout g, String t, String small, View.OnClickListener l) {
        LinearLayout r = new LinearLayout(a); r.setGravity(Gravity.CENTER_VERTICAL); pad(r); r.setBackground(press(null)); r.setOnClickListener(l);
        TextView v = text("", 16, ink, false); v.setText(label(t, small)); r.addView(v, new LinearLayout.LayoutParams(0, -2, 1));
        TextView now = text("", 15, muted, false); now.setPadding(px(10), 0, px(8), 0); r.addView(now);
        TextView go = text("›", 22, muted, false); go.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO); r.addView(go);
        add(g, r); return now;
    }
    /** Does something right here: words in the accent color. */
    TextView action(LinearLayout g, String t, String small, View.OnClickListener l) {
        TextView v = text("", 16, accent, false); v.setText(label(t, small)); v.setGravity(Gravity.CENTER_VERTICAL); pad(v); v.setBackground(press(null)); v.setOnClickListener(l);
        add(g, v); return v;
    }
    Switch toggle(LinearLayout g, String t, String small, boolean on, CompoundButton.OnCheckedChangeListener l) {
        Switch s = new Switch(a); s.setText(label(t, small)); s.setTextColor(ink); s.setTextSize(16); s.setChecked(on); s.setSwitchPadding(px(14)); pad(s); s.setBackground(press(null));
        int[][] st = {{android.R.attr.state_checked}, {}};
        s.setThumbTintList(new ColorStateList(st, new int[]{accent, 0xFFB9B2C6})); s.setTrackTintList(new ColorStateList(st, new int[]{accent, muted}));
        s.setOnCheckedChangeListener(l); add(g, s); return s;
    }
    interface Pick { void at(int i); }
    /** Two short choices side by side. */
    void choice(LinearLayout g, String t, String[] names, String[] spoken, int now, Pick pick) {
        LinearLayout r = new LinearLayout(a); r.setGravity(Gravity.CENTER_VERTICAL); pad(r);
        r.addView(text(t, 16, ink, false), new LinearLayout.LayoutParams(0, -2, 1));
        LinearLayout seg = new LinearLayout(a); seg.setBackground(round(soft, 10)); seg.setPadding(px(2), px(2), px(2), px(2)); r.addView(seg);
        TextView[] all = new TextView[names.length];
        for (int i = 0; i < names.length; i++) {
            int me = i; TextView v = all[i] = text(names[i], 15, ink, false); v.setGravity(Gravity.CENTER); v.setMinWidth(px(56)); v.setMinHeight(px(44)); v.setContentDescription(spoken[i]);
            v.setOnClickListener(x -> { mark(all, me); pick.at(me); }); seg.addView(v);
        }
        mark(all, now); add(g, r);
    }
    private void mark(TextView[] all, int now) {
        for (int i = 0; i < all.length; i++) { boolean on = i == now; all[i].setSelected(on); all[i].setBackground(on ? round(card, 8) : null); all[i].setTypeface(on ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT); }
    }

    private void pad(View v) { v.setMinimumHeight(px(52)); v.setPadding(px(16), px(9), px(14), px(9)); }
    GradientDrawable round(int color, float r) { GradientDrawable d = new GradientDrawable(); d.setColor(color); d.setCornerRadius(px(r)); return d; }
    Drawable press(Drawable under) { return new RippleDrawable(ColorStateList.valueOf(accent & 0x00FFFFFF | 0x33000000), under, under == null ? new ColorDrawable(Color.WHITE) : null); }
    static void dim(View v, boolean on) { v.setEnabled(on); v.setAlpha(on ? 1 : .45f); }

    /** One question or message in our own look. no == null: only one button. */
    void ask(String title, String t, String no, String yes, Runnable then) {
        Dialog d = new Dialog(a); d.requestWindowFeature(Window.FEATURE_NO_TITLE); d.getWindow().setBackgroundDrawable(new ColorDrawable(0));
        LinearLayout b = new LinearLayout(a); b.setOrientation(LinearLayout.VERTICAL); b.setBackground(round(card, 20)); b.setPadding(px(22), px(20), px(22), px(16));
        if (title != null) b.addView(text(title, 19, ink, true));
        TextView m = text(t, 15.5f, title == null ? ink : muted, false); m.setPadding(0, px(8), 0, px(18)); b.addView(m);
        LinearLayout row = new LinearLayout(a); b.addView(row);
        if (no != null) row.addView(big(no, false, v -> d.dismiss()), half(false));
        row.addView(big(yes, true, v -> { d.dismiss(); if (then != null) then.run(); }), half(no != null));
        d.setContentView(b, new ViewGroup.LayoutParams(Math.min(a.getResources().getDisplayMetrics().widthPixels - px(48), px(400)), -2)); d.show();
    }
    private LinearLayout.LayoutParams half(boolean gap) { LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1); if (gap) lp.leftMargin = px(10); return lp; }
    TextView big(String t, boolean main, View.OnClickListener l) {
        TextView v = text(t, 16, main ? accentInk : ink, true); v.setGravity(Gravity.CENTER); v.setMinHeight(px(48)); v.setBackground(press(round(main ? accent : soft, 12))); v.setOnClickListener(l);
        v.setAccessibilityDelegate(new View.AccessibilityDelegate() { @Override public void onInitializeAccessibilityNodeInfo(View h, android.view.accessibility.AccessibilityNodeInfo i) { super.onInitializeAccessibilityNodeInfo(h, i); i.setClassName("android.widget.Button"); } });
        return v;
    }
}
