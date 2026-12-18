"""育つ様子をブラウザで見る。 python view.py を動かして、http://localhost:8800 を開く"""
import glob
import json
import os
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = 8800


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, body, ctype):
        b = body.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith("/api/runs"):
            runs = []
            for p in sorted(glob.glob(os.path.join(HERE, "runs", "*", "progress.json"))):
                try:
                    runs.append(json.load(open(p, encoding="utf-8")))
                except Exception:
                    pass
            self.send(json.dumps(runs, ensure_ascii=False), "application/json; charset=utf-8")
        else:
            self.send(open(os.path.join(HERE, "view.html"), encoding="utf-8").read(), "text/html; charset=utf-8")


url = f"http://localhost:{PORT}"
print(f"育成の様子：{url} をブラウザで開いてください（止めるときは Ctrl+C）")
try:  # WSL なら Windows のブラウザで開く
    subprocess.Popen(["cmd.exe", "/c", "start", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
except Exception:
    pass
try:
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
except KeyboardInterrupt:
    pass
