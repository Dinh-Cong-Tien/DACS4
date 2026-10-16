# LCMS Protocol — Server ↔ Agent

Đây là **nguồn duy nhất** của message contract giữa Central Server (`backend/`) và Agent (`agent/`).
Cả hai bên chỉ *triển khai* encode/decode theo tài liệu này; không có bản protocol riêng nào khác.

| File | Nội dung |
|---|---|
| `message-format.md` | Khung message, framing TCP, mã hóa |
| `message-types.md` | Toàn bộ message type + payload |
| `command-lifecycle.md` | Vòng đời command, group command, timeout |
| `state-machines.md` | State machine của Agent, Device, Command, Session |
| `schemas/` | JSON Schema cho command / response / event |

Transport: **TCP**, Agent chủ động kết nối tới Server (mặc định cổng `9090`).
