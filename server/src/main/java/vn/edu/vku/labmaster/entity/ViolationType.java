package vn.edu.vku.labmaster.entity;

/**
 * v1.8.9: TOOL_BLOCKED – Agent tắt (hoặc không tắt được) công cụ / tiến trình trong giờ thi (docs/01 0x0022).
 * v1.12: USB_DEVICE – cắm ổ nhớ / điện thoại / USB mạng trong giờ thi.
 */
public enum ViolationType { VM_DETECTED, MULTI_MONITOR, FOCUS_LOST, AGENT_DISCONNECTED, TOOL_BLOCKED, USB_DEVICE }
