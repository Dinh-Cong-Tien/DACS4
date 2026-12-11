#!/usr/bin/env python3
"""
MOCK AGENT SIMULATOR FOR HYBRID LABMASTER (protocol v1.1 - docs/01_CUSTOM_TCP_PROTOCOL.md)
Simulates Windows Workstation Agents connecting to the Central Server via the custom TCP protocol.
Useful for testing server concurrency, WebSocket relay, commands, process manager and exam scoring
without a Windows PC.

Examples:
    python mock_agent.py --count 5
    python mock_agent.py --count 50 --server 192.168.1.10
    python mock_agent.py --count 10 --exam            # auto-answer and submit exams
    python mock_agent.py --count 1 --token WRONG      # test handshake rejection
    python mock_agent.py --count 5 --start-id 101     # 2nd simulator alongside another (different MACs)
    python mock_agent.py --discover --count 5         # find the server by UDP discovery (v1.3, docs/04 §1a)
    python mock_agent.py --count 3 --windows-user-prefix sv22it   # windowsUser = sv22it1, sv22it2, ... (v1.6 attendance)

v1.6: sends HANDSHAKE_REQ.windowsUser (attendance), logs START_REMOTE payload ({"showcase":true|false} = Student
Showcase label), logs APP_POLICY (Focus mode) and, for BLACKLIST/WHITELIST, simulates ONE APP_BLOCKED per policy
(first BLACKLIST name, or "game.exe" for WHITELIST).

Screens: if Pillow is installed (pip install pillow) the mock draws a fake desktop and answers
START_REMOTE (SCREEN_FRAME 1280x720, ~5 fps) and START_THUMBNAILS (THUMBNAIL_FRAME, v1.2).
"""

import argparse
import hashlib
import hmac
import secrets
import json
import random
import socket
import struct
import sys
import threading
import time
import io
from datetime import datetime

try:  # optional: fake screens for remote view / monitoring grid
    from PIL import Image, ImageDraw, ImageFont
except ImportError:  # pragma: no cover
    Image = None

MAGIC = 0x4C4D
MAX_PAYLOAD = 8 * 1024 * 1024

OP_PING = 0x0001
OP_PONG = 0x0002
OP_METRICS = 0x0003
OP_HANDSHAKE_REQ = 0x0004
OP_HANDSHAKE_RESP = 0x0005
OP_START_REMOTE = 0x0010
OP_STOP_REMOTE = 0x0011
OP_SCREEN_FRAME = 0x0012
OP_INPUT_EVENT = 0x0013
OP_START_THUMBNAILS = 0x0014
OP_STOP_THUMBNAILS = 0x0015
OP_THUMBNAIL_FRAME = 0x0016
OP_START_EXAM = 0x0020
OP_EXAM_VIOLATION = 0x0021
OP_SUBMIT_EXAM = 0x0022
OP_END_EXAM = 0x0023
OP_EXAM_RESULT = 0x0024
OP_LOCK = 0x0030
OP_UNLOCK = 0x0031
OP_REBOOT = 0x0032
OP_SHUTDOWN = 0x0033
OP_SHOW_MESSAGE = 0x0034
OP_CANCEL_POWER = 0x0035  # v1.7 S->A abort a pending reboot / shutdown
OP_MESSAGE_ACK = 0x0036   # v1.7 A->S the student pressed "Da hieu"
OP_LAUNCH = 0x003A         # v1.19 S->A open a program / web page
OP_LAUNCH_RESULT = 0x003B  # v1.19 A->S result of LAUNCH
OP_FILE_PUSH = 0x003C      # v1.19 S->A a file from the teacher (download over HTTP)
OP_FILE_STATUS = 0x003D    # v1.19 A->S SAVED / FAILED
OP_LOGOFF = 0x003E         # v1.19 S->A log off the Windows session after a countdown
OP_GET_PROCESSES = 0x0040
OP_PROCESS_LIST = 0x0041
OP_KILL_PROCESS = 0x0042
OP_KILL_RESULT = 0x0043
OP_BROADCAST_START = 0x0050
OP_BROADCAST_STOP = 0x0051
OP_APP_POLICY = 0x0060   # v1.6 S->A Focus mode policy
OP_APP_BLOCKED = 0x0061  # v1.6 A->S an app was killed (or kill failed)
OP_SET_TERMS = 0x0070    # v1.7 S->A display words ("moi truong su dung")

DEAD_CONNECTION_SECONDS = 9.0
RECONNECT_DELAY = 3.0
REJECTED_DELAY = 30.0


