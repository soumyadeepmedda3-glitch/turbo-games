#!/usr/bin/env python3
"""
Local test server for Turbo Games.
Serves the public/ folder AND does what the Cloudflare function (functions/g) does online:
/g/<slug>/<file>  ->  fetched from Supabase Storage and sent with the correct Content-Type.

Run from the project folder:   python tools/dev_server.py
Open:                          http://localhost:8000   (admin: http://localhost:8000/#admin)
"""
import os, re, sys, urllib.error, urllib.parse, urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

SUPABASE = os.environ.get("SUPABASE_URL", "https://aecpasdlvmalshekkkir.supabase.co").rstrip("/")
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public"))
PORT = int(os.environ.get("PORT", "8000"))
TYPES = {
    "html": "text/html; charset=utf-8", "htm": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8",
    "mjs": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "json": "application/json",
    "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp",
    "svg": "image/svg+xml", "ico": "image/x-icon", "glb": "model/gltf-binary", "gltf": "model/gltf+json",
    "mp3": "audio/mpeg", "ogg": "audio/ogg", "wav": "audio/wav", "mp4": "video/mp4", "webm": "video/webm",
    "wasm": "application/wasm", "txt": "text/plain; charset=utf-8", "woff": "font/woff", "woff2": "font/woff2", "ttf": "font/ttf",
}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def do_GET(self):
        if self.path.startswith("/g/"):
            return self.serve_game()
        return super().do_GET()

    def reply(self, code, body=b"", ctype="text/plain; charset=utf-8", extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def serve_game(self):
        path = urllib.parse.urlsplit(self.path).path[3:]
        parts = [urllib.parse.unquote(p) for p in path.split("/")]
        slug = parts[0]
        if not re.fullmatch(r"[a-z0-9-]{1,60}", slug):
            return self.reply(404, b"Not found")
        if len(parts) == 1:
            return self.reply(301, b"", extra={"Location": f"/g/{slug}/"})
        rel = "/".join(parts[1:]) or "index.html"
        if any(p in ("..", "") for p in rel.split("/")):
            return self.reply(400, b"Bad path")
        src = f"{SUPABASE}/storage/v1/object/public/games/{slug}/" + "/".join(urllib.parse.quote(p) for p in rel.split("/"))
        try:
            with urllib.request.urlopen(src, timeout=30) as r:
                data = r.read()
        except urllib.error.HTTPError as e:
            return self.reply(404, f"Not found ({e.code}): {rel}".encode())
        except Exception as e:
            return self.reply(502, f"Could not reach Supabase: {e}".encode())
        ext = rel.rsplit(".", 1)[-1].lower()
        self.reply(200, data, TYPES.get(ext, "application/octet-stream"), {"X-Content-Type-Options": "nosniff"})


if __name__ == "__main__":
    print(f"Turbo Games dev server: http://localhost:{PORT}   (Ctrl+C to stop)")
    ThreadingHTTPServer(("", PORT), Handler).serve_forever()
