package com.lcms.server.common;

import java.util.Collection;

public final class Sql {
    private Sql() {}

    /** "(?,?,?)" cho mệnh đề IN. n phải > 0. */
    public static String in(int n) {
        StringBuilder sb = new StringBuilder("(");
        for (int i = 0; i < n; i++) sb.append(i == 0 ? "?" : ",?");
        return sb.append(")").toString();
    }

    public static String in(Collection<?> c) { return in(c.size()); }
}
