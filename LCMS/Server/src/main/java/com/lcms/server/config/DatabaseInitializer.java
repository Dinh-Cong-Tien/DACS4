package com.lcms.server.config;

import jakarta.annotation.PostConstruct;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.stereotype.Component;

/**
 * Chạy script từ database/ (đã đóng gói vào classpath:db/): migrations → indexes → views → (lần đầu) seeds.
 * Mọi script đều idempotent nên có thể chạy lại. Seed chỉ chạy khi system_settings còn trống (lần khởi tạo đầu tiên).
 */
@Component
public class DatabaseInitializer {
    private static final Logger log = LoggerFactory.getLogger(DatabaseInitializer.class);
    private final DataSource dataSource;
    private final JdbcTemplate jdbc;

    public DatabaseInitializer(DataSource dataSource, JdbcTemplate jdbc) {
        this.dataSource = dataSource;
        this.jdbc = jdbc;
    }

    @PostConstruct
    public void init() throws Exception {
        for (String dir : new String[]{"migrations", "indexes", "views"}) run(dir);
        Long settings = jdbc.queryForObject("SELECT COUNT(*) FROM system_settings", Long.class);
        if (settings == null || settings == 0) {
            log.info("Khởi tạo lần đầu: nạp dữ liệu seed demo");
            run("seeds");
        }
        log.info("Database sẵn sàng");
    }

    private void run(String dir) throws Exception {
        Resource[] res = new PathMatchingResourcePatternResolver().getResources("classpath:db/" + dir + "/*.sql");
        List<Resource> sorted = new ArrayList<>(Arrays.asList(res));
        sorted.sort(Comparator.comparing(Resource::getFilename));
        for (Resource r : sorted) {
            ResourceDatabasePopulator p = new ResourceDatabasePopulator(false, false, "UTF-8", r);
            p.setSeparator(";");
            p.execute(dataSource);
            log.info("Đã chạy db/{}/{}", dir, r.getFilename());
        }
    }
}
