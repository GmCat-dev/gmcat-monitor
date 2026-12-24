package io.gmcat.monitor;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Draws the GmCat Monitor panel (same look as the desktop panel) onto any Canvas. */
public final class Renderer {
    private final Context ctx;
    private final HashMap<String, Bitmap> art = new HashMap<>();
    /** see-through: no box, only the numbers with a soft edge; dark = dark text for a light wallpaper */
    public boolean clear, dark;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG), bmp = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);

    public Renderer(Context c) { ctx = c.getApplicationContext(); }

    public Bitmap cat(String mood) {
        String k = Prefs.friend(ctx) + mood; Bitmap b = art.get(k);
        if (b == null) { b = BitmapFactory.decodeResource(ctx.getResources(), MoodKeeper.art(ctx, mood)); art.put(k, b); }
        return b;
    }

    static int level(double v) { return v < 60 ? 0xFF5FD168 : v < 80 ? 0xFFF2C14E : v < 92 ? 0xFFF08A4B : 0xFFEF5B5B; }
    static int heatColor(double t) { return t < 0 ? 0xFFB8BDE8 : t < 38 ? 0xFF5FD168 : t < 42 ? 0xFFF2C14E : t < 45 ? 0xFFF08A4B : 0xFFEF5B5B; }

    /** Only these readings (a widget's own list); null = everything, with the extra readings that are switched on. */
    public List<String> only;
    private List<String> cards() {
        List<String> l = new ArrayList<>();
        for (String k : new String[]{"mem", "swap", "heat"}) if (only == null || only.contains(k)) l.add(k);
        return l;
    }
    /** The readings without a graph, one line each. */
    private List<String[]> lines() {
        if (only == null) return Stats.get().extras(ctx);
        List<String[]> l = new ArrayList<>();
        for (String k : only) if (!k.equals("mem") && !k.equals("swap") && !k.equals("heat") && !(k.equals("battery") && only.contains("heat"))) l.add(Stats.get().reading(ctx, k));
        return l;
    }

    private boolean says(boolean themed) { return !themed || Prefs.words(ctx); }

    /** Panel height for a given width (px), so callers can centre it. */
    public float height(float w, float dp, boolean themed) {
        float u = w / 270;
        int extra = lines().size();
        return 28 * u + (themed ? 134 * u : 0) + (says(themed) ? 22 * u : 0) + cards().size() * (card(u) + 10 * u) + (extra > 0 ? extras(u, extra) + 10 * u : 0);
    }

    private static float extras(float u, int n) { return 14 * u + n * 20 * u; }

    /** Height of one loose piece that is w wide (a piece is 238 design pixels wide, as inside the panel); 0 = nothing to show. */
    private float pieceHeight(String k, float w) {
        float u = w / 238;
        if (k.equals(Layout.ALL)) return height(w, 1, Prefs.themed(ctx));
        if (k.equals("cat")) return (Prefs.themed(ctx) ? (Prefs.words(ctx) ? 174 : 152) : 40) * u;
        if (k.equals("more")) { int n = lines().size(); return n == 0 ? 0 : extras(u, n); }
        return card(u);
    }

    /** Smallest and largest width in px: the small print must stay readable, and the corner must stay in reach. */
    float least(String k, float dp) { return (k.equals(Layout.ALL) ? 140 : 124) * dp; }
    float most(String k, int w, int h, float dp) {
        RectF room = room(w, h, dp);
        return Math.min(room.width(), Math.min(room.height(), h * 0.68f) / pieceHeight(k, 1));
    }

    /** The space the panel may use: under the status bar, above the bottom edge. */
    static RectF room(int w, int h, float dp) { return new RectF(8 * dp, 36 * dp, w - 8 * dp, h - 56 * dp); }

    /** What to draw and where: the one panel, or every piece that has something to show. */
    public Map<String, RectF> places(Layout l, int w, int h, float dp) {
        Map<String, RectF> all = new LinkedHashMap<>();
        Layout.Spot one = l.spots.get(Layout.ALL);
        RectF panel = one != null ? at(Layout.ALL, one, w, h, dp) : usual(w, h, dp, l.onLeft, l.scale);
        if (!l.split) { all.put(Layout.ALL, panel); return all; }
        float u = panel.width() / 270, y = panel.top + 4 * u;
        for (String k : Layout.PIECES) {
            float ph = pieceHeight(k, 238 * u);
            if (ph <= 0) continue;
            Layout.Spot s = l.spots.get(k);
            all.put(k, s != null ? at(k, s, w, h, dp) : new RectF(panel.left + 16 * u, y, panel.right - 16 * u, y + ph)); // starts where it was in the panel
            y += ph + (k.equals("cat") ? 2 : 10) * u;
        }
        return all;
    }

    private RectF usual(int w, int h, float dp, boolean onLeft, float scale) {
        boolean themed = Prefs.themed(ctx);
        float top = 64 * dp, bottom = h - 220 * dp, avail = Math.max(200 * dp, bottom - top);
        float pw = Math.min(w * 0.55f, 200 * dp * scale), ph = height(pw, dp, themed);
        if (ph > avail) { pw = pw * avail / ph; ph = height(pw, dp, themed); }
        float x = onLeft ? 16 * dp : w - pw - 16 * dp, y = top + Math.min(32 * dp, (avail - ph) / 2); // high up, clear of the icon rows
        return new RectF(x, y, x + pw, y + ph);
    }

    /** Kept as a share of the free space, so it stays put when readings are switched on or off. */
    RectF at(String k, Layout.Spot s, int w, int h, float dp) {
        RectF room = room(w, h, dp);
        float pw = Math.min(most(k, w, h, dp), Math.max(least(k, dp), s.dp * dp)), ph = pieceHeight(k, pw);
        float x = room.left + (room.width() - pw) * Math.max(0, Math.min(1, s.x)), y = room.top + (room.height() - ph) * Math.max(0, Math.min(1, s.y));
        return new RectF(x, y, x + pw, y + ph);
    }
    /** The other way round: this top left corner (px) and width, held inside the screen and the size limits. */
    Layout.Spot spot(String k, float x, float y, float width, int w, int h, float dp) {
        RectF room = room(w, h, dp);
        float pw = Math.min(most(k, w, h, dp), Math.max(least(k, dp), width)), freeX = room.width() - pw, freeY = room.height() - pieceHeight(k, pw);
        return new Layout.Spot(pw / dp, freeX < 1 ? 0 : Math.max(0, Math.min(1, (x - room.left) / freeX)), freeY < 1 ? 0 : Math.max(0, Math.min(1, (y - room.top) / freeY)));
    }

    /** Draws the wallpaper's panel or loose pieces. */
    public void drawAll(Canvas c, Map<String, RectF> places, float dp, Stats s, History hist) {
        boolean themed = Prefs.themed(ctx); String mood = s.mood.mood;
        for (Map.Entry<String, RectF> e : places.entrySet()) {
            RectF r = e.getValue();
            if (e.getKey().equals(Layout.ALL)) { draw(c, r.left, r.top, r.width(), dp, themed, s, mood, hist); continue; }
            float u = r.width() / 238;
            if (!clear && !themed) { p.setStyle(Paint.Style.FILL); p.setColor(0x99121216); c.drawRoundRect(r, 10 * u, 10 * u, p); }
            if (e.getKey().equals("cat")) { box(c, r, u, themed); face(c, r.left, r.top + 10 * u, r.width(), u, themed, mood, 10 * u); }
            else if (e.getKey().equals("more")) lines(c, r.left, r.top, r.width(), u, themed);
            else piece(c, e.getKey(), r.left, r.top, r.width(), u, themed, s, hist);
        }
    }

    /** The wallpaper behind a see-through panel, so every line can pick light or dark text for its own spot. */
    public Bitmap under; public float underScale = 1;
    private boolean darkAt(float x, float y, float w, float h) { return clear && (under != null ? Background.light(under, x * underScale, y * underScale, w * underScale, h * underScale) : dark); }

    /** Colors are made for a dark back; on a light spot whites turn dark and the warning colors get deeper. */
    private static int onLight(int c) {
        int r = c >> 16 & 255, g = c >> 8 & 255, b = c & 255;
        if (Math.min(r, Math.min(g, b)) > 0xB0) return 0xFF241A30;
        return (c & 0xFF000000) | r / 2 << 16 | g / 2 << 8 | b / 2;
    }
    private void text(Canvas c, String t, float x, float y, float u) {
        if (clear) {
            float tw = p.measureText(t), th = p.getTextSize(), left = p.getTextAlign() == Paint.Align.RIGHT ? x - tw : p.getTextAlign() == Paint.Align.CENTER ? x - tw / 2 : x;
            boolean d = darkAt(left, y - th, tw, th * 1.2f);
            p.setColor(d ? onLight(p.getColor()) : p.getColor() | 0xFF000000);
            p.setShadowLayer(3 * u, 0, d ? 0 : u, d ? 0xCCFFFFFF : 0xE6000000);
        }
        c.drawText(t, x, y, p);
        p.clearShadowLayer();
    }

    private static float card(float u) { return 8 * u + 30 * u + 3 * u + 44 * u + 3 * u + 16 * u + 8 * u; }

    public void draw(Canvas c, float x, float y, float w, float dp, boolean themed, Stats s, String mood, History hist) {
        float u = dp * (w / (270 * dp));   // one "design pixel", scaled
        float h = height(w, dp, themed);
        RectF box = new RectF(x, y, x + w, y + h);
        p.setStyle(Paint.Style.FILL);
        if (clear) { /* the wallpaper shows through */ }
        else if (themed) {
            p.setColor(0xD1221A2E); c.drawRect(box, p);
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(3 * u); p.setColor(MoodKeeper.accent(mood));
            c.drawRect(box, p); p.setStyle(Paint.Style.FILL);
        } else {
            p.setColor(0x99121216); c.drawRoundRect(box, 14 * u, 14 * u, p);
        }
        face(c, x, y + 14 * u, w, u, themed, mood, 16 * u);
        float cy = y + (themed ? (says(true) ? 180 : 158) : 46) * u;
        for (String k : cards()) { piece(c, k, x + 16 * u, cy, w - 32 * u, u, themed, s, hist); cy += card(u) + 10 * u; }
        lines(c, x + 16 * u, cy, w - 32 * u, u, themed);
    }

    private static Typeface bold(boolean themed) { return themed ? Typeface.create(Typeface.MONOSPACE, Typeface.BOLD) : Typeface.create(Typeface.DEFAULT, Typeface.BOLD); }
    private static Typeface plain(boolean themed) { return themed ? Typeface.MONOSPACE : Typeface.DEFAULT; }

    /** The mood cat and her line. */
    private void face(Canvas c, float x, float cy, float w, float u, boolean themed, String mood, float pad) {
        if (themed) {
            float cs = 128 * u;
            c.drawBitmap(cat(mood), null, new RectF(x + (w - cs) / 2, cy, x + (w + cs) / 2, cy + cs), bmp);
            if (!says(true)) return;
            cy += cs + 6 * u;
        }
        p.setTypeface(bold(themed)); p.setColor(0xFFF4F1FF); p.setTextSize(15 * u);
        if (themed) {
            p.setTextAlign(Paint.Align.CENTER);
            while (p.getTextSize() > 11 * u && p.measureText(MoodKeeper.line(ctx, mood)) > w - 16 * u) p.setTextSize(p.getTextSize() - .5f * u);
            text(c, fit(MoodKeeper.line(ctx, mood), w - 12 * u), x + w / 2, cy + 15 * u, u);
        } else { p.setTextAlign(Paint.Align.LEFT); text(c, "Phone · " + MoodKeeper.word(mood), x + pad, cy + 15 * u, u); }
    }

    /** One reading with its graph. */
    private void piece(Canvas c, String k, float x, float y, float w, float u, boolean themed, Stats s, History hist) {
        Typeface face = bold(themed), faceN = plain(themed);
        if (k.equals("mem")) drawCard(c, x, y, w, u, themed, face, faceN, "Memory", pct(s.mem), level(s.mem),
                Stats.gb(s.memUsed) + " of " + Stats.gb(s.memTotal) + " GB used", hist.mem, hist.count, false);
        else if (k.equals("swap") && s.swapKnown && s.swapTotal > 0) drawCard(c, x, y, w, u, themed, face, faceN, "Swap", pct(s.swap), level(s.swap),
                Stats.gb(s.swapUsed) + " of " + Stats.gb(s.swapTotal) + " GB used", hist.swap, hist.count, false);
        else if (k.equals("swap")) drawCard(c, x, y, w, u, themed, face, faceN, "Storage", pct(s.storage), level(s.storage),
                Stats.gb(s.storeUsed) + " of " + Stats.gb(s.storeTotal) + " GB used", hist.swap, hist.count, false);
        else {
            String tw = s.thermalWord();
            String sub = (s.battery >= 0 ? "Battery " + Math.round(s.battery) + "%" + (s.charging ? " ⚡" : "") : "Battery") + (tw != null ? " · " + tw : "");
            drawCard(c, x, y, w, u, themed, face, faceN, "Heat", s.tempText(ctx), heatColor(s.temp), sub, hist.temp, hist.count, true);
        }
    }

    /** The readings without a graph. */
    private void lines(Canvas c, float x, float cy, float w, float u, boolean themed) {
        List<String[]> more = lines();
        if (more.isEmpty()) return;
        box(c, new RectF(x, cy, x + w, cy + extras(u, more.size())), u, themed);
        cy += 7 * u;
        for (String[] m : more) {
            p.setTextSize(12.5f * u);
            p.setTypeface(plain(themed)); p.setTextAlign(Paint.Align.LEFT); p.setColor(0xFFD9DCFF);
            text(c, m[0], x + 10 * u, cy + 14.5f * u, u);
            float left = p.measureText(m[0]) + 8 * u;
            p.setTypeface(bold(themed)); p.setTextAlign(Paint.Align.RIGHT); p.setColor(0xFFF4F1FF);
            while (p.getTextSize() > 8 * u && p.measureText(m[1]) > w - 20 * u - left) p.setTextSize(p.getTextSize() - .5f * u);
            text(c, m[1], x + w - 10 * u, cy + 14.5f * u, u);
            cy += 20 * u;
        }
    }

    private void box(Canvas c, RectF r, float u, boolean themed) {
        if (clear) return;
        p.setStyle(Paint.Style.FILL);
        if (themed) { p.setColor(0xDB3D2C4C); c.drawRect(r, p); p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(2 * u); p.setColor(0x1AFFFFFF); c.drawRect(r, p); p.setStyle(Paint.Style.FILL); }
        else { p.setColor(0x12FFFFFF); c.drawRoundRect(r, 10 * u, 10 * u, p); }
    }

    private static String pct(double v) { return Math.round(v) + "%"; }

    private String fit(String t, float max) { while (t.length() > 4 && p.measureText(t) > max) t = t.substring(0, t.length() - 2) + "…"; return t; }

    private void drawCard(Canvas c, float x, float y, float w, float u, boolean themed, Typeface face, Typeface faceN,
                          String name, String val, int valColor, String sub, float[] hist, int count, boolean heat) {
        float h = card(u);
        box(c, new RectF(x, y, x + w, y + h), u, themed);
        float ix = x + 10 * u, iw = w - 20 * u, cy = y + 8 * u;
        p.setTextAlign(Paint.Align.LEFT); p.setTypeface(face); p.setTextSize(13.5f * u); p.setColor(themed ? 0xFFD9DCFF : 0xD9FFFFFF);
        text(c, name, ix, cy + 26 * u, u);
        p.setTextAlign(Paint.Align.RIGHT); p.setTextSize(24 * u); p.setColor(valColor);
        text(c, val, ix + iw, cy + 26 * u, u);
        cy += 30 * u + 3 * u;
        // graph
        float gh = 44 * u;
        boolean gd = darkAt(ix, cy, iw, gh);
        p.setColor(gd ? 0x30000000 : clear ? 0x30FFFFFF : 0x14FFFFFF); p.setStrokeWidth(1);
        for (float f : new float[]{0.5f, 0.8f}) c.drawLine(ix, cy + gh - gh * f, ix + iw, cy + gh - gh * f, p);
        int n = Math.min(count, hist.length);
        if (n > 1) {
            float step = iw / (History.SIZE - 1);
            if (themed) {
                float bw = Math.max(2, (float) Math.floor(step * 2));
                float gx = ix + iw - bw;
                for (int i = hist.length - 1; i >= hist.length - n && gx > ix - bw; i -= 2, gx -= bw + u) {
                    float bh = Math.max(1, gh * hist[i] / 100f);
                    int bar = heat ? heatColor(20 + hist[i] * 0.3) : level(hist[i]);
                    p.setColor((gd ? onLight(bar) : bar) & 0xD9FFFFFF);
                    c.drawRect(Math.max(ix, gx), cy + gh - bh, gx + bw, cy + gh, p);
                }
            } else {
                int col = heat ? heatColor(20 + hist[hist.length - 1] * 0.3) : level(hist[hist.length - 1]);
                if (gd) col = onLight(col);
                Path fill = new Path(), ln = new Path();
                float x0 = ix + iw - (n - 1) * step;
                fill.moveTo(x0, cy + gh);
                for (int i = 0; i < n; i++) {
                    float px = x0 + i * step, py = cy + gh - gh * hist[hist.length - n + i] / 100f;
                    fill.lineTo(px, py); if (i == 0) ln.moveTo(px, py); else ln.lineTo(px, py);
                }
                fill.lineTo(ix + iw, cy + gh); fill.close();
                p.setColor((col & 0x00FFFFFF) | 0x40000000); c.drawPath(fill, p);
                p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.6f * u); p.setColor(col); c.drawPath(ln, p); p.setStyle(Paint.Style.FILL);
            }
        }
        cy += gh + 3 * u;
        p.setTextAlign(Paint.Align.LEFT); p.setTypeface(faceN); p.setTextSize(11.5f * u); p.setColor(0xB8FFFFFF);
        text(c, fit(sub, iw), ix, cy + 12 * u, u);
    }
}
