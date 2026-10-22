#!/usr/bin/env node
// Shopify products to Headband: a bounded backfill through the Admin GraphQL API.
//
//   node --env-file=.env shopify.mjs
//
// Needs a custom app's Admin API access token with the read_products scope.
// One document per product, with its variants nested. Customer, order and
// payment data are never read.
import {
  buildShopifyCatalogDocuments,
  buildShopifyGraphqlUrl,
  SHOPIFY_PRODUCTS_QUERY,
  shopifyProductDocumentId,
} from "./lib/shopify-catalog.mjs";
import { parsePositiveInt, readHeadbandEnv, runMain, runSync } from "./lib/headband.mjs";

const env = process.env;
const shopDomain = env.SHOPIFY_SHOP_DOMAIN;
const adminToken = env.SHOPIFY_ADMIN_TOKEN;
const apiVersion = env.SHOPIFY_API_VERSION || "2026-07";
const productQuery = env.SHOPIFY_PRODUCT_QUERY ?? "status:active";
const productLimit = parsePositiveInt(env.SHOPIFY_PRODUCT_LIMIT, 100, "SHOPIFY_PRODUCT_LIMIT");
const pageSize = Math.min(parsePositiveInt(env.SHOPIFY_PAGE_SIZE, 50, "SHOPIFY_PAGE_SIZE"), 250);

if (!shopDomain) throw new Error("Set SHOPIFY_SHOP_DOMAIN (store.myshopify.com)");
if (!adminToken) throw new Error("Set SHOPIFY_ADMIN_TOKEN");

const cfg = readHeadbandEnv(env, { index: "shopify_products", deleteIdsVar: "SHOPIFY_DELETE_PRODUCT_IDS" });
// Delete ids may be given as Shopify ids or gids; documents use shopify_product_<id>.
cfg.deleteIds = cfg.deleteIds?.map(shopifyProductDocumentId);

// SHOPIFY_ADMIN_API_URL replaces the GraphQL URL. It exists to test against a
// local stub; leave it unset in production.
const graphqlUrl = env.SHOPIFY_ADMIN_API_URL || buildShopifyGraphqlUrl(shopDomain, apiVersion);

async function fetchPage(first, after) {
  const res = await fetch(graphqlUrl, {
    method: "POST",
    headers: { "content-type": "application/json", "x-shopify-access-token": adminToken },
    body: JSON.stringify({
      query: SHOPIFY_PRODUCTS_QUERY,
      variables: { first, after, query: productQuery || null },
    }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Shopify GraphQL request failed with ${res.status}`);
  if (payload.errors?.length) {
    throw new Error(`Shopify GraphQL error: ${payload.errors.map((e) => e.message).join("; ")}`);
  }
  return payload.data?.products;
}

async function listProducts() {
  const products = [];
  let after = null;
  while (products.length < productLimit) {
    const page = await fetchPage(Math.min(pageSize, productLimit - products.length), after);
    const edges = page?.edges ?? [];
    products.push(...edges.map((edge) => edge.node));
    if (!page?.pageInfo?.hasNextPage || !page.pageInfo.endCursor || edges.length === 0) break;
    after = page.pageInfo.endCursor;
  }
  return products;
}

runMain(async () => {
  const products = await listProducts();
  const documents = buildShopifyCatalogDocuments(products);
  console.log(`Read ${products.length} product(s) from ${shopDomain}`);
  await runSync(cfg, {
    connector: "shopify",
    source: "shopify_products",
    documents,
    // The backfill is bounded, so the source count is what this run read.
    sourceCount: async () => documents.length,
  });
});
