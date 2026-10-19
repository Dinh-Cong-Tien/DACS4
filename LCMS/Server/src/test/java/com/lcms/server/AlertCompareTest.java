package com.lcms.server.alert;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class AlertCompareTest {
    @Test
    void operatorsBehave() {
        assertTrue(AlertEngine.compare(91, ">", 90));
        assertFalse(AlertEngine.compare(90, ">", 90));
        assertTrue(AlertEngine.compare(90, ">=", 90));
        assertTrue(AlertEngine.compare(10, "<", 20));
        assertFalse(AlertEngine.compare(10, "??", 20));
    }
}
