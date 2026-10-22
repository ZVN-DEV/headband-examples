// Search Headband straight from the browser with a search key (hb_src_...).
// A search key can only search, list indexes and send analytics events,
// so it is the one key that may ship in page code. Never put an admin key here.
const { HEADBAND_URL, HEADBAND_SEARCH_KEY, HEADBAND_INDEX } = window.HEADBAND_CONFIG;

const form = document.getElementById("search-form");
const input = document.getElementById("q");
const category = document.getElementById("category");
const status = document.getElementById("status");
const results = document.getElementById("results");

async function search() {
  const body = {
    index: HEADBAND_INDEX,
    q: input.value,
    limit: 20,
    attributesToHighlight: ["title"],
  };
  if (category.value) body.filter = `category = "${category.value}"`;

  const res = await fetch(`${HEADBAND_URL}/v1/search`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${HEADBAND_SEARCH_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    status.textContent = `Search failed: ${res.status} ${err.code ?? ""}`;
    return;
  }
  const data = await res.json();
  status.textContent = `${data.estimatedTotalHits} results in ${data.processingTimeMs} ms`;
  results.replaceChildren(
    ...data.hits.map((hit) => {
      const li = document.createElement("li");
      // _formatted.title wraps matches in <em>; render it as text plus <mark>.
      const title = hit._formatted?.title ?? hit.title;
      const parts = String(title).split(/<\/?em>/);
      parts.forEach((part, i) => {
        if (i % 2 === 1) {
          const mark = document.createElement("mark");
          mark.textContent = part;
          li.append(mark);
        } else {
          li.append(part);
        }
      });
      li.append(` (${hit.brand}, $${hit.price})`);
      return li;
    })
  );
}

let timer;
input.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(search, 150);
});
category.addEventListener("change", search);
form.addEventListener("submit", (e) => {
  e.preventDefault();
  search();
});
search();
