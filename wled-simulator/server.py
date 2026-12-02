"""WLED simulator for testing Spotlight Storage without real hardware.

Implements the part of the WLED JSON API that Spotlight Storage uses
(GET /json, /json/info, /json/state and POST /json/state) and serves a web
page at / that shows the LEDs on a drawer grid, live.

Standard library only, so the image stays tiny.
"""
import json
import os
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("PORT", "80"))
CONFIG_FILE = os.environ.get("SIM_CONFIG_FILE", "/data/config.json")
MAX_BODY = 1024 * 1024
LOG_SIZE = 40

EFFECTS = ["Solid", "Blink", "Breathe", "Wipe", "Wipe Random", "Random Colors", "Sweep", "Dynamic",
           "Colorloop", "Rainbow"]
PALETTES = ["Default", "* Random Cycle", "* Color 1", "* Colors 1&2", "* Color Gradient", "* Colors Only"]
DEFAULT_COLOR = [255, 160, 0]  # WLED's factory orange


def _env_int(name, default):
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


def default_config():
    return {
        "name": os.environ.get("WLED_NAME", "WLED Simulator"),
        # 0 = one LED per drawer (follows the layout)
        "led_count": _env_int("LED_COUNT", 0),
        "rows": _env_int("ROWS", 9),
        "cols": _env_int("COLS", 5),
        "start_y": os.environ.get("START_Y", "top").lower(),
        "start_x": os.environ.get("START_X", "left").lower(),
        "serpentine": os.environ.get("SERPENTINE", "horizontal").lower(),
        "row_layout": os.environ.get("ROW_LAYOUT", ""),
    }


def parse_row_layout(value):
    parts = [p.strip() for p in str(value or "").replace(";", ",").split(",") if p.strip()]
    try:
        counts = [int(p) for p in parts]
    except ValueError:
        return None
    return counts if counts and all(c > 0 for c in counts) else None


def clean_config(raw, base):
    """Merge user input into base, rejecting nonsense. Raises ValueError."""
    cfg = dict(base)
    for key in ("led_count", "rows", "cols"):
        if key in raw:
            cfg[key] = int(raw[key])
    for key, allowed in (("start_y", ("top", "bottom")), ("start_x", ("left", "right")),
                         ("serpentine", ("horizontal", "vertical"))):
        if key in raw:
            value = str(raw[key]).lower()
            if value not in allowed:
                raise ValueError(f"{key} must be one of {', '.join(allowed)}")
            cfg[key] = value
    if "name" in raw:
        cfg["name"] = str(raw["name"])[:32] or "WLED Simulator"
    if "row_layout" in raw:
        text = str(raw["row_layout"]).strip()
        if text and parse_row_layout(text) is None:
            raise ValueError("Drawers per lane must be positive numbers, e.g. 6,6,6,3,3")
        cfg["row_layout"] = text
    if not 1 <= cfg["rows"] <= 100 or not 1 <= cfg["cols"] <= 100:
        raise ValueError("Rows and columns must be between 1 and 100")
    if not 0 <= cfg["led_count"] <= 4096:
        raise ValueError("LED count must be between 0 and 4096")
    return cfg


def drawer_count(cfg):
    layout = parse_row_layout(cfg["row_layout"])
    return sum(layout) if layout else cfg["rows"] * cfg["cols"]


def led_count(cfg):
    return cfg["led_count"] or drawer_count(cfg)


def parse_color(value):
    """WLED accepts [r,g,b], [r,g,b,w] or a hex string "RRGGBB" / "WWRRGGBB"."""
    if isinstance(value, str):
        text = value.lstrip("#")
        try:
            if len(text) == 6:
                return [int(text[i:i + 2], 16) for i in (0, 2, 4)]
            if len(text) == 8:  # white channel first; ignored for display
                return [int(text[i:i + 2], 16) for i in (2, 4, 6)]
        except ValueError:
            return None
        return None
    if isinstance(value, list) and len(value) >= 3 and all(isinstance(c, int) for c in value[:3]):
        return [max(0, min(255, c)) for c in value[:3]]
    return None


