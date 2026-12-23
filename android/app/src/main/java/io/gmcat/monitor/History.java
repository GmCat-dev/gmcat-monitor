package io.gmcat.monitor;

/** The last 90 readings behind the three graphs, each 0..100. */
public final class History {
    public static final int SIZE = 90;
    public final float[] mem = new float[SIZE], swap = new float[SIZE], temp = new float[SIZE];
    public int count;

    void push(double m, double s, double t) {
        shift(mem, (float) m); shift(swap, (float) s); shift(temp, (float) t);
        if (count < SIZE) count++;
    }
    private static void shift(float[] h, float v) { System.arraycopy(h, 1, h, 0, h.length - 1); h[h.length - 1] = v; }

    /** Saved as whole numbers so the widget's graph survives Android closing the app. */
    String save() {
        StringBuilder b = new StringBuilder();
        for (int i = SIZE - count; i < SIZE; i++) b.append(Math.round(mem[i])).append(',').append(Math.round(swap[i])).append(',').append(Math.round(temp[i])).append(';');
        return b.toString();
    }
    void load(String t) {
        if (t == null || t.isEmpty()) return;
        for (String row : t.split(";")) {
            String[] v = row.split(",");
            if (v.length == 3) try { push(Integer.parseInt(v[0]), Integer.parseInt(v[1]), Integer.parseInt(v[2])); } catch (NumberFormatException ignored) { }
        }
    }
}
