package com.lcms.server.common;

import java.util.List;
import java.util.Map;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Cổng truy cập database duy nhất lúc runtime (JdbcTemplate + chuyển camelCase). */
@Component
public class Db {
    private final JdbcTemplate jdbc;

    public Db(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public JdbcTemplate jdbc() { return jdbc; }

    public List<Map<String, Object>> list(String sql, Object... args) {
        return Rows.camel(jdbc.queryForList(sql, args));
    }

    /** @return hàng đầu tiên hoặc null */
    public Map<String, Object> one(String sql, Object... args) {
        List<Map<String, Object>> r = jdbc.queryForList(sql, args);
        return r.isEmpty() ? null : Rows.camel(r.get(0));
    }

    public int update(String sql, Object... args) { return jdbc.update(sql, args); }

    /** INSERT ... (không có RETURNING) trả về id sinh ra. */
    public long insert(String sqlWithoutReturning, Object... args) {
        Long id = jdbc.queryForObject(sqlWithoutReturning + " RETURNING id", Long.class, args);
        if (id == null) throw new IllegalStateException("INSERT không trả về id");
        return id;
    }

    public <T> T scalar(String sql, Class<T> type, Object... args) {
        try {
            return jdbc.queryForObject(sql, type, args);
        } catch (EmptyResultDataAccessException e) {
            return null;
        }
    }

    public long count(String sql, Object... args) {
        Long n = scalar(sql, Long.class, args);
        return n == null ? 0 : n;
    }
}
