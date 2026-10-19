# Message types

Hướng: `A→S` Agent gửi Server, `S→A` Server gửi Agent.

## Kết nối & xác thực
| Type | Hướng | Payload |
|---|---|---|
| `HELLO` | A→S | `{agentVersion, agentId}` |
| `HELLO` | S→A | `{serverVersion, nonce}` |
| `AUTH` | A→S | `{agentId, proof}` |
| `AUTH_RESPONSE` | S→A | `{success, message, heartbeatSeconds, metricSeconds, processSeconds, failsafeSeconds, maxLockMinutes}` |
| `REGISTER` | A→S | `{hostname, ipAddress, macAddress, os, architecture, agentVersion, uptimeSeconds}` |
| `HEARTBEAT` | A→S | `{state, locked}`; Server trả `ACK` |
| `DISCONNECT` | cả hai | `{reason}` |
| `ERROR` | cả hai | `{code, message}` |

## Giám sát
| Type | Hướng | Payload |
|---|---|---|
| `SYSTEM_INFO` | A→S | như `REGISTER` + `cpuCores`, `totalMemory`, `totalDisk` |
| `METRIC` | A→S | `{cpuUsage, memoryUsage, memoryTotal, memoryUsed, diskUsage, diskTotal, diskUsed, networkUpload, networkDownload, uptimeSeconds}` |
| `PROCESS_LIST` | A→S | `{processes:[{name, pid, cpuUsage, memoryUsage, startTime}]}` |

## Màn hình
| Type | Hướng | Payload |
|---|---|---|
| `VIEW_SCREEN` | S→A | `{mode:"GRID"\|"FOCUS", fps, width, quality}` (gửi lại để đổi tham số) |
| `STOP_VIEW` | S→A | `{}` |
| `SCREEN_FRAME` | A→S | `{mode, width, height, seq, format:"jpeg", data}` |

## Điều khiển từ xa (chỉ ADMIN)
| Type | Hướng | Payload |
|---|---|---|
| `CONTROL_REQUEST` | S→A | `{action:"START"\|"STOP"}` |
| `MOUSE_EVENT` | S→A | `{action:"move"\|"down"\|"up"\|"click"\|"dblclick"\|"wheel", x, y, button, delta}` |
| `KEYBOARD_EVENT` | S→A | `{action:"down"\|"up", keyCode}` |

## Lockdown (chỉ ADMIN)
| Type | Hướng | Payload |
|---|---|---|
| `LOCK` | S→A | `{message}` |
| `UNLOCK` | S→A | `{}` |
| `LOCK_ALL`, `UNLOCK_ALL` | (dành riêng) | Là thao tác nhóm ở tầng Server; Server tách thành `LOCK`/`UNLOCK` cho từng máy mục tiêu, cùng một `groupId` |

## Broadcast
| Type | Hướng | Payload |
|---|---|---|
| `BROADCAST_START` | S→A | `{title}` |
| `BROADCAST_FRAME` | S→A | `{width, height, data}` (không ACK, tần suất cao) |
| `BROADCAST_STOP` | S→A | `{}` |

## Phản hồi
| Type | Hướng | Payload |
|---|---|---|
| `ACK` | A→S | `{status:"RECEIVED"\|"EXECUTING"\|"SUCCESS"\|"FAILED", message, errorCode}` + `commandId` |
| `ACK` | S→A | `{}` — trả lời `REGISTER` / `HEARTBEAT` |

Các message tần suất cao (`MOUSE_EVENT`, `KEYBOARD_EVENT`, `BROADCAST_FRAME`, `SCREEN_FRAME`) không có ACK.
