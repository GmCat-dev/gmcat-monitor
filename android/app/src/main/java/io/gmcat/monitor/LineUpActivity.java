package io.gmcat.monitor;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Full screen, exactly as the wallpaper will look: drag the panel or its loose pieces, pull a corner to resize, and drag or pinch the picture behind. */
public class LineUpActivity extends Activity {
    private Bitmap pic; private float zoom = 1, cx = .5f, cy = .5f; private boolean fresh;
    private Layout layout; private LinearLayout bar; private Stage stage; private Button together, apart, shift; private TextView tip; private boolean barTop;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        fresh = getIntent().getBooleanExtra("fresh", false);
        File f = fresh ? Picture.draft(this) : Picture.file(this);
        if (f.exists()) {
            BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getPath(), o);
            int sample = 1; while (Math.max(o.outWidth, o.outHeight) / sample > 4096) sample *= 2;
            o.inJustDecodeBounds = false; o.inSampleSize = sample;
            try { pic = BitmapFactory.decodeFile(f.getPath(), o); } catch (OutOfMemoryError ignored) { }
        }
        if (pic == null && fresh) { finish(); return; }
        if (!fresh) { zoom = Prefs.of(this).getFloat("picZoom", 1); cx = Prefs.of(this).getFloat("picX", .5f); cy = Prefs.of(this).getFloat("picY", .5f); }
        if (b != null) { zoom = b.getFloat("z", 1); cx = b.getFloat("x", .5f); cy = b.getFloat("y", .5f);
            layout = Layout.unpack(b.getString("layout")); layout.onLeft = b.getBoolean("left"); layout.scale = b.getFloat("scale", 1); }
        else layout = Layout.load(this);

        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        FrameLayout all = new FrameLayout(this);
        all.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        getWindow().setStatusBarColor(0); getWindow().setNavigationBarColor(0);
        all.addView(stage = new Stage());

        float dp = getResources().getDisplayMetrics().density;
        bar = new LinearLayout(this); bar.setOrientation(LinearLayout.VERTICAL);
        bar.setPadding((int) (16 * dp), (int) (12 * dp), (int) (16 * dp), (int) (12 * dp));
        GradientDrawable bg = new GradientDrawable(); bg.setColor(0xF0221A2C); bg.setCornerRadius(16 * dp); bar.setBackground(bg);
        LinearLayout how = new LinearLayout(this);
        how.addView(together = button("Move together", false, v -> split(false)), new LinearLayout.LayoutParams(0, -2, 1));
        how.addView(apart = button("Separate pieces", false, v -> split(true)), new LinearLayout.LayoutParams(0, -2, 1));
        bar.addView(how);
        tip = new TextView(this); tip.setTextColor(0xFFF1ECF7); tip.setTextSize(14); tip.setPadding((int) (4 * dp), (int) (4 * dp), 0, 0);
        bar.addView(tip);
        LinearLayout row = new LinearLayout(this); row.setPadding(0, (int) (8 * dp), 0, 0);
        row.addView(button("Cancel", false, v -> finish()), new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(button("Reset", false, v -> stage.reset()), new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(shift = button("↑", false, v -> moveBar(!barTop)), new LinearLayout.LayoutParams((int) (48 * dp), -2));
        row.addView(button("Use this", true, v -> use()), new LinearLayout.LayoutParams(0, -2, 1));
        bar.addView(row);
        all.addView(bar, new FrameLayout.LayoutParams(-1, -2));
        moveBar(false); split(layout.split);
        setContentView(all);
    }

    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putFloat("z", zoom); b.putFloat("x", cx); b.putFloat("y", cy);
        b.putString("layout", layout.pack()); b.putBoolean("left", layout.onLeft); b.putFloat("scale", layout.scale); }

    /** The buttons can sit at the top or the bottom, so no piece is ever stuck behind them. */
    private void moveBar(boolean top) {
        float dp = getResources().getDisplayMetrics().density;
        barTop = top; shift.setText(top ? "↓" : "↑"); shift.setContentDescription(top ? "Move these buttons down" : "Move these buttons up");
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-1, -2, top ? Gravity.TOP : Gravity.BOTTOM);
        lp.setMargins((int) (12 * dp), (int) (44 * dp), (int) (12 * dp), (int) (64 * dp));
        bar.setLayoutParams(lp);
    }
    private void split(boolean on) {
        stage.split(on);
        ((GradientDrawable) together.getBackground()).setColor(on ? 0xFF352D40 : 0xFF6C5A86); ((GradientDrawable) apart.getBackground()).setColor(on ? 0xFF6C5A86 : 0xFF352D40);
        together.setSelected(!on); apart.setSelected(on);
        tip.setText((on ? "Drag any piece. Pull its orange corner to resize." : "Drag the panel. Pull its orange corner to resize.") + (pic == null ? "" : " Drag or pinch the picture to line it up."));
    }

    private Button button(String s, boolean main, View.OnClickListener l) {
        Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setTextColor(main ? 0xFF2A1408 : 0xFFF1ECF7);
        GradientDrawable d = new GradientDrawable(); d.setColor(main ? 0xFFF08A4B : 0xFF352D40); d.setCornerRadius(10 * getResources().getDisplayMetrics().density);
        d.setStroke((int) (4 * getResources().getDisplayMetrics().density), 0x00000000);
        b.setBackground(d); b.setOnClickListener(l); return b;
    }

    private void use() {
        if (fresh && !Picture.draft(this).renameTo(Picture.file(this))) { finish(); return; }
        layout.save(this);
        if (pic != null) Prefs.of(this).edit().remove("photo").putFloat("picZoom", zoom).putFloat("picX", cx).putFloat("picY", cy).putLong("picAt", System.nanoTime()).apply();
        setResult(RESULT_OK, new Intent()); finish();
    }

    private class Stage extends View {
        private static final int NONE = 0, PANEL = 1, CORNER = 2, PICTURE = 3;
        private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        private final Renderer r = new Renderer(LineUpActivity.this);
        private final Background night = new Background();
        private final float dp = getResources().getDisplayMetrics().density;
        private Bitmap small; // the picture in small, to pick light or dark text like the real wallpaper does
        private int doing = NONE; private float lx, ly;
        private final ScaleGestureDetector pinch = new ScaleGestureDetector(LineUpActivity.this, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override public boolean onScale(ScaleGestureDetector d) {
                if (doing == PANEL) {
                    RectF p = at(); float w = p.width() * d.getScaleFactor();
                    put(p.centerX() - w / 2, p.centerY() - p.height() * d.getScaleFactor() / 2, w);
                } else if (doing == PICTURE && pic != null) {
                    RectF at = picture();
                    float px = (d.getFocusX() - at.left) / at.width(), py = (d.getFocusY() - at.top) / at.height(); // keep the spot under the fingers still
                    zoom = Math.max(1, Math.min(4, zoom * d.getScaleFactor()));
                    RectF now = picture();
                    settle(d.getFocusX() - px * now.width(), d.getFocusY() - py * now.height());
                }
                return true;
            }
        });
        Stage() { super(LineUpActivity.this); setContentDescription("Your wallpaper with the panel on it. Drag the panel to move it."); }

        void reset() { layout.reset(); zoom = 1; cx = cy = .5f; LineUpActivity.this.split(false); }

        private String on = Layout.ALL; // what the orange corner belongs to
        private Map<String, RectF> places() { return r.places(layout, getWidth(), getHeight(), dp); }
        private RectF at() { RectF p = places().get(on); return p != null ? p : places().values().iterator().next(); }

        /** Breaking the panel apart leaves every piece where it was; putting it back together keeps the pieces' own spots for next time. */
        void split(boolean apart) { layout.split = apart; on = apart ? "cat" : Layout.ALL; invalidate(); }

        /** Puts the chosen piece's top left corner here at this width (px), held inside the screen and the size limits. */
        private void put(float x, float y, float w) {
            if (layout.split) for (Map.Entry<String, RectF> e : places().entrySet()) // from the first move on, every piece has its own spot
                if (!layout.spots.containsKey(e.getKey())) { RectF q = e.getValue(); layout.spots.put(e.getKey(), r.spot(e.getKey(), q.left, q.top, q.width(), getWidth(), getHeight(), dp)); }
            layout.spots.put(on, r.spot(on, x, y, w, getWidth(), getHeight(), dp));
            invalidate();
        }
        /** Loose pieces click into line with their neighbours when they come close. */
        private float snap(float v, float size, boolean across) {
            float best = v, near = 7 * dp, gap = 6 * dp;
            List<Float> to = new ArrayList<>();
            for (Map.Entry<String, RectF> e : places().entrySet()) if (!e.getKey().equals(on)) {
                float a = across ? e.getValue().left : e.getValue().top, b = across ? e.getValue().right : e.getValue().bottom;
                to.add(a); to.add(b - size); to.add(b + gap); to.add(a - gap - size);
            }
            for (float t : to) if (Math.abs(t - v) < near) { near = Math.abs(t - v); best = t; }
            return best;
        }
        /** The corner to pull: the one that faces the middle of the screen. */
        private boolean leftCorner() { return at().centerX() > getWidth() / 2f; }
        private boolean onCorner(float x, float y) {
            RectF p = at(); cornerLeft = leftCorner();
            return Math.abs(x - (cornerLeft ? p.left : p.right)) < 28 * dp && Math.abs(y - p.bottom) < 28 * dp;
        }

        private RectF picture() { return Picture.place(pic.getWidth(), pic.getHeight(), getWidth(), getHeight(), zoom, cx, cy); }
        private void settle(float left, float top) {
            RectF s = picture();
            cx = (getWidth() / 2f - left) / s.width(); cy = (getHeight() / 2f - top) / s.height();
            s = picture(); // held inside the screen: remember where it really is
            cx = (getWidth() / 2f - s.left) / s.width(); cy = (getHeight() / 2f - s.top) / s.height();
            invalidate();
        }

        private boolean cornerLeft;
        @Override public boolean onTouchEvent(MotionEvent e) {
            int act = e.getActionMasked();
            if (act == MotionEvent.ACTION_DOWN) {
                float x = e.getX(), y = e.getY();
                if (onCorner(x, y)) doing = CORNER;
                else {
                    doing = PICTURE;
                    for (Map.Entry<String, RectF> q : places().entrySet()) if (q.getValue().contains(x, y)) { on = q.getKey(); doing = PANEL; } // the last one drawn is on top
                }
                invalidate();
                bar.animate().alpha(0).setDuration(120); // out of the way while dragging
            }
            pinch.onTouchEvent(e);
            float x = 0, y = 0; int n = 0, up = act == MotionEvent.ACTION_POINTER_UP ? e.getActionIndex() : -1;
            for (int i = 0; i < e.getPointerCount(); i++) if (i != up) { x += e.getX(i); y += e.getY(i); n++; }
            x /= Math.max(1, n); y /= Math.max(1, n);
            if (act == MotionEvent.ACTION_MOVE) {
                RectF p = at();
                if (doing == PANEL) {
                    dragX += x - lx; dragY += y - ly;
                    put(layout.split ? snap(dragX, p.width(), true) : dragX, layout.split ? snap(dragY, p.height(), false) : dragY, p.width());
                }
                else if (doing == CORNER) {
                    float w = Math.max(cornerLeft ? p.right - x : x - p.left, (y - p.top) * p.width() / p.height());
                    float right = p.right, left = p.left, top = p.top;
                    if (layout.split) for (Map.Entry<String, RectF> q : places().entrySet()) if (!q.getKey().equals(on) && Math.abs(q.getValue().width() - w) < 6 * dp) w = q.getValue().width();
                    put(left, top, w); // first the size (held to the limits), then keep the far corner where it was
                    float now = at().width();
                    put(cornerLeft ? right - now : left, top, now);
                } else if (pic != null) { RectF s = picture(); settle(s.left + x - lx, s.top + y - ly); }
            }
            if (act == MotionEvent.ACTION_DOWN || act == MotionEvent.ACTION_POINTER_DOWN || act == MotionEvent.ACTION_POINTER_UP || pinch.isInProgress()) { RectF p = at(); dragX = p.left; dragY = p.top; }
            if (act == MotionEvent.ACTION_UP || act == MotionEvent.ACTION_CANCEL) { doing = NONE; bar.animate().alpha(1).setDuration(200); invalidate();
                if (layout.split) { RectF p = at(); // keep the buttons off the piece that was just moved
                    if (!barTop && p.bottom > bar.getTop() && p.top > bar.getHeight() + 60 * dp) moveBar(true);
                    else if (barTop && p.top < bar.getBottom() && p.bottom < getHeight() - bar.getHeight() - 80 * dp) moveBar(false); }
            }
            lx = x; ly = y;
            return true;
        }
        private float dragX, dragY;

        @Override protected void onDraw(Canvas c) {
            int w = getWidth(), h = getHeight();
            if (pic != null) {
                c.drawBitmap(pic, null, picture(), paint);
                if (small == null || small.getWidth() != Math.max(1, w / 8)) small = Bitmap.createBitmap(Math.max(1, w / 8), Math.max(1, h / 8), Bitmap.Config.ARGB_8888);
                Canvas sc = new Canvas(small); sc.scale(1 / 8f, 1 / 8f); sc.drawBitmap(pic, null, picture(), paint);
                r.under = small; r.underScale = 1 / 8f;
            } else { night.draw(getContext(), c, w, h); r.under = night.bitmap(); r.underScale = 1; }
            Stats s = Stats.get();
            r.clear = Prefs.clearPanel(getContext());
            Map<String, RectF> places = places();
            r.drawAll(c, places, dp, s, s.live);
            // the outlines and the corner are only for this screen
            float o = 3 * dp;
            paint.setStyle(Paint.Style.STROKE);
            for (RectF q : places.values()) { paint.setStrokeWidth(dp); paint.setColor(0x99F08A4B); c.drawRect(q.left - o, q.top - o, q.right + o, q.bottom + o, paint); }
            RectF p = at();
            paint.setStrokeWidth(2 * dp); paint.setColor(0xFFF08A4B); c.drawRect(p.left - o, p.top - o, p.right + o, p.bottom + o, paint);
            boolean left = doing == CORNER ? cornerLeft : leftCorner();
            paint.setStyle(Paint.Style.FILL); c.drawCircle(left ? p.left - o : p.right + o, p.bottom + o, 11 * dp, paint);
            paint.setColor(0xFFFFFFFF); c.drawCircle(left ? p.left - o : p.right + o, p.bottom + o, 4 * dp, paint);
        }
    }
}
