package io.gmcat.monitor;
import android.app.Activity; import android.os.Bundle; import android.view.*; import android.widget.*;
/** Test builds only: the widget at many sizes on one screen. --es s "270x70,150x70" --es mood swapping --ez dark true */
public class SizesActivity extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); float dp = getResources().getDisplayMetrics().density;
        boolean dark = getIntent().getBooleanExtra("dark", false);
        LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setFitsSystemWindows(true); l.setBackgroundColor(dark ? 0xFFE8D9C0 : 0xFF46708C);
        Stats s = Stats.get(); s.update(this); String m = getIntent().getStringExtra("mood"); if (m != null) s.mood.mood = m;
        for (String z : getIntent().getStringExtra("s").split(",")) {
            String[] p = z.split("x"); float w = Float.parseFloat(p[0]), h = Float.parseFloat(p[1]);
            FrameLayout f = new FrameLayout(this); f.addView(CatWidget.build(this, w, h, dark, java.util.Arrays.asList((getIntent().hasExtra("show") ? getIntent().getStringExtra("show") : "mem,battery,heat,swap,power,net,uptime,health").split(","))).apply(this, f));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams((int) (w * dp), (int) (h * dp)); lp.setMargins((int) (8 * dp), (int) (8 * dp), 0, 0); l.addView(f, lp);
        }
        setContentView(l);
    }
}