def to_hex(rgb):
    return "%02x%02x%02x" % tuple(rgb)


class Simulator:
    def __init__(self):
        self.lock = threading.Lock()
        self.config = self._load_config()
        self.log = deque(maxlen=LOG_SIZE)
        self.request_count = 0
        self.rev = 0
        self.reset()

    # -- configuration ------------------------------------------------------
    def _load_config(self):
        cfg = default_config()
        try:
            with open(CONFIG_FILE, encoding="utf-8") as fh:
                cfg = clean_config(json.load(fh), cfg)
            print(f"Loaded config from {CONFIG_FILE}")
        except FileNotFoundError:
            pass
        except (OSError, ValueError, TypeError) as exc:
            print(f"Ignoring unreadable {CONFIG_FILE}: {exc}")
        return clean_config({}, cfg)

    def set_config(self, raw):
        with self.lock:
            self.config = clean_config(raw, self.config)
            self._resize()
            self.rev += 1
        try:
            os.makedirs(os.path.dirname(CONFIG_FILE), exist_ok=True)
            with open(CONFIG_FILE, "w", encoding="utf-8") as fh:
                json.dump(self.config, fh, indent=2)
        except OSError as exc:
            print(f"Config not saved ({exc}); it lasts until the container restarts")

    def _resize(self):
        n = led_count(self.config)
        self.pixels = (self.pixels + [None] * n)[:n]
        self.seg["start"] = min(self.seg["start"], n)
        self.seg["stop"] = n
        self.seg["len"] = n - self.seg["start"]

    # -- WLED state ---------------------------------------------------------
    def reset(self):
        """Power-on state of a fresh WLED controller."""
        with self.lock:
            n = led_count(self.config)
            self.on = True
            self.bri = 128
            self.transition = 7
            self.seg = {"id": 0, "start": 0, "stop": n, "len": n, "grp": 1, "spc": 0, "of": 0,
                        "on": True, "frz": False, "bri": 255, "cct": 127,
                        "col": [list(DEFAULT_COLOR), [0, 0, 0], [0, 0, 0]],
                        "fx": 0, "sx": 128, "ix": 128, "pal": 0, "c1": 128, "c2": 128, "c3": 16,
                        "sel": True, "rev": False, "mi": False}
            self.pixels = [None] * n  # per-LED colours set with "i" while frozen
            self.rev += 1

    def state(self):
        seg = dict(self.seg, col=[list(c) for c in self.seg["col"]])
        return {"on": self.on, "bri": self.bri, "transition": self.transition, "ps": -1, "pl": -1,
                "nl": {"on": False, "dur": 60, "mode": 1, "tbri": 0, "rem": -1},
                "udpn": {"send": False, "recv": True}, "lor": 0, "mainseg": 0, "seg": [seg]}

    def info(self, host_ip=""):
        n = led_count(self.config)
        return {"ver": "0.15.0-sim", "vid": 2412040, "name": self.config["name"],
                "leds": {"count": n, "pwr": 0, "fps": 42, "maxpwr": 850, "maxseg": 32,
                         "seglc": [1], "lc": 1, "rgbw": False, "wv": 0, "cct": 0},
                "str": False, "udpport": 21324, "live": False, "lm": "", "lip": "", "ws": -1,
                "fxcount": len(EFFECTS), "palcount": len(PALETTES), "cpalcount": 0,
                "wifi": {"bssid": "00:00:00:00:00:00", "rssi": -50, "signal": 100, "channel": 1},
                "fs": {"u": 12, "t": 983, "pmt": 0}, "ndc": 0, "arch": "esp32", "core": "sim",
                "freeheap": 150000, "uptime": int(time.monotonic()), "brand": "WLED",
                "product": "Simulator", "mac": "02005e000001", "ip": host_ip}

    def apply(self, data):
        if not isinstance(data, dict):
            raise ValueError("Body must be a JSON object")
        with self.lock:
            if "on" in data:
                self.on = (not self.on) if data["on"] == "t" else bool(data["on"])
            if "bri" in data:
                bri = max(0, min(255, int(data["bri"])))
                if bri == 0:
                    self.on = False  # like WLED: brightness 0 switches the light off
                else:
                    self.bri = bri
            if "transition" in data:
                self.transition = int(data["transition"])
            seg = data.get("seg")
            if isinstance(seg, dict):
                if int(seg.get("id", 0)) == 0:
                    self._apply_segment(seg)
            elif isinstance(seg, list):
                for index, element in enumerate(seg):
                    # Array elements without "id" address the segment at that position.
                    # Only segment 0 is simulated; {"stop": 0} on others just deletes them.
                    if isinstance(element, dict) and int(element.get("id", index)) == 0:
                        self._apply_segment(element)
            self.rev += 1

    def _apply_segment(self, el):
        seg = self.seg
        n = led_count(self.config)
        if "start" in el:
            seg["start"] = max(0, min(n, int(el["start"])))
        if "stop" in el and int(el["stop"]) > 0:
            seg["stop"] = max(seg["start"], min(n, int(el["stop"])))
        seg["len"] = seg["stop"] - seg["start"]
        for key in ("on", "rev", "mi", "sel"):
            if key in el:
                seg[key] = bool(el[key])
        for key in ("bri", "cct", "sx", "ix", "pal", "c1", "c2", "c3", "grp", "spc", "of"):
            if key in el:
                seg[key] = int(el[key])

        restyled = False
        if isinstance(el.get("col"), list):
            for slot, value in enumerate(el["col"][:3]):
                rgb = parse_color(value)
                if rgb:
                    seg["col"][slot] = rgb
                    restyled = True
        if "fx" in el:
            seg["fx"] = int(el["fx"])
            restyled = True

        # Freeze behaviour (approximation of WLED 0.14+): the first "i" freezes
        # the segment and blanks it; later "i" calls add to what is already lit.
        # An explicit "frz": false, or a new colour/effect, unfreezes it.
        if "frz" in el:
            seg["frz"] = bool(el["frz"])
        elif restyled and "i" not in el:
            seg["frz"] = False
        if not seg["frz"]:
            self.pixels = [None] * n

        if isinstance(el.get("i"), list):
            if not seg["frz"]:
                seg["frz"] = True
                self.pixels = [None] * n
            self._apply_individual(el["i"])

    def _apply_individual(self, values):
        """WLED "i" array: idx, colour | start, stop, colour | colour (= next LED)."""
        offset = self.seg["start"]
        pending, nxt = [], 0

        def put(index, rgb):
            led = offset + index
            if self.seg["start"] <= led < self.seg["stop"]:
                self.pixels[led] = rgb

        for value in values:
            if isinstance(value, bool):
                continue
            if isinstance(value, int):
                pending.append(value)
                continue
            rgb = parse_color(value)
            if rgb is None:
                pending = []
                continue
            if len(pending) >= 2:
                start, stop = pending[-2], pending[-1]
                # Clamp to the strip so a huge range cannot keep the server busy
                for k in range(max(start, 0), min(stop, self.seg["stop"] - offset)):
                    put(k, rgb)
                nxt = stop
            elif len(pending) == 1:
                put(pending[0], rgb)
                nxt = pending[0] + 1
            else:
                put(nxt, rgb)
                nxt += 1
            pending = []

    # -- what the web page shows -------------------------------------------
    def snapshot(self):
        with self.lock:
            seg = self.seg
            n = led_count(self.config)
            colors = []
            for k in range(n):
                if not seg["on"] or not seg["start"] <= k < seg["stop"]:
                    colors.append("000000")
                elif seg["frz"]:
                    colors.append(to_hex(self.pixels[k]) if self.pixels[k] else "000000")
                else:
                    colors.append(to_hex(seg["col"][0]))
            return {"rev": self.rev, "config": dict(self.config), "led_count": n,
                    "drawer_count": drawer_count(self.config), "on": self.on, "bri": self.bri,
                    "seg_bri": seg["bri"], "frozen": seg["frz"],
                    "effect": 0 if seg["frz"] else seg["fx"],
                    "effect_name": EFFECTS[seg["fx"]] if 0 <= seg["fx"] < len(EFFECTS) else f"#{seg['fx']}",
                    "colors": colors, "requests": self.request_count, "log": list(self.log)}

    def record(self, method, path, body):
        with self.lock:
            self.request_count += 1
            self.log.appendleft({"n": self.request_count, "t": time.strftime("%H:%M:%S"),
                                 "method": method, "path": path, "body": body[:4000]})
            self.rev += 1


