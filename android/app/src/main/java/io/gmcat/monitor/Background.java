package io.gmcat.monitor;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;

/** The wallpaper behind the panel: GmCat night, or the person's own picture where they lined it up. Drawn once, then reused. */
public final class Background {
    private Bitmap ready; private String key = "";
    private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);

    /** Returns true when the picture changed since the last call. */
    public boolean prepare(Context c, int w, int h) {
        String k = w + "x" + h + "/" + Prefs.of(c).getLong("picAt", 0);
        if (ready != null && k.equals(key)) return false;
        key = k;
        Bitmap b = Bitmap.createBitmap(Math.max(1, w), Math.max(1, h), Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        Bitmap pic = null;
        if (Picture.has(c)) try {
            BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(Picture.file(c).getPath(), o);
            float zoom = Prefs.of(c).getFloat("picZoom", 1);
            int sample = 1; while (o.outWidth / (sample * 2) >= w * zoom && o.outHeight / (sample * 2) >= h * zoom) sample *= 2;
            o.inJustDecodeBounds = false; o.inSampleSize = sample;
            pic = BitmapFactory.decodeFile(Picture.file(c).getPath(), o);
        } catch (OutOfMemoryError ignored) { }
        if (pic != null) {
            cv.drawColor(Color.BLACK);
            cv.drawBitmap(pic, null, Picture.place(pic.getWidth(), pic.getHeight(), w, h, Prefs.of(c).getFloat("picZoom", 1),
                    Prefs.of(c).getFloat("picX", .5f), Prefs.of(c).getFloat("picY", .5f)), paint);
            pic.recycle();
        } else night(c, cv, w, h);
        ready = b;
        return true;
    }

    public Bitmap bitmap() { return ready; }

    public void draw(Context c, Canvas cv, int w, int h) { prepare(c, w, h); cv.drawBitmap(ready, 0, 0, paint); }

    /** Is the picture light in this spot? Then see-through text there must be dark. */
    static boolean light(Bitmap b, float x, float y, float w, float h) {
        double sum = 0; int n = 0;
        for (int i = 1; i < 16; i++) for (int j = 1; j < 16; j++) {
            int px = (int) (x + w * i / 16), py = (int) (y + h * j / 16);
            if (px < 0 || py < 0 || px >= b.getWidth() || py >= b.getHeight()) continue;
            sum += Color.luminance(b.getPixel(px, py)); n++;
        }
        return n > 0 && sum / n > 0.36;
    }

    private static void night(Context c, Canvas cv, int w, int h) {
        Paint g = new Paint();
        g.setShader(new LinearGradient(0, 0, w * 0.3f, h, 0xFF2B1D3A, 0xFF5A2A5E, Shader.TileMode.CLAMP));
        cv.drawRect(0, 0, w, h, g);
        Paint star = new Paint(Paint.ANTI_ALIAS_FLAG); star.setColor(0x55FFFFFF);
        java.util.Random r = new java.util.Random(7);
        float d = c.getResources().getDisplayMetrics().density;
        for (int i = 0; i < 60; i++) { float x = r.nextFloat() * w, y = r.nextFloat() * h * 0.7f, s = (r.nextInt(2) + 1) * d; cv.drawRect(x, y, x + s, y + s, star); }
    }
}
