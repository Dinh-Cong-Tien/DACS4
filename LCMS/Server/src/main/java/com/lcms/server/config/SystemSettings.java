package com.lcms.server.config;

import com.lcms.server.common.Db;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Cấu hình hệ thống lưu trong bảng system_settings (cache 5 giây). */
@Component
public class SystemSettings {
    private final Db db;
    private volatile Map<String, String> cache = Map.of();
    private volatile long loadedAt;

    public SystemSettings(Db db) { this.db = db; }

    private Map<String, String> data() {
        if (System.currentTimeMillis() - loadedAt > 5000) reload();
        return cache;
    }

    public synchronized void reload() {
        Map<String, String> m = new LinkedHashMap<>();
        for (Map<String, Object> r : db.list("SELECT setting_key, setting_value FROM system_settings ORDER BY setting_key")) {
            m.put((String) r.get("settingKey"), (String) r.get("settingValue"));
        }
        cache = m;
        loadedAt = System.currentTimeMillis();
    }

    public int getInt(String key, int def) {
        try {
            String v = data().get(key);
            return v == null ? def : Integer.parseInt(v.trim());
        } catch (NumberFormatException e) {
            return def;
        }
    }

    public List<Map<String, Object>> all() {
        return db.list("SELECT setting_key, setting_value, description, updated_at FROM system_settings ORDER BY setting_key");
    }

    public boolean exists(String key) { return db.count("SELECT COUNT(*) FROM system_settings WHERE setting_key=?", key) > 0; }

    public void set(String key, String value) {
        db.update("UPDATE system_settings SET setting_value=?, updated_at=now() WHERE setting_key=?", value, key);
        reload();
    }
}
