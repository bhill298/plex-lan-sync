"""Local playback rooms for Plex Web. Run behind the matching nginx location."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import secrets
import threading
import time

ORIGIN = "https://plex.example.com"
MAX_VIEWERS = 8
PEER_TIMEOUT = 60 * 60
ROOM_LIFETIME = 24 * 60 * 60
ROOMS = {}
LOCK = threading.Lock()


def seconds(value):
    if type(value) not in (int, float) or not 0 <= value <= 604800 or not math.isfinite(value):
        raise ValueError
    return value


def cleanup(now):
    for code, room in list(ROOMS.items()):
        for key, last in list(room["peers"].items()):
            if now - last >= PEER_TIMEOUT:
                del room["peers"][key]
        if not room["peers"] or now - room["created"] >= ROOM_LIFETIME:
            del ROOMS[code]


def update(data, now):
    cleanup(now)
    op = data.get("op")
    code = data.get("room", "")
    key = data.get("peer", "")
    if not isinstance(code, str) or not isinstance(key, str):
        raise ValueError
    if op == "create":
        if len(ROOMS) >= 32:
            return 503, {"error": "All rooms are busy. Try again later."}
        code = str(100000 + secrets.randbelow(900000))
        while code in ROOMS:
            code = str(100000 + secrets.randbelow(900000))
        ROOMS[code] = dict(peers={}, duration=seconds(data["duration"]), created=now,
                           at=now, pos=seconds(data["pos"]), playing=False, seq=1)
    room = ROOMS.get(code)
    if room is None:
        return 404, {"error": "Room not found. Check the code or create a new room."}
    peers = room["peers"]
    if op in ("join", "create"):
        if len(peers) >= MAX_VIEWERS:
            return 409, {"error": f"This room is full ({MAX_VIEWERS} viewers)."}
        if abs(seconds(data["duration"]) - room["duration"]) > 2:
            return 409, {"error": "The runtimes differ. Open the same cut of the movie."}
        key = secrets.token_urlsafe(24)
    elif key not in peers:
        return 410, {"error": "You disconnected. Join again with the room code."}
    if op == "leave":
        del peers[key]
        if not peers:
            del ROOMS[code]
        return 200, {}
    if op == "set":
        if type(data["playing"]) is not bool:
            raise ValueError
        room.update(pos=min(seconds(data["pos"]), room["duration"]), playing=data["playing"],
                    seq=room["seq"] + 1, at=now)
    elif op not in ("create", "join", "poll"):
        raise ValueError
    peers[key] = now
    pos = room["pos"] + (now - room["at"] if room["playing"] else 0)
    return 200, dict(room=code, peer=key, count=len(peers), capacity=MAX_VIEWERS,
                     pos=min(room["duration"], pos),
                     playing=room["playing"] and pos < room["duration"], seq=room["seq"])


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send_json(self, status, body):
        payload = json.dumps(body, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        if self.path != "/lan-sync/room" or self.headers.get("Origin") != ORIGIN:
            return self.send_json(403, {"error": "Use the local Plex address."})
        try:
            n = int(self.headers.get("Content-Length", 0))
            if not 0 < n <= 1024 or self.headers.get_content_type() != "application/json":
                raise ValueError
            data = json.loads(self.rfile.read(n))
            if not isinstance(data, dict):
                raise ValueError
            with LOCK:
                status, body = update(data, time.monotonic())
        except (KeyError, ValueError, TypeError, OverflowError, RecursionError):
            status, body = 400, {"error": "Invalid room request. Reload this page."}
        self.send_json(status, body)


if __name__ == "__main__":
    class Server(ThreadingHTTPServer):
        next_cleanup = 0

        def service_actions(self):
            now = time.monotonic()
            if now > self.next_cleanup:
                with LOCK:
                    cleanup(now)
                self.next_cleanup = now + 20

    Server(("127.0.0.1", 17327), Handler).serve_forever()
