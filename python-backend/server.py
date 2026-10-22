"""A backend search proxy: GET /search?q=... calls Headband with the search key.

Run: python3 server.py   then   curl "localhost:3002/search?q=jacket"
"""
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from env import load_env
from headband import HeadbandError, hb

load_env()
SEARCH = os.environ["HEADBAND_SEARCH_KEY"]
INDEX = os.environ.get("HEADBAND_INDEX", "products")
PORT = int(os.environ.get("PORT", "3002"))
if not SEARCH.startswith("hb_src_"):
    raise SystemExit("HEADBAND_SEARCH_KEY must be a search key (hb_src_...)")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlparse(self.path)
        if url.path != "/search":
            self.send_response(404)
            self.end_headers()
            return
        q = parse_qs(url.query).get("q", [""])[0][:500]
        try:
            result = hb("POST", "/v1/search", SEARCH, {"index": INDEX, "q": q, "limit": 10})
            status, payload = 200, {"total": result["estimatedTotalHits"], "hits": result["hits"]}
        except HeadbandError as err:
            status, payload = (429 if err.status == 429 else 502), {"error": "search failed"}
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    print(f"listening on http://localhost:{PORT}/search?q=")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
