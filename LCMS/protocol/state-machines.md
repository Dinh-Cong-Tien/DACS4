# State machines

## Agent lifecycle
```
STARTING → CONNECTING → AUTHENTICATING → REGISTERING → READY → RUNNING
                 ↑                                              │
                 └──── RECONNECTING ←──── ERROR ←───────────────┘
```
Backoff reconnect: 1s, 2s, 4s, 8s, 16s, tối đa 30s (kèm jitter).

## Device status (server)
```
OFFLINE → CONNECTING → ONLINE → TIMEOUT → OFFLINE
```
`TIMEOUT` khi quá `heartbeat.timeout.seconds` không có heartbeat; sau đó chuyển `OFFLINE` và đóng connection.

## Lockdown
```
UNLOCKED → LOCKED → UNLOCKED
```
Fail-safe: Agent tự về UNLOCKED nếu mất Server quá `failsafeSeconds` hoặc LOCKED quá `maxLockMinutes`.

## Session (view / control / broadcast)
```
ACTIVE → ENDED | FAILED
```
