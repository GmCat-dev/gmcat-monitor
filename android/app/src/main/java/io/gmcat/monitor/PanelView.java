package io.gmcat.monitor;

import android.content.Context;
import android.graphics.Canvas;
import android.view.View;

/** Live preview of the wallpaper inside the app. */
public class PanelView extends View {
    private final Renderer r; private final Background bg = new Background();
    private final Runnable tick = new Runnable() { public void run() { Stats.get().update(getContext()); invalidate(); postDelayed(this, 2000); } };

    public PanelView(Context c) { super(c); r = new Renderer(c); }
    @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); post(tick); }
    @Override protected void onDetachedFromWindow() { removeCallbacks(tick); super.onDetachedFromWindow(); }

    /** The whole phone screen in small, drawn exactly as the live wallpaper draws it. */
    @Override protected void onDraw(Canvas c) {
        android.graphics.Point p = new android.graphics.Point();
        getContext().getSystemService(android.view.WindowManager.class).getDefaultDisplay().getRealSize(p);
        float k = Math.min((float) getWidth() / p.x, (float) getHeight() / p.y), dp = getResources().getDisplayMetrics().density;
        c.translate((getWidth() - p.x * k) / 2, (getHeight() - p.y * k) / 2);
        c.scale(k, k);
        android.graphics.Path round = new android.graphics.Path();
        round.addRoundRect(0, 0, p.x, p.y, 36 * dp, 36 * dp, android.graphics.Path.Direction.CW); c.clipPath(round);
        bg.draw(getContext(), c, p.x, p.y);
        Stats s = Stats.get();
        r.clear = Prefs.clearPanel(getContext()); r.under = bg.bitmap();
        r.drawAll(c, r.places(Layout.load(getContext()), p.x, p.y, dp), dp, s, s.live);
    }
}
