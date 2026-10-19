#!/usr/bin/env python3
"""Mock Central Server (chỉ để test Agent độc lập, không cần backend/PostgreSQL).
Dùng: python3 mock_server.py [port]  — kiểm tra handshake, METRIC, PROCESS_LIST, LOCK/UNLOCK, VIEW_SCREEN."""
import hashlib, hmac, json, socket, sys, threading, time, uuid, datetime

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 9090
SECRET = "lcms-secret-PC-01"
CRED = hashlib.sha256(SECRET.encode()).hexdigest()

def now(): return datetime.datetime.now(datetime.timezone.utc).isoformat()
def msg(t, cid=None, payload=None):
    return (json.dumps({"type": t, "messageId": str(uuid.uuid4()), "timestamp": now(), "deviceId": "SERVER",
                        "commandId": cid, "payload": payload or {}}) + "\n").encode()

def handle(c):
    f = c.makefile("rb")
    seen = {}
    def rd():
        line = f.readline()
        return json.loads(line) if line else None
    hello = rd(); assert hello["type"] == "HELLO", hello
    nonce = uuid.uuid4().hex
    c.sendall(msg("HELLO", payload={"serverVersion": "mock", "nonce": nonce}))
    auth = rd(); assert auth["type"] == "AUTH"
    expect = hmac.new(CRED.encode(), nonce.encode(), hashlib.sha256).hexdigest()
    ok = hmac.compare_digest(expect, auth["payload"]["proof"])
    c.sendall(msg("AUTH_RESPONSE", payload={"success": ok, "message": "ok" if ok else "bad proof", "heartbeatSeconds": 1,
              "metricSeconds": 1, "processSeconds": 2, "failsafeSeconds": 10, "maxLockMinutes": 5}))
    print("AUTH", "OK" if ok else "FAIL")
    if not ok: return
    reg = rd(); assert reg["type"] == "REGISTER"; print("REGISTER", reg["payload"]["hostname"], reg["payload"]["os"])
    c.sendall(msg("ACK"))
    sent = {"LOCK": False, "UNLOCK": False, "VIEW": False}
    t0 = time.time()
    while time.time() - t0 < 8:
        m = rd()
        if m is None: break
        t = m["type"]; seen[t] = seen.get(t, 0) + 1
        if t == "HEARTBEAT": c.sendall(msg("ACK"))
        if t == "ACK": print("CMD ACK", m["commandId"], m["payload"]["status"], m["payload"].get("message"), m["payload"].get("errorCode"))
        if t == "METRIC" and seen[t] == 1: print("METRIC", {k: m["payload"][k] for k in ("cpuUsage", "memoryUsage", "diskUsage")})
        if t == "PROCESS_LIST" and seen[t] == 1: print("PROCESS_LIST", len(m["payload"]["processes"]), "process")
        if time.time() - t0 > 2 and not sent["LOCK"]: sent["LOCK"] = True; c.sendall(msg("LOCK", "cmd-lock", {"message": "test"}))
        if time.time() - t0 > 3.5 and not sent["UNLOCK"]: sent["UNLOCK"] = True; c.sendall(msg("UNLOCK", "cmd-unlock"))
        if time.time() - t0 > 4.5 and not sent["VIEW"]: sent["VIEW"] = True; c.sendall(msg("VIEW_SCREEN", "cmd-view", {"mode": "GRID", "fps": 1, "width": 320}))
    print("SEEN", seen)

srv = socket.socket(); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("127.0.0.1", PORT)); srv.listen(5); print("mock server on", PORT, flush=True)
while True:
    c, _ = srv.accept()
    threading.Thread(target=lambda: (handle(c), c.close()), daemon=True).start()
