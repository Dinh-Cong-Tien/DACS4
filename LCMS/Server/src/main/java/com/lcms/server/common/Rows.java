package com.lcms.server.common;

import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Chuyển kết quả JDBC (snake_case, Timestamp) thành Map camelCase (Instant) để trả JSON. */
public final class Rows {
    private Rows() {}

    public static Map<String, Object> camel(Map<String, Object> row) {
        if (row == null) return null;
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : row.entrySet()) out.put(camelKey(e.getKey()), convert(e.getValue()));
        return out;
    }

    public static List<Map<String, Object>> camel(List<Map<String, Object>> rows) {
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        for (Map<String, Object> r : rows) out.add(camel(r));
        return out;
    }

    static String camelKey(String k) {
        StringBuilder sb = new StringBuilder(k.length());
        boolean up = false;
        for (char c : k.toLowerCase().toCharArray()) {
            if (c == '_') { up = true; continue; }
            sb.append(up ? Character.toUpperCase(c) : c);
            up = false;
        }
        return sb.toString();
    }

    private static Object convert(Object v) {
        if (v instanceof Timestamp t) return t.toInstant();
        if (v instanceof OffsetDateTime o) return o.toInstant();
        return v;
    }
}
