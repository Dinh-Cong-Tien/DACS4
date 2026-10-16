package com.lcms.agent.config;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/** Bộ đọc YAML tối giản: chỉ hỗ trợ "section:" và "  key: value" (một cấp lồng). Không cần thư viện ngoài. */
final class SimpleYaml {
    private SimpleYaml() {}

    static Map<String, String> parse(InputStream in) throws IOException {
        Map<String, String> out = new LinkedHashMap<>();
        String section = "";
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) {
                int hash = line.indexOf('#');
                if (hash >= 0) line = line.substring(0, hash);
                if (line.isBlank()) continue;
                boolean indented = Character.isWhitespace(line.charAt(0));
                String t = line.trim();
                int colon = t.indexOf(':');
                if (colon < 0) continue;
                String key = t.substring(0, colon).trim();
                String val = t.substring(colon + 1).trim();
                if (!indented && val.isEmpty()) { section = key; continue; }
                if (val.length() >= 2 && val.startsWith("\"") && val.endsWith("\"")) val = val.substring(1, val.length() - 1);
                out.put(indented && !section.isEmpty() ? section + "." + key : key, val);
            }
        }
        return out;
    }
}