class ProtocolError(Exception):
    pass


# ---------------------------------------------------------------- fake screen (Pillow)
_FONTS = {}
APPS = [
    ("Visual Studio Code - Main.java", (30, 30, 30), (212, 212, 212)),
    ("Google Chrome - Tai lieu Mang may tinh", (255, 255, 255), (60, 60, 60)),
    ("Microsoft Word - Bao cao DACS4.docx", (255, 255, 255), (40, 40, 40)),
    ("Command Prompt", (12, 12, 12), (200, 200, 200)),
    ("Packet Tracer - Lab 3", (235, 240, 245), (50, 60, 70)),
]
WALLPAPERS = [(32, 72, 120), (40, 96, 80), (88, 60, 120), (120, 72, 40), (50, 50, 60)]


def _font(size):
    if size not in _FONTS:
        try:
            _FONTS[size] = ImageFont.truetype("arial.ttf", size)
        except OSError:
            _FONTS[size] = ImageFont.load_default()
    return _FONTS[size]


def render_screen(agent_id, name, mode):
    """1280x720 fake desktop. mode: normal | locked | exam."""
    w, h = 1280, 720
    now = datetime.now()
    if mode == "locked":
        img = Image.new("RGB", (w, h), (17, 24, 39))
        d = ImageDraw.Draw(img)
        d.text((w // 2, h // 2 - 30), "MAY DA BI KHOA", fill=(248, 250, 252), font=_font(56), anchor="mm")
        d.text((w // 2, h // 2 + 30), "Vui long tap trung nghe giang", fill=(148, 163, 184), font=_font(26), anchor="mm")
        d.text((w // 2, h - 40), now.strftime("%H:%M:%S"), fill=(100, 116, 139), font=_font(22), anchor="mm")
        return img
    if mode == "exam":
        img = Image.new("RGB", (w, h), (248, 250, 252))
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, w, 64), fill=(30, 58, 138))
        d.text((24, 32), "CA THI - " + name, fill="white", font=_font(26), anchor="lm")
        d.text((w - 24, 32), now.strftime("%H:%M:%S"), fill="white", font=_font(26), anchor="rm")
        for i in range(4):
            y = 100 + i * 150
            d.text((60, y), f"Cau {i + 1}. Giao thuc nao hoat dong o tang Transport?", fill=(15, 23, 42), font=_font(24))
            for k, opt in enumerate("ABCD"):
                x = 80 + k * 280
                chosen = (agent_id + i + now.second // 7) % 4 == k
                d.ellipse((x, y + 50, x + 24, y + 74), outline=(30, 58, 138), width=3, fill=(30, 58, 138) if chosen else None)
                d.text((x + 36, y + 62), f"{opt}. Phuong an", fill=(51, 65, 85), font=_font(20), anchor="lm")
        return img
    img = Image.new("RGB", (w, h), WALLPAPERS[agent_id % len(WALLPAPERS)])
    d = ImageDraw.Draw(img)
    title, bg, fg = APPS[(agent_id + now.minute) % len(APPS)]
    off = (now.second % 20) * 2  # the window moves a little so the image changes over time
    x0, y0, x1, y1 = 80 + off, 50, 1180 + off, 640
    light = bg[0] > 128
    d.rectangle((x0, y0, x1, y1), fill=bg, outline=(90, 90, 90))
    d.rectangle((x0, y0, x1, y0 + 36), fill=(225, 228, 232) if light else (50, 50, 55))
    d.text((x0 + 14, y0 + 18), title, fill=(30, 30, 30) if light else (220, 220, 220), font=_font(18), anchor="lm")
    rnd = random.Random(agent_id * 1000 + now.minute)
    for i in range(14):
        ln = rnd.randint(200, 900)
        d.rectangle((x0 + 30, y0 + 60 + i * 38, x0 + 30 + ln, y0 + 74 + i * 38), fill=fg if i % 3 else (86, 156, 214))
    cy = y0 + 60 + (now.second % 14) * 38  # text cursor
    d.rectangle((x0 + 30, cy - 4, x0 + 33, cy + 18), fill=(255, 80, 80))
    d.rectangle((0, h - 40, w, h), fill=(20, 22, 28))
    d.text((16, h - 20), name, fill=(200, 200, 200), font=_font(16), anchor="lm")
    d.text((w - 16, h - 20), now.strftime("%H:%M:%S"), fill=(200, 200, 200), font=_font(16), anchor="rm")
    return img


def to_jpeg(img, width=None, quality=60):
    if width:
        img = img.resize((width, max(1, round(img.height * width / img.width))))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality)
    return buf.getvalue()


def pack_message(opcode: int, payload: bytes = b"") -> bytes:
    return struct.pack(">HHI", MAGIC, opcode, len(payload)) + payload


def recv_exact(sock: socket.socket, n: int) -> bytes:
    """Read exactly n bytes (TCP may return fewer bytes per recv call)."""
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("Server closed the connection")
        buf.extend(chunk)
    return bytes(buf)


def read_packet(sock: socket.socket):
    magic, opcode, length = struct.unpack(">HHI", recv_exact(sock, 8))
    if magic != MAGIC:
        raise ProtocolError(f"Bad magic 0x{magic:04X}")
    if length > MAX_PAYLOAD:
        raise ProtocolError(f"Payload too large: {length}")
    payload = recv_exact(sock, length) if length else b""
    return opcode, payload


class MockAgent:
    def __init__(self, agent_id: int, args, stop_event: threading.Event):
        self.args = args
        self.stop_event = stop_event
        self.mac = f"00:1A:2B:3C:{agent_id // 256:02X}:{agent_id % 256:02X}"
        self.name = f"LAB01-PC{agent_id:02d}"
        self.sock = None
        self.write_lock = threading.Lock()  # Single Writer Law
        self.last_server_packet = 0.0
        self.exam = None  # dict: examId, questions, state (answering|waiting), answers, auto, sent_conn
        self.exam_seen_conn = 0  # conn_id on which START_EXAM/END_EXAM was last received
        self.agent_id = agent_id
        self.locked = False
        self.remote = False
        self.computer_id = None  # v1.19: from HANDSHAKE_RESP (FILE_PUSH download URL)
        self.thumb = None  # {"interval": s, "width": px} while the monitoring grid is open (v1.2)
        self.last_frame = self.last_thumb = 0.0
        self.conn_id = 0  # increments on every accepted handshake (resend SUBMIT at most once per connection)
        prefix = args.windows_user_prefix
        self.windows_user = f"{prefix}{agent_id}"[:100] if prefix else None  # v1.6 attendance
        self.showcase = False  # v1.6: START_REMOTE {"showcase":true} label
        self.policy_key = None  # v1.6: last APP_POLICY simulated (one APP_BLOCKED per policy)

    # ---------- sending ----------
    def send(self, opcode: int, obj=None):
        payload = json.dumps(obj, ensure_ascii=False).encode("utf-8") if obj is not None else b""
        with self.write_lock:
            self.sock.sendall(pack_message(opcode, payload))

    def send_raw(self, opcode: int, payload: bytes):
        with self.write_lock:
            self.sock.sendall(pack_message(opcode, payload))

    def screen_mode(self) -> str:
        if self.exam and self.exam["state"] == "answering":
            return "exam"
        return "locked" if self.locked else "normal"

    def send_screens(self, now: float):
        if Image is None or not (self.remote or self.thumb):
            return
        if self.remote and now - self.last_frame >= 0.2:  # ~5 fps
            self.send_raw(OP_SCREEN_FRAME, to_jpeg(render_screen(self.agent_id, self.name, self.screen_mode()), quality=60))
            self.last_frame = now
        # Đọc 1 lần: luồng đọc có thể gán self.thumb = None (STOP_THUMBNAILS) giữa chừng → 'NoneType' not subscriptable
        thumb = self.thumb
        if thumb and now - self.last_thumb >= thumb["interval"]:
            jpeg = to_jpeg(render_screen(self.agent_id, self.name, self.screen_mode()), thumb["width"], 50)
            if len(jpeg) <= 64 * 1024:
                self.send_raw(OP_THUMBNAIL_FRAME, jpeg)
            self.last_thumb = now

    def log(self, msg: str):
        print(f"[{self.name}] {msg}", flush=True)

    # ---------- main loop ----------
    def run(self):
        while not self.stop_event.is_set():
            delay = RECONNECT_DELAY
            try:
                delay = self.session()
            except Exception as e:  # noqa: BLE001 - simulator keeps running
                self.log(f"Connection error: {e}. Reconnecting in {delay:.0f}s...")
            finally:
                if self.sock:
                    try:
                        self.sock.close()
                    except OSError:
                        pass
                    self.sock = None
            self.stop_event.wait(delay)

    def session(self) -> float:
        self.sock = socket.create_connection((self.args.server, self.args.port), timeout=5)
        self.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)

        req = {
            "macAddress": self.mac,
            "computerName": self.name,
            "secretToken": self.args.token,
            "roomId": self.args.room,
            "agentVersion": "mock-1.6",
            "specs": {"os": "MockOS 11", "cpu": "Mock CPU 4C/8T", "ramGb": 8.0, "diskGb": 256.0},
        }
        if self.windows_user:
            req["windowsUser"] = self.windows_user
        if getattr(self.args, "failsafe_report", False) and not getattr(self, "_failsafe_sent", False):
            # v1.7 (docs/07 §1d): pretend the 15 s fail-safe unlocked this machine while the server was away
            req["failSafe"] = {"at": time.strftime("%Y-%m-%dT%H:%M:%S.000+07:00"), "silenceSeconds": 17.3,
                               "states": ["LOCKED"], "count": 1}
            self._failsafe_sent = True
        self.send(OP_HANDSHAKE_REQ, req)

        self.sock.settimeout(15)  # HANDSHAKE_RESP may wait for the room lock (docs/04 Section 1)
        opcode, payload = read_packet(self.sock)
        if opcode != OP_HANDSHAKE_RESP:
            raise ProtocolError(f"Expected HANDSHAKE_RESP, got 0x{opcode:04X}")
        resp = json.loads(payload or b"{}")
        if not resp.get("accepted"):
            self.log(f"Handshake rejected: {resp.get('reason')}. Retry in {REJECTED_DELAY:.0f}s")
            return REJECTED_DELAY
        self.log(f"Connected, computerId={resp.get('computerId')}")
        self.computer_id = resp.get("computerId")  # v1.19: FILE_PUSH download URL
        if resp.get("terms"):  # v1.7
            t = resp["terms"]
            self.log(f"TERMS {t.get('preset')}: {t.get('manager')} / {t.get('user')}")
        self.last_server_packet = time.monotonic()
        self.conn_id += 1
        self.exam_seen_conn = 0
        self.remote = False  # server re-sends START_REMOTE / START_THUMBNAILS when restoring state
        self.thumb = None
        t = threading.Timer(5.0, self.check_orphan_exam, args=(self.conn_id,))
        t.daemon = True
        t.start()
        if self.exam and self.exam["state"] == "waiting":
            # Submitted earlier but no EXAM_RESULT -> resend once on this connection (docs/04 Section 3)
            self.log("Reconnected with pending submission -> resending SUBMIT_EXAM")
            self.send_submission()

        self.sock.settimeout(None)
        reader = threading.Thread(target=self.reader_loop, daemon=True)
        reader.start()

        last_ping = last_metric = 0.0
        while not self.stop_event.is_set() and reader.is_alive():
            now = time.monotonic()
            if now - last_ping >= 3.0:
                self.send(OP_PING)
                last_ping = now
            if now - last_metric >= 2.0:
                metrics = {
                    "cpu": round(random.uniform(15.0, 75.0), 1),
                    "ram": round(random.uniform(40.0, 80.0), 1),
                    "disk": 45.0,
                }
                # v1.7: while a lecture is requested, report reception quality (METRICS_REPORT.broadcast)
                if getattr(self, "broadcasting", False):
                    if self.args.broadcast_rx == "none":
                        metrics["broadcast"] = {"fps": 0.0, "lossPercent": 0.0, "lastFrameAgeMs": None, "state": "NO_SIGNAL"}
                    else:
                        metrics["broadcast"] = {"fps": round(random.uniform(7.5, 10.0), 1),
                                                "lossPercent": round(random.uniform(0, 3), 1),
                                                "lastFrameAgeMs": random.randint(20, 150), "state": "OK"}
                self.send(OP_METRICS, metrics)
                last_metric = now
            self.send_screens(now)
            if now - self.last_server_packet > DEAD_CONNECTION_SECONDS:
                raise ConnectionError("No packet from server for >9s (dead connection)")
            time.sleep(0.2)
        return RECONNECT_DELAY

    def reader_loop(self):
        try:
            while not self.stop_event.is_set():
                opcode, payload = read_packet(self.sock)
                self.last_server_packet = time.monotonic()
                self.handle(opcode, payload)
        except Exception as e:  # noqa: BLE001
            if not self.stop_event.is_set():
                self.log(f"Reader stopped: {e}")

    def receive_file(self, d):
        """v1.19 FILE_PUSH: really download over HTTP, check sha256 (file content is discarded)."""
        import urllib.request
        import urllib.parse
        tid = d.get("transferId")
        dl = d.get("download") or {}
        try:
            url = (f"http://{self.args.server}:{dl.get('httpPort')}{dl.get('path')}?"
                   + urllib.parse.urlencode({"computerId": self.computer_id, "token": dl.get("token")}))
            with urllib.request.urlopen(url, timeout=30) as r:
                body = r.read()
            if d.get("sha256") and hashlib.sha256(body).hexdigest() != d["sha256"]:
                raise ValueError("sha256 mismatch")
            self.log(f"FILE_PUSH {d.get('fileName')} ({len(body)} B) tu {d.get('from')} -> SAVED")
            self.send(OP_FILE_STATUS, {"transferId": tid, "state": "SAVED", "detail": None,
                                       "path": "C:\\Users\\sv\\Desktop\\TaiLieu\\" + str(d.get("fileName"))})
        except Exception as e:  # noqa: BLE001
            self.log(f"FILE_PUSH {d.get('fileName')} -> FAILED {e}")
            try:
                self.send(OP_FILE_STATUS, {"transferId": tid, "state": "FAILED", "detail": str(e)[:200], "path": None})
            except OSError:
                pass

    # ---------- handlers ----------
    def handle(self, opcode: int, payload: bytes):
        if opcode == OP_PONG:
            return  # 0-byte opcode: any stray payload is ignored (docs/01 Section 2)
        try:
            data = json.loads(payload) if payload else None
        except (ValueError, UnicodeDecodeError):
            self.log(f"WARN malformed JSON for opcode 0x{opcode:04X}, packet skipped")
            return
        if opcode == OP_LOCK:
            self.locked = True
            self.log(f"LOCK_MACHINE {data or ''}")
        elif opcode == OP_UNLOCK:
            self.locked = False
            self.log("UNLOCK_MACHINE")
        elif opcode == OP_SHOW_MESSAGE:
            d = data or {}
            self.log(f"SHOW_MESSAGE tu {d.get('from')}: {d.get('message')} ({d.get('durationSeconds')}s, "
                     f"level={d.get('level', 'INFO')}, id={d.get('messageId')})")
            # v1.7: --ack-messages -> the "student" presses "Da hieu" after 1-3 s
            if self.args.ack_messages and d.get("messageId"):
                mid = d["messageId"]

                def ack():
                    time.sleep(random.uniform(1.0, 3.0))
                    try:
                        self.send(OP_MESSAGE_ACK, {"messageId": mid})
                        self.log(f"MESSAGE_ACK {mid}")
                    except OSError:
                        pass
                threading.Thread(target=ack, daemon=True).start()
        elif opcode in (OP_REBOOT, OP_SHUTDOWN):
            what = "REBOOT" if opcode == OP_REBOOT else "SHUTDOWN"
            self.log(f"{what} countdown {data or '(5 s default)'} (ignored by mock)")
        elif opcode == OP_CANCEL_POWER:
            self.log("CANCEL_POWER (shutdown /a)")
        elif opcode == OP_LOGOFF:
            self.log(f"LOGOFF countdown {data or ''} (ignored by mock)")
        elif opcode == OP_LAUNCH:
            # v1.19: "fail:" anywhere in the target -> simulate "program not found"
            d = data or {}
            ok = "fail:" not in str(d.get("target", ""))
            self.log(f"LAUNCH {d.get('kind')} {d.get('target')} {d.get('arguments') or ''} tu {d.get('from')} -> {'OK' if ok else 'FAIL'}")
            self.send(OP_LAUNCH_RESULT, {"launchId": d.get("launchId"), "ok": ok,
                                         "error": None if ok else "Không tìm thấy chương trình / đường dẫn trên máy này"})
        elif opcode == OP_FILE_PUSH:
            threading.Thread(target=self.receive_file, args=(data or {},), daemon=True).start()
        elif opcode == OP_START_REMOTE:
            # v1.6: optional {"showcase": bool}; empty/invalid payload = normal label. Repeated START_REMOTE only updates the label.
            showcase = isinstance(data, dict) and data.get("showcase") is True
            hint = "" if Image else " (pip install pillow to send frames)"
            label = "dang duoc chieu cho ca lop" if showcase else "giao vien dang xem"
            if self.remote:
                self.log(f"START_REMOTE payload={data} (already streaming -> label only: {label})")
            else:
                self.log(f"START_REMOTE payload={data} label: {label}{hint}")
            self.remote = True
            self.showcase = showcase
        elif opcode == OP_STOP_REMOTE:
            self.remote = False
            self.showcase = False
            self.log("STOP_REMOTE")
        elif opcode == OP_APP_POLICY:
            self.on_app_policy(data if isinstance(data, dict) else {})
        elif opcode == OP_START_THUMBNAILS:
            p = data or {}
            interval = min(10000, max(1000, int(p.get("intervalMs", 2000)))) / 1000.0
            width = min(480, max(160, int(p.get("width", 320))))
            if self.thumb is None:
                hint = "" if Image else " (pip install pillow to send images)"
                self.log(f"START_THUMBNAILS every {interval:.0f}s, width {width}px{hint}")
            self.thumb = {"interval": interval, "width": width}
            self.last_thumb = 0.0
        elif opcode == OP_STOP_THUMBNAILS:
            self.thumb = None
            self.log("STOP_THUMBNAILS")
        elif opcode == OP_INPUT_EVENT:
            # v1.7: log only the "type text" events (mouse moves would flood the log)
            if isinstance(data, dict) and data.get("type") == "text":
                self.log(f"INPUT_TEXT {data.get('text')!r}")
            elif isinstance(data, dict) and data.get("action") == "down":
                # clicks / key presses only (moves would flood the log) – lets tests prove remote input arrives
                if data.get("type") == "mouse":
                    self.log(f"INPUT_MOUSE down btn={data.get('btn')} x={data.get('x')} y={data.get('y')}")
                elif data.get("type") == "key":
                    self.log(f"INPUT_KEY down {data.get('code')}")
        elif opcode == OP_GET_PROCESSES:
            self.send(OP_PROCESS_LIST, {
                "requestId": data["requestId"],
                "processes": [
                    # v1.7: cpuPercent / windowTitle / isProtected
                    {"pid": 1042, "processName": "chrome.exe", "memoryMb": 420.5,
                     "cpuPercent": round(random.uniform(2, 18), 1), "windowTitle": "Tai lieu Mang may tinh - Google Chrome", "isProtected": False},
                    {"pid": 8920, "processName": "Code.exe", "memoryMb": 250.0,
                     "cpuPercent": round(random.uniform(0, 6), 1), "windowTitle": "main.py - Visual Studio Code", "isProtected": False},
                    {"pid": 2210, "processName": "explorer.exe", "memoryMb": 96.4,
                     "cpuPercent": 0.4, "windowTitle": None, "isProtected": True},
                    {"pid": 5550, "processName": "miner.exe", "memoryMb": 8.1,
                     "cpuPercent": round(random.uniform(35, 60), 1), "windowTitle": None, "isProtected": False},
                    {"pid": 4321, "processName": "notepad.exe", "memoryMb": 12.3,
                     "cpuPercent": 0.0, "windowTitle": "bai_tap.txt - Notepad", "isProtected": False},
                ],
            })
        elif opcode == OP_KILL_PROCESS:
            ok = data["pid"] in (1042, 8920, 4321, 5550)
            self.send(OP_KILL_RESULT, {"requestId": data["requestId"], "pid": data["pid"],
                                       "success": ok, "message": "OK" if ok else
                                       ("PROTECTED_PROCESS" if data["pid"] == 2210 else "NOT_FOUND")})
        elif opcode == OP_START_EXAM:
            self.exam_seen_conn = self.conn_id
            if self.exam and self.exam["examId"] != data["examId"]:
                self.log(f"Dropping old exam session #{self.exam['examId']} (new exam started)")
                self.exam = None
            if "correctAnswer" in payload.decode("utf-8"):
                self.log("!!! ZERO-KNOWLEDGE VIOLATION: START_EXAM contains correctAnswer !!!")
            remaining = data.get("remainingSeconds")
            same = self.exam is not None and self.exam["examId"] == data["examId"]
            self.log(f"START_EXAM #{data['examId']} ({len(data['questions'])} questions, {remaining}s left)")
            if not same:
                if remaining == 0:
                    self.log("remainingSeconds = 0 and no session -> ignored (docs/01 0x0020)")
                    return
                self.exam = {"examId": data["examId"], "questions": data["questions"], "state": "answering",
                             "answers": None, "auto": False, "sent_conn": 0}
            if self.exam["state"] == "waiting":
                if self.exam["sent_conn"] != self.conn_id:
                    self.send_submission()
            elif remaining == 0:
                self.submit_exam(True)
            elif self.args.exam:
                exam_id = self.exam["examId"]
                t = threading.Timer(random.uniform(2, 10), self.submit_exam, args=(False, exam_id))
                t.daemon = True
                t.start()
        elif opcode == OP_END_EXAM:
            self.exam_seen_conn = self.conn_id
            self.log("END_EXAM")
            if self.exam and self.exam["examId"] == data.get("examId"):
                if self.exam["state"] == "answering":
                    self.submit_exam(True)
                elif self.exam["sent_conn"] != self.conn_id:
                    self.send_submission()
        elif opcode == OP_EXAM_RESULT:
            if self.exam and self.exam["examId"] == data.get("examId"):
                self.log(f"EXAM_RESULT {data}")
                self.exam = None
            else:
                self.log(f"EXAM_RESULT for finished session ignored: {data}")
        elif opcode == OP_BROADCAST_START:
            self.broadcasting = True
            self.log(f"BROADCAST_START {data}")
        elif opcode == OP_SET_TERMS:
            d = data or {}
            self.log(f"SET_TERMS {d.get('preset')}: {d.get('manager')} / {d.get('user')} / {d.get('session')} / {d.get('exam')}")
        elif opcode == OP_BROADCAST_STOP:
            self.broadcasting = False
            self.log("BROADCAST_STOP")
        else:
            self.log(f"Unknown opcode 0x{opcode:04X} ignored")

    def on_app_policy(self, p: dict):
        """v1.6 APP_POLICY: log; for BLACKLIST/WHITELIST simulate ONE APP_BLOCKED per distinct policy."""
        mode = p.get("mode")
        procs = [x for x in (p.get("processes") or []) if isinstance(x, str)]
        self.log(f"APP_POLICY mode={mode} processes={procs} message={p.get('message')!r}")
        if mode not in ("BLACKLIST", "WHITELIST"):
            self.policy_key = None
            return
        key = (mode, tuple(procs))
        if key == self.policy_key:
            return
        self.policy_key = key
        if mode == "BLACKLIST":
            if not procs:
                return
            name = procs[0]
        else:
            name = "game.exe"
            if name in procs:
                return
        title = {"zalo.exe": "Zalo", "game.exe": "Super Game"}.get(name, name[:-4].capitalize())

        def report():
            if self.sock is None:
                return
            try:
                self.send(OP_APP_BLOCKED, {"processName": name, "windowTitle": title, "action": "KILLED", "error": None,
                                           "timestamp": datetime.now().replace(microsecond=0).isoformat()})
                self.log(f"APP_BLOCKED sent: {name} (KILLED)")
            except OSError as e:
                self.log(f"APP_BLOCKED send failed: {e}")

        t = threading.Timer(1.0, report)
        t.daemon = True
        t.start()

    def check_orphan_exam(self, conn_id: int):
        """docs/01 0x0020: 5s after handshake with no START_EXAM/END_EXAM for the held session -> submit silently."""
        if conn_id != self.conn_id or self.exam is None or self.exam_seen_conn == conn_id:
            return
        self.log(f"Orphan exam session #{self.exam['examId']} (no START/END_EXAM in 5s) -> silent submit")
        if self.exam["state"] == "answering":
            self.submit_exam(True)
        elif self.exam["sent_conn"] != self.conn_id:
            self.send_submission()

    def submit_exam(self, auto: bool, exam_id=None):
        exam = self.exam
        if not exam or exam["state"] != "answering":
            return
        if exam_id is not None and exam["examId"] != exam_id:
            return  # timer from an older exam
        answers = []
        for q in exam["questions"]:
            letters = [opt.strip()[0] for opt in q["options"]]
            answers.append({"questionId": q["id"], "selected": random.choice(letters)})
        exam["answers"] = answers
        exam["auto"] = auto
        exam["state"] = "waiting"  # kept until EXAM_RESULT; resent on reconnect
        self.send_submission()

    def send_submission(self):
        exam = self.exam
        if not exam or exam["state"] != "waiting" or self.sock is None:
            return
        try:
            self.send(OP_SUBMIT_EXAM, {
                "examId": exam["examId"],
                "studentCode": f"MOCK{self.name[-2:]}",
                "studentName": f"Thí sinh {self.name}",
                "autoSubmitted": exam["auto"],
                "answers": exam["answers"],
            })
            exam["sent_conn"] = self.conn_id
            self.log(f"SUBMIT_EXAM sent (auto={exam['auto']})")
        except OSError as e:
            self.log(f"Submit failed: {e} (will resend after reconnect)")


def discover_server(token, discovery_port=8889, timeout=6.0, interval=2.0):
    """v1.3 UDP discovery (same datagram as the C# agent): returns (ip, tcpPort) or None.
    Sends LM_DISCOVER to broadcast + loopback, accepts the first LM_SERVER whose HMAC proof verifies."""
    nonce = secrets.token_hex(16)
    request = json.dumps({"type": "LM_DISCOVER", "v": 1, "nonce": nonce}, separators=(",", ":")).encode()
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    sock.bind(("0.0.0.0", 0))
    sock.settimeout(0.5)
    deadline = time.monotonic() + timeout
    next_send = 0.0
    try:
        while time.monotonic() < deadline:
            if time.monotonic() >= next_send:
                next_send = time.monotonic() + interval
                for target in ("255.255.255.255", "127.0.0.1"):
                    try:
                        sock.sendto(request, (target, discovery_port))
                    except OSError:
                        pass
            try:
                data, (ip, _) = sock.recvfrom(2048)
            except (socket.timeout, ConnectionResetError):
                continue
            except OSError:
                continue  # e.g. WSAEMSGSIZE (oversized datagram) on Windows: keep listening like the C# agent
            if len(data) > 1024:
                continue
            try:
                reply = json.loads(data.decode("utf-8"))
                if reply.get("type") != "LM_SERVER" or reply.get("v") != 1 or reply.get("nonce") != nonce:
                    continue
                port = reply.get("tcpPort")
                # same rule as the agent: tcpPort must be a JSON integer 1-65535 (bool is an int subclass in Python)
                if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
                    continue
                expected = hmac.new(token.encode("utf-8"), f"{nonce}|{port}".encode("utf-8"), hashlib.sha256).hexdigest()
                if not hmac.compare_digest(expected, str(reply.get("proof", "")).lower()):
                    print(f"[discover] ignored reply from {ip}: bad proof (rogue server / different secret)")
                    continue
            except (ValueError, KeyError, TypeError, AttributeError):
                continue
            print(f"[discover] server '{reply.get('serverName')}' at {ip}:{port} (proof OK)")
            return ip, port
    finally:
        sock.close()
    return None


def main():
    # Windows: stdout bị pipe dùng cp1252 → print tiếng Việt ("Tập trung") ném UnicodeEncodeError và làm chết reader thread
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Mock Agent Simulator for DACS4 LabMaster (protocol v1.1)")
    parser.add_argument("--count", type=int, default=5, help="Number of simulated agents (default: 5)")
    parser.add_argument("--server", type=str, default="127.0.0.1", help="Central Server IP")
    parser.add_argument("--port", type=int, default=8888, help="Central Server TCP port")
    parser.add_argument("--token", type=str, default="VKU_DACS4_LABMASTER_SECRET_2026", help="Handshake secret token")
    parser.add_argument("--room", type=int, default=1, help="Room id sent in handshake")
    parser.add_argument("--exam", action="store_true", help="Auto-answer and submit exams")
    parser.add_argument("--start-id", type=int, default=1,
                        help="First agent number (MAC/name). Use e.g. 101 to run a 2nd simulator alongside without clashing MACs")
    parser.add_argument("--discover", action="store_true",
                        help="Find the server by UDP discovery (port --discovery-port) instead of --server/--port")
    parser.add_argument("--discovery-port", type=int, default=8889, help="Server UDP discovery port (default 8889)")
    parser.add_argument("--windows-user-prefix", type=str, default="sv",
                        help="v1.6: HANDSHAKE_REQ.windowsUser = <prefix><agent number> (default 'sv' -> sv1, sv2...; '' = omit field)")
    parser.add_argument("--broadcast-rx", choices=["ok", "none"], default="ok",
                        help="v1.7: reception quality reported while a lecture is shown (none = NO_SIGNAL, e.g. multicast blocked)")
    parser.add_argument("--ack-messages", action="store_true",
                        help="v1.7: answer every SHOW_MESSAGE that has a messageId with MESSAGE_ACK after 1-3 s")
    parser.add_argument("--failsafe-report", action="store_true",
                        help="v1.7: first HANDSHAKE_REQ carries a failSafe report (docs/07 §1d)")
    args = parser.parse_args()

    if args.discover:
        found = None
        while found is None:
            found = discover_server(args.token, args.discovery_port)
            if found is None:
                print(f"[discover] no server answered on UDP {args.discovery_port}; retrying...")
        args.server, args.port = found

    print(f"=== Spawning {args.count} Mock Agents targeting {args.server}:{args.port} ===")
    stop_event = threading.Event()
    for i in range(args.start_id, args.start_id + args.count):
        threading.Thread(target=MockAgent(i, args, stop_event).run, daemon=True).start()
        time.sleep(0.05)

    try:
        while True:
            time.sleep(1.0)
    except KeyboardInterrupt:
        print("\nStopping all mock agents...")
        stop_event.set()


if __name__ == "__main__":
    main()
