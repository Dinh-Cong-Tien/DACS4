package com.lcms.server.tcp.connection;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** Đọc từng dòng UTF-8 với giới hạn kích thước (chống client gửi dòng vô hạn làm tràn bộ nhớ). */
public final class BoundedLineReader {
    private final InputStream in;
    private final int maxBytes;

    public BoundedLineReader(InputStream in, int maxBytes) {
        this.in = new BufferedInputStream(in, 1 << 16);
        this.maxBytes = maxBytes;
    }

    /** @return dòng (không gồm \n), hoặc null khi kết thúc luồng. */
    public String readLine() throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream(512);
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') return buf.toString(StandardCharsets.UTF_8).replace("\r", "");
            if (buf.size() >= maxBytes) throw new IOException("Message vượt quá giới hạn " + maxBytes + " bytes");
            buf.write(b);
        }
        return buf.size() == 0 ? null : buf.toString(StandardCharsets.UTF_8);
    }
}
