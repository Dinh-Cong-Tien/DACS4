package com.lcms.server.api.setup;

import com.lcms.server.lan.UdpDiscoveryServer;
import jakarta.servlet.http.HttpServletRequest;
import java.io.File;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ResponseBody;

@Controller
public class WebSetupController {

    private static final String SETUP_HTML = """
            <!DOCTYPE html>
            <html lang="vi">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Cài Đặt Máy Con - LCMS Phòng Máy</title>
                <style>
                    :root {
                        --bg: #0f172a;
                        --card: #1e293b;
                        --accent: #2563eb;
                        --accent-hover: #1d4ed8;
                        --text: #f8fafc;
                        --muted: #94a3b8;
                        --border: #334155;
                        --ok: #10b981;
                    }
                    * { box-sizing: border-box; margin: 0; padding: 0; }
                    body {
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                        background: var(--bg);
                        color: var(--text);
                        min-height: 100vh;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        padding: 20px;
                    }
                    .container {
                        max-width: 640px;
                        width: 100%;
                        background: var(--card);
                        border: 1px solid var(--border);
                        border-radius: 20px;
                        padding: 36px 32px;
                        box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
                    }
                    .badge {
                        display: inline-flex;
                        align-items: center;
                        gap: 6px;
                        background: rgba(16, 185, 129, 0.15);
                        color: var(--ok);
                        font-size: 13px;
                        font-weight: 600;
                        padding: 4px 12px;
                        border-radius: 999px;
                        margin-bottom: 16px;
                    }
                    .badge-dot {
                        width: 8px;
                        height: 8px;
                        background: var(--ok);
                        border-radius: 50%;
                        display: inline-block;
                    }
                    h1 { font-size: 24px; font-weight: 800; margin-bottom: 8px; letter-spacing: -0.5px; }
                    p.desc { color: var(--muted); font-size: 14px; line-height: 1.6; margin-bottom: 24px; }
                    .info-box {
                        background: rgba(15, 23, 42, 0.6);
                        border: 1px solid var(--border);
                        border-radius: 12px;
                        padding: 14px 18px;
                        margin-bottom: 24px;
                        font-size: 13px;
                    }
                    .info-row { display: flex; justify-content: space-between; margin-bottom: 6px; }
                    .info-row:last-child { margin-bottom: 0; }
                    .info-label { color: var(--muted); }
                    .info-val { font-weight: 600; color: #38bdf8; font-family: monospace; }
                    .btn-group { display: flex; flex-direction: column; gap: 12px; margin-bottom: 28px; }
                    .btn {
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        gap: 10px;
                        padding: 14px 20px;
                        border-radius: 12px;
                        font-size: 15px;
                        font-weight: 600;
                        text-decoration: none;
                        transition: all 0.2s ease;
                        cursor: pointer;
                        border: none;
                    }
                    .btn-primary { background: var(--accent); color: white; box-shadow: 0 4px 14px rgba(37, 99, 235, 0.35); }
                    .btn-primary:hover { background: var(--accent-hover); transform: translateY(-1px); }
                    .btn-secondary { background: var(--border); color: var(--text); }
                    .btn-secondary:hover { background: #475569; }
                    .steps { border-top: 1px solid var(--border); padding-top: 20px; }
                    .steps-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); margin-bottom: 12px; }
                    ol { padding-left: 20px; color: var(--muted); font-size: 13px; line-height: 1.8; }
                    ol li strong { color: var(--text); }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="badge"><span class="badge-dot"></span> MÁY CHỦ SẴN SÀNG KẾT NỐI</div>
                    <h1>Cài Đặt Máy Trạm LCMS</h1>
                    <p class="desc">Tự động kết nối máy tính sinh viên vào hệ thống phòng máy của Giáo viên qua mạng LAN nội bộ (Zero-Config).</p>
                    
                    <div class="info-box">
                        <div class="info-row"><span class="info-label">Địa chỉ IP Máy Chủ:</span><span class="info-val">{{SERVER_IP}}</span></div>
                        <div class="info-row"><span class="info-label">Cổng TCP / UDP:</span><span class="info-val">9090 / 9091</span></div>
                        <div class="info-row"><span class="info-label">Chế độ kết nối:</span><span class="info-val">UDP Auto-Discovery (Plug & Play)</span></div>
                    </div>

                    <div class="btn-group">
                        <a href="/download/CAI_DAT_MAY_CON_1_CLICK.bat" class="btn btn-primary" download>
                            ⚡ Tải Bộ Cài Đặt 1-Click (.bat)
                        </a>
                        <a href="/download/lcms-agent.jar" class="btn btn-secondary" download>
                            📦 Tải File Chương Trình Agent (.jar)
                        </a>
                    </div>

                    <div class="steps">
                        <div class="steps-title">Hướng dẫn cài đặt nhanh 3 bước</div>
                        <ol>
                            <li>Bấm <strong>Tải Bộ Cài Đặt 1-Click (.bat)</strong> ở trên về máy tính.</li>
                            <li>Nhấp đúp chuột để chạy file vừa tải (Chọn <em>Yes</em> nếu Windows hỏi quyền Administrator).</li>
                            <li><strong>Xong!</strong> Máy sẽ tự động kết nối và hiện lên màn hình Giáo viên ngay lập tức.</li>
                        </ol>
                    </div>
                </div>
            </body>
            </html>
            """;

    @GetMapping(value = "/setup", produces = MediaType.TEXT_HTML_VALUE)
    @ResponseBody
    public String setupPage(HttpServletRequest request) {
        String serverIp = UdpDiscoveryServer.resolveLocalIp(null);
        return SETUP_HTML.replace("{{SERVER_IP}}", serverIp);
    }

    @GetMapping("/download/CAI_DAT_MAY_CON_1_CLICK.bat")
    public ResponseEntity<Resource> downloadInstaller() {
        File file = new File("CAI_DAT_MAY_CON_1_CLICK.bat");
        if (!file.exists()) file = new File("../CAI_DAT_MAY_CON_1_CLICK.bat");
        if (!file.exists()) return ResponseEntity.notFound().build();

        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"CAI_DAT_MAY_CON_1_CLICK.bat\"")
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .body(new FileSystemResource(file));
    }

    @GetMapping("/download/lcms-agent.jar")
    public ResponseEntity<Resource> downloadAgentJar() {
        File file = new File("Client_Agent/target/lcms-agent.jar");
        if (!file.exists()) file = new File("../Client_Agent/target/lcms-agent.jar");
        if (!file.exists()) file = new File("C:/ProgramData/LCMS/lcms-agent.jar");
        if (!file.exists()) return ResponseEntity.notFound().build();

        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"lcms-agent.jar\"")
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .body(new FileSystemResource(file));
    }
}
