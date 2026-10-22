// A backend search proxy: the browser calls GET /search?q=..., this server
// calls Headband with the search key, so no key ever reaches the browser.
// Run: node --env-file=.env server.mjs   then   curl "localhost:3001/search?q=shoes"
import http from "node:http";
import { hb } from "./headband.mjs";

const SEARCH = process.env.HEADBAND_SEARCH_KEY;
const INDEX = process.env.HEADBAND_INDEX || "products";
const PORT = Number(process.env.PORT || 3001);
if (!SEARCH?.startsWith("hb_src_")) throw new Error("HEADBAND_SEARCH_KEY must be a search key (hb_src_...)");

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname !== "/search") {
      res.writeHead(404).end();
      return;
    }
    const q = (url.searchParams.get("q") ?? "").slice(0, 500);
    try {
      const result = await hb("POST", "/v1/search", SEARCH, { index: INDEX, q, limit: 10 });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ total: result.estimatedTotalHits, hits: result.hits }));
    } catch (err) {
      res.writeHead(err.status === 429 ? 429 : 502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "search failed" }));
    }
  })
  .listen(PORT, () => console.log(`listening on http://localhost:${PORT}/search?q=`));
