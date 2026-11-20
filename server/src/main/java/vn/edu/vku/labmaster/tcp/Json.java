package vn.edu.vku.labmaster.tcp;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;

import java.io.IOException;
import java.io.UncheckedIOException;

/** ObjectMapper dùng chung cho payload TCP (UTF-8, camelCase). */
public final class Json {

    public static final ObjectMapper MAPPER = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    private Json() {}

    public static byte[] bytes(Object value) {
        try {
            return MAPPER.writeValueAsBytes(value);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** Payload rỗng hoặc sai cú pháp → ném IOException (handler log WARN và bỏ qua gói). */
    public static JsonNode parse(byte[] payload) throws IOException {
        if (payload == null || payload.length == 0) {
            throw new IOException("Payload JSON rỗng");
        }
        JsonNode node = MAPPER.readTree(payload);
        if (node == null || !node.isObject()) {
            throw new IOException("Payload không phải JSON object");
        }
        return node;
    }
}
