package io.gmcat.monitor;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.graphics.RectF;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** The person's own wallpaper picture: our own copy inside the app (never backed up online), plus where they lined it up. */
public final class Picture {
    static final int MAX = 4096; // longest side we keep

    static File file(Context c) { return new File(c.getNoBackupFilesDir(), "wallpaper-picture"); }
    static File draft(Context c) { return new File(c.getNoBackupFilesDir(), "wallpaper-draft"); }
    static boolean has(Context c) { return file(c).exists(); }
    static void clear(Context c) { file(c).delete(); Prefs.of(c).edit().remove("photo").putLong("picAt", System.nanoTime()).apply(); }

    /** Copies the chosen picture into the app, turned the right way up. */
    static void copy(Context c, Uri u, File to) throws IOException {
        Bitmap b = decode(c, u);
        String type = c.getContentResolver().getType(u);
        boolean exact = b.hasAlpha() || (type != null && (type.endsWith("png") || type.endsWith("webp"))); // keep pixel art crisp
        File tmp = new File(to.getPath() + ".tmp");
        try (FileOutputStream o = new FileOutputStream(tmp)) {
            if (!b.compress(exact ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 97, o)) throw new IOException("could not save");
        }
        b.recycle();
        if (!tmp.renameTo(to)) throw new IOException("could not save");
    }

    private static Bitmap decode(Context c, Uri u) throws IOException {
        if (Build.VERSION.SDK_INT >= 28) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(c.getContentResolver(), u), (d, info, s) -> {
                d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                int w = info.getSize().getWidth(), h = info.getSize().getHeight(), big = Math.max(w, h);
                if (big > MAX) d.setTargetSize(Math.max(1, (int) ((long) w * MAX / big)), Math.max(1, (int) ((long) h * MAX / big)));
            });
        }
        BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true;
        try (InputStream in = c.getContentResolver().openInputStream(u)) { BitmapFactory.decodeStream(in, null, o); }
        int sample = 1; while (Math.max(o.outWidth, o.outHeight) / sample > MAX) sample *= 2;
        BitmapFactory.Options o2 = new BitmapFactory.Options(); o2.inSampleSize = sample;
        Bitmap b;
        try (InputStream in = c.getContentResolver().openInputStream(u)) { b = BitmapFactory.decodeStream(in, null, o2); }
        if (b == null) throw new IOException("not a picture");
        int turn = 0;
        try (InputStream in = c.getContentResolver().openInputStream(u)) {
            int e = new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
            turn = e == 6 ? 90 : e == 3 ? 180 : e == 8 ? 270 : 0;
        } catch (Exception ignored) { }
        if (turn == 0) return b;
        Matrix m = new Matrix(); m.postRotate(turn);
        return Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
    }

    /** 0.2.8 and older kept only a link, which broke when the photo was moved or deleted. Make our own copy once. */
    static void migrate(Context c) {
        String old = Prefs.oldPhotoLink(c);
        if (old == null) return;
        if (!has(c)) try { copy(c, Uri.parse(old), file(c)); } catch (Exception e) { return; } // try again next time
        Prefs.of(c).edit().remove("photo").putLong("picAt", System.nanoTime()).apply();
    }

    /** Where the whole picture lands on a w x h screen: it always covers the screen; zoom 1, middle 0.5/0.5 = how phones place it. */
    static RectF place(int bw, int bh, int w, int h, float zoom, float cx, float cy) {
        float s = Math.max((float) w / bw, (float) h / bh) * Math.max(1, zoom);
        float pw = bw * s, ph = bh * s;
        float x = Math.min(0, Math.max(w - pw, w / 2f - cx * pw)), y = Math.min(0, Math.max(h - ph, h / 2f - cy * ph));
        return new RectF(x, y, x + pw, y + ph);
    }
}
