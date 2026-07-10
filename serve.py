"""Static dev server that disables caching, so edited JS/CSS modules are always
served fresh (plain `python -m http.server` lets browsers cache ES modules)."""
import http.server
import os
import socketserver

# Use the port assigned via the PORT env var (preview harness), else default.
PORT = int(os.environ.get("PORT", 5180))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(("", PORT), NoCacheHandler) as httpd:
    print(f"serving on http://localhost:{PORT} (no-cache)")
    httpd.serve_forever()
