// Offline checks: npm test (no network, no database).
import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkForRequests, projectRow, toDocuments } from "../lib/headband.mjs";
import {
  buildShopifyCatalogDocuments,
  shopifyProductDocumentId,
  verifyShopifyWebhookHmac,
} from "../lib/shopify-catalog.mjs";
import { buildStripeCatalogDocuments } from "../lib/stripe-catalog.mjs";

test("Shopify webhook HMAC matches an openssl-computed vector", () => {
  const rawBody = '{"id":820982911946154508,"title":"Example product"}';
  // printf '%s' "$rawBody" | openssl dgst -sha256 -hmac shpss_test_secret -binary | base64
  const header = "JMfvhtnBLZQ6rj9LUGv49zZ42Rqoo+LynMoRYXLKNIk=";
  assert.equal(verifyShopifyWebhookHmac({ rawBody, hmacHeader: header, secret: "shpss_test_secret" }), true);
  assert.equal(verifyShopifyWebhookHmac({ rawBody, hmacHeader: header, secret: "other" }), false);
  assert.equal(
    verifyShopifyWebhookHmac({ rawBody: rawBody + " ", hmacHeader: header, secret: "shpss_test_secret" }),
    false
  );
  assert.equal(verifyShopifyWebhookHmac({ rawBody, hmacHeader: undefined, secret: "x" }), false);
});

test("Shopify ids become shopify_product_<id>", () => {
  assert.equal(shopifyProductDocumentId("gid://shopify/Product/123"), "shopify_product_123");
  assert.equal(shopifyProductDocumentId("123"), "shopify_product_123");
  assert.equal(shopifyProductDocumentId("shopify_product_123"), "shopify_product_123");
  const [doc] = buildShopifyCatalogDocuments([
    {
      id: "gid://shopify/Product/1",
      title: "Mitts",
      descriptionHtml: "<p>Warm &amp; dry</p>",
      variants: { nodes: [{ id: "gid://shopify/ProductVariant/9", price: "12.50", sku: " A1 " }] },
    },
  ]);
  assert.equal(doc.description, "Warm & dry");
  assert.equal(doc.minPrice, 12.5);
  assert.deepEqual(doc.variantSkus, ["A1"]);
});

test("Stripe products carry their active prices", () => {
  const docs = buildStripeCatalogDocuments({
    products: [
      { id: "prod_1", name: "Pro", active: true, default_price: "price_a", updated: 0 },
      { id: "prod_2", name: "Old", active: false },
    ],
    prices: [
      { id: "price_a", product: "prod_1", currency: "USD", unit_amount: 900, active: true },
      { id: "price_b", product: "prod_1", currency: "usd", unit_amount: 100, active: false },
    ],
  });
  assert.equal(docs.length, 1);
  assert.equal(docs[0].id, "stripe_product_prod_1");
  assert.deepEqual(docs[0].priceIds, ["price_a"]);
  assert.equal(docs[0].prices[0].currency, "usd");
});

test("projection and primary key checks", () => {
  assert.deepEqual(projectRow({ id: 1, a: 1, secret: 2 }, { excludeFields: ["secret"] }), { id: 1, a: 1 });
  assert.deepEqual(projectRow({ id: 1, a: 1, b: 2 }, { includeFields: ["id", "b"] }), { id: 1, b: 2 });
  assert.throws(() => toDocuments([{ id: 1, a: 1 }], "id", { includeFields: ["a"] }), /missing primary key/);
});

test("requests are split by count and by size", () => {
  const docs = Array.from({ length: 25 }, (_, i) => ({ id: i }));
  assert.deepEqual(chunkForRequests(docs, 10).map((c) => c.length), [10, 10, 5]);
  const big = Array.from({ length: 3 }, (_, i) => ({ id: i, text: "x".repeat(1_500_000) }));
  assert.deepEqual(chunkForRequests(big, 10000).map((c) => c.length), [2, 1]);
});
