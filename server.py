"""Gold Rate Analysis Platform - local server.

Run:  python server.py      then open http://localhost:8765

Standard library only. It:
  * serves the dashboard in ./static
  * fetches daily gold history (COMEX gold, Yahoo Finance, since 2000) and
    long-run monthly history (World Bank / MeasuringWorth via freegoldapi.com)
  * fetches the live spot price (gold-api.com) and FX rates
  * records today's rate into data/daily_log.json every 30 minutes while running,
    so you build your own day-by-day record over time.
"""
import json
import os
import threading
import time
import urllib.request
import urllib.parse
from datetime import datetime, timezone, date
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

PORT = int(os.environ.get("PORT", "8765"))
ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
DATA = os.path.join(ROOT, "data")
os.makedirs(DATA, exist_ok=True)

UA = {"User-Agent": "Mozilla/5.0 (GoldRatePlatform/1.0)"}
CURRENCIES = ["USD", "INR", "EUR", "GBP", "AED", "SAR", "JPY", "CNY", "AUD", "CAD", "SGD", "CHF", "PKR", "MYR"]
LOG_FILE = os.path.join(DATA, "daily_log.json")
_lock = threading.Lock()
_mem = {}


def get_json(url, timeout=30):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def cached(name, max_age, fn):
    """Return fn() cached on disk for max_age seconds; fall back to stale cache on error."""
    path = os.path.join(DATA, name + ".json")
    if os.path.exists(path) and time.time() - os.path.getmtime(path) < max_age:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    try:
        val = fn()
        with open(path, "w", encoding="utf-8") as f:
            json.dump(val, f)
        return val
    except Exception as e:  # network trouble: serve what we have
        print("fetch failed:", name, e)
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        raise


def yahoo_daily(symbol):
    q = urllib.parse.urlencode({"period1": 946684800, "period2": int(time.time()) + 86400,
                                "interval": "1d", "events": "history"})
    d = get_json(f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}?{q}")
    res = d["chart"]["result"][0]
    out = {}
    for ts, c in zip(res.get("timestamp") or [], res["indicators"]["quote"][0]["close"]):
        if c is None or c <= 0:
            continue
        day = datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d")
        out[day] = round(c, 4)
    return sorted(out.items())


def gold_history():
    return cached("gold_daily", 6 * 3600, lambda: yahoo_daily("GC=F"))


def long_history():
    """Monthly/annual USD prices before the daily series starts (1960s onwards, older is annual)."""
    def fetch():
        rows = get_json("https://freegoldapi.com/data/latest.json")
        out = [(r["date"], r["price"]) for r in rows
               if r["date"] < "2000-09-01" and r["date"] >= "1800-01-01"
               and (r["source"].startswith("worldbank") or r["source"].startswith("measuringworth_london"))]
        return sorted(dict(out).items())
    return cached("gold_long", 7 * 86400, fetch)


def fx_history(cur):
    if cur == "USD":
        return []
    return cached("fx_" + cur, 12 * 3600, lambda: yahoo_daily(cur + "=X"))


def live():
    now = time.time()
    if "live" in _mem and now - _mem["live"][0] < 60:
        return _mem["live"][1]
    spot = get_json("https://api.gold-api.com/price/XAU")
    try:
        fx = cached("fx_latest", 3600, lambda: get_json("https://open.er-api.com/v6/latest/USD")["rates"])
    except Exception:
        fx = {}
    val = {"price": spot["price"], "updatedAt": spot.get("updatedAt"),
           "fx": {c: fx.get(c) for c in CURRENCIES if fx.get(c)}}
    _mem["live"] = (now, val)
    return val


def read_log():
    if not os.path.exists(LOG_FILE):
        return {}
    with open(LOG_FILE, encoding="utf-8") as f:
        return json.load(f)


def record_today():
    """Keep open/high/low/last of the spot price for each local day the server runs."""
    v = live()
    p = v["price"]
    today = date.today().isoformat()
    with _lock:
        log = read_log()
        e = log.get(today)
        if e:
            e.update(high=max(e["high"], p), low=min(e["low"], p), last=p, n=e.get("n", 1) + 1,
                     at=datetime.now().isoformat(timespec="seconds"))
        else:
            log[today] = {"open": p, "high": p, "low": p, "last": p, "n": 1,
                          "at": datetime.now().isoformat(timespec="seconds")}
        log[today]["fx"] = v["fx"]
        with open(LOG_FILE, "w", encoding="utf-8") as f:
            json.dump(log, f, indent=1)


def logger_loop():
    while True:
        try:
            record_today()
        except Exception as e:
            print("daily log failed:", e)
        time.sleep(30 * 60)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=STATIC, **k)

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            return
        super().log_message(fmt, *args)

    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        try:
            if u.path == "/api/history":
                return self.send_json({"daily": gold_history(), "long": long_history()})
            if u.path == "/api/fx":
                cur = (q.get("cur") or ["USD"])[0].upper()
                if cur not in CURRENCIES:
                    return self.send_json({"error": "unknown currency"}, 400)
                return self.send_json({"cur": cur, "rates": fx_history(cur)})
            if u.path == "/api/live":
                return self.send_json(live())
            if u.path == "/api/log":
                return self.send_json(read_log())
            if u.path == "/api/currencies":
                return self.send_json(CURRENCIES)
        except Exception as e:
            return self.send_json({"error": str(e)}, 502)
        return super().do_GET()


if __name__ == "__main__":
    threading.Thread(target=logger_loop, daemon=True).start()
    print(f"Gold Rate Analysis running at http://localhost:{PORT}  (Ctrl+C to stop)")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
