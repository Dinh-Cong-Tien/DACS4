package vn.edu.vku.labmaster.tcp;

import java.io.IOException;

/** Khung gói sai (Magic sai, Length vượt giới hạn) → đóng kết nối. */
public class ProtocolException extends IOException {
    public ProtocolException(String message) {
        super(message);
    }
}
