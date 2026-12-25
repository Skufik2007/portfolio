"""Static server for out-crazygames that also accepts frames for cover images.

Build: NEXT_PUBLIC_PLATFORM=crazygames NEXT_PUBLIC_CAPTURE=1 next build, out/ -> out-capture/
Run: py scripts/capture-server.py   (serves out-capture on http://localhost:8096)
In the page: canvas.toBlob(b => fetch('/save?name=frame.png', {method: 'POST', body: b}))
Frames are written to marketing/raw/.
"""
import http.server
import re
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "out-capture"
RAW = ROOT / "marketing" / "raw"
PORT = 8096


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE), **kwargs)

    def do_POST(self):
        url = urlparse(self.path)
        name = parse_qs(url.query).get("name", [""])[0]
        if url.path != "/save" or not re.fullmatch(r"[\w-]+\.(png|mp4|webm)", name):
            self.send_error(400, "bad request")
            return
        size = int(self.headers.get("Content-Length", 0))
        RAW.mkdir(parents=True, exist_ok=True)
        (RAW / name).write_bytes(self.rfile.read(size))
        self.send_response(204)
        self.end_headers()


if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