SIM = Simulator()


class Handler(BaseHTTPRequestHandler):
    server_version = "WLED-Sim/1.0"

    def log_message(self, fmt, *args):
        if not self.path.startswith("/sim/state"):
            super().log_message(fmt, *args)

    def _send(self, status, body, content_type="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")  # real WLED allows any origin too
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise ValueError("Body too large")
        raw = self.rfile.read(length).decode("utf-8", "replace") if length else ""
        return raw, (json.loads(raw) if raw else {})

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0].rstrip("/") or "/"
        host_ip = self.connection.getsockname()[0]
        if path in ("/", "/index.html"):
            with open(os.path.join(HERE, "index.html"), "rb") as fh:
                return self._send(200, fh.read(), "text/html; charset=utf-8")
        if path == "/sim/state":
            return self._send(200, SIM.snapshot())
        if path.startswith("/json"):
            SIM.record("GET", path, "")
        if path == "/json":
            return self._send(200, {"state": SIM.state(), "info": SIM.info(host_ip),
                                    "effects": EFFECTS, "palettes": PALETTES})
        if path == "/json/state":
            return self._send(200, SIM.state())
        if path == "/json/info":
            return self._send(200, SIM.info(host_ip))
        if path == "/json/si":
            return self._send(200, {"state": SIM.state(), "info": SIM.info(host_ip)})
        if path == "/json/eff":
            return self._send(200, EFFECTS)
        if path == "/json/pal":
            return self._send(200, PALETTES)
        return self._send(404, {"error": "Not found"})

    def do_POST(self):
        path = self.path.split("?")[0].rstrip("/")
        try:
            raw, data = self._read_json()
        except (ValueError, UnicodeDecodeError) as exc:
            return self._send(400, {"error": str(exc)})
        try:
            if path in ("/json", "/json/state", "/json/si"):
                SIM.record("POST", path, raw)
                SIM.apply(data)
                if isinstance(data, dict) and data.get("v"):
                    return self._send(200, SIM.state())
                return self._send(200, {"success": True})
            if path == "/sim/config":
                SIM.set_config(data)
                return self._send(200, SIM.snapshot())
            if path == "/sim/reset":
                SIM.reset()
                return self._send(200, {"success": True})
            if path == "/sim/clear-log":
                with SIM.lock:
                    SIM.log.clear()
                    SIM.rev += 1
                return self._send(200, {"success": True})
        except (ValueError, TypeError) as exc:
            return self._send(400, {"error": str(exc)})
        return self._send(404, {"error": "Not found"})


if __name__ == "__main__":
    cfg = SIM.config
    print(f"WLED simulator '{cfg['name']}' on port {PORT}: {led_count(cfg)} LEDs, "
          f"{cfg['rows']}x{cfg['cols']} {cfg['serpentine']} from {cfg['start_y']}-{cfg['start_x']}"
          + (f", layout {cfg['row_layout']}" if cfg["row_layout"] else ""))
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
