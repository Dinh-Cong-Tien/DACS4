package vn.edu.vku.labmaster;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.stereotype.Component;

import java.lang.reflect.Constructor;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Chặn lỗi "No default constructor found" (29/11 – AppPolicyService có 2 constructor, không @Autowired → Server không
 * khởi động được, unit test thường không phát hiện vì không dựng ApplicationContext). Quy tắc của Spring: lớp có nhiều
 * constructor phải có constructor không tham số HOẶC đúng 1 constructor gắn @Autowired. Không cần CSDL.
 */
class BeanConstructorRulesTest {

    @Test
    void everySpringBean_hasAnUnambiguousConstructor() throws Exception {
        ClassPathScanningCandidateComponentProvider scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(Component.class)); // gồm @Service, @RestController, @Configuration…
        List<String> bad = new ArrayList<>();
        int scanned = 0;
        for (BeanDefinition bd : scanner.findCandidateComponents("vn.edu.vku.labmaster")) {
            Class<?> c = Class.forName(bd.getBeanClassName());
            if (c.isInterface() || java.lang.reflect.Modifier.isAbstract(c.getModifiers())) continue;
            scanned++;
            Constructor<?>[] ctors = c.getDeclaredConstructors();
            if (ctors.length <= 1) continue;
            boolean noArg = Arrays.stream(ctors).anyMatch(k -> k.getParameterCount() == 0);
            long autowired = Arrays.stream(ctors).filter(k -> k.isAnnotationPresent(Autowired.class)).count();
            if (!noArg && autowired != 1) bad.add(c.getSimpleName() + " (" + ctors.length + " constructor, @Autowired=" + autowired + ")");
        }
        assertThat(scanned).isGreaterThan(30);
        assertThat(bad).as("Bean có constructor mơ hồ – Spring sẽ không khởi động được").isEmpty();
    }
}
