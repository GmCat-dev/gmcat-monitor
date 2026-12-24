package io.gmcat.monitor;

import android.app.WallpaperColors;
import android.graphics.Canvas;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.wallpaper.WallpaperService;
import android.view.SurfaceHolder;

/** Live wallpaper: the GmCat panel on your home screen. Only works while the home screen is on view. */
public class CatWallpaper extends WallpaperService {
    @Override public Engine onCreateEngine() { return new CatEngine(); }

    class CatEngine extends Engine {
        private final Handler h = new Handler(Looper.getMainLooper());
        private final Renderer r = new Renderer(CatWallpaper.this);
        private final Background bg = new Background();
        private boolean visible; private long lastWidget;
        private final Runnable tick = new Runnable() { public void run() { frame(); if (visible && !Prefs.closed(CatWallpaper.this)) h.postDelayed(this, 2000); } };

        @Override public void onVisibilityChanged(boolean v) {
            visible = v; h.removeCallbacks(tick);
            if (v) h.post(tick);
        }
        @Override public void onCreate(SurfaceHolder s) { super.onCreate(s); Picture.migrate(CatWallpaper.this); }
        @Override public void onSurfaceChanged(SurfaceHolder s, int f, int w, int hh) { super.onSurfaceChanged(s, f, w, hh); frame(); }
        @Override public void onDestroy() { visible = false; h.removeCallbacks(tick); super.onDestroy(); }

        /** Tell Android the picture's own colors, so the clock, icon names and phone theme stay as they were with it. */
        @Override public WallpaperColors onComputeColors() { return bg.bitmap() == null ? null : WallpaperColors.fromBitmap(bg.bitmap()); }

        void frame() {
            Stats s = Stats.get();
            boolean closed = Prefs.closed(CatWallpaper.this); // after Close: only the picture, no numbers, no updates
            if (!closed) s.update(CatWallpaper.this);
            SurfaceHolder sh = getSurfaceHolder();
            Canvas c = null;
            try {
                c = sh.lockCanvas();
                if (c == null) return;
                int w = c.getWidth(), hh = c.getHeight();
                if (bg.prepare(CatWallpaper.this, w, hh) && Build.VERSION.SDK_INT >= 27) notifyColorsChanged();
                bg.draw(CatWallpaper.this, c, w, hh);
                float dp = getResources().getDisplayMetrics().density;
                r.clear = Prefs.clearPanel(CatWallpaper.this); r.under = bg.bitmap();
                if (!closed) r.drawAll(c, r.places(Layout.load(CatWallpaper.this), w, hh, dp), dp, s, s.live);
            } finally { if (c != null) try { sh.unlockCanvasAndPost(c); } catch (Exception ignored) { } }
            if (closed) return;
            long now = System.currentTimeMillis();
            if (now - lastWidget > 30000) { lastWidget = now; CatWidget.refreshAll(CatWallpaper.this); }
        }
    }
}
