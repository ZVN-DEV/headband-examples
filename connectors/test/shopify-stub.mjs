// A stand-in for the Shopify Admin GraphQL API, for testing shopify.mjs without a store.
// It answers the products query with 5 fixture products, 2 per page.
//
//   node test/shopify-stub.mjs 8791
//   SHOPIFY_ADMIN_API_URL=http://localhost:8791/graphql.json node --env-file=.env shopify.mjs
import { createServer } from "node:http";

const port = Number(process.argv[2] || 8791);
const products = [1, 2, 3, 4, 5].map((n) => ({
  id: `gid://shopify/Product/10000${n}`,
  title: ["Glacier mitts", "Summit pack", "Harbor boots", "Canyon tent", "Trail jacket"][n - 1],
  handle: `product-${n}`,
  descriptionHtml: `<p>Fixture product <b>${n}</b> &amp; friends</p>`,
  vendor: n % 2 ? "Contoso" : "Fabrikam",
  productType: "gear",
  status: "ACTIVE",
  tags: ["winter", `tag${n}`],
  onlineStoreUrl: `https://example.myshopify.com/products/product-${n}`,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-20T00:00:00Z",
  publishedAt: "2026-10-02T00:00:00Z",
  featuredMedia: { preview: { image: { url: `https://cdn.example.com/${n}.jpg`, altText: null } } },
  variants: {
    nodes: [
      { id: `gid://shopify/ProductVariant/20${n}1`, title: "Small", sku: `SKU-${n}-S`, price: `${20 + n}.00`, compareAtPrice: null, inventoryQuantity: 5 },
      { id: `gid://shopify/ProductVariant/20${n}2`, title: "Large", sku: `SKU-${n}-L`, price: `${25 + n}.50`, compareAtPrice: "40.00", inventoryQuantity: 0 },
    ],
  },
}));

createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (!req.headers["x-shopify-access-token"]) {
      res.statusCode = 401;
      return res.end(JSON.stringify({ errors: [{ message: "missing token" }] }));
    }
    const { variables } = JSON.parse(body || "{}");
    const start = variables?.after ? Number(variables.after) : 0;
    const page = products.slice(start, start + (variables?.first ?? 50));
    const end = start + page.length;
    res.end(
      JSON.stringify({
        data: {
          products: {
            edges: page.map((node, i) => ({ cursor: String(start + i + 1), node })),
            pageInfo: { hasNextPage: end < products.length, endCursor: String(end) },
          },
        },
      })
    );
  });
}).listen(port, () => console.log(`Shopify stub on http://localhost:${port}/graphql.json`));
