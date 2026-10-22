#!/usr/bin/env node
// Stripe catalog to Headband: products and their prices, one document per product.
//
//   node --env-file=.env stripe.mjs
//
// A restricted key with read access to Products and Prices is enough.
import Stripe from "stripe";
import { buildStripeCatalogDocuments } from "./lib/stripe-catalog.mjs";
import {
  parseBoolean,
  parsePositiveInt,
  readHeadbandEnv,
  runMain,
  runSync,
} from "./lib/headband.mjs";

const env = process.env;
const secretKey = env.STRIPE_SECRET_KEY;
const productLimit = parsePositiveInt(env.STRIPE_PRODUCT_LIMIT, 100, "STRIPE_PRODUCT_LIMIT");
const priceLimit = parsePositiveInt(env.STRIPE_PRICE_LIMIT, 100, "STRIPE_PRICE_LIMIT");
const activeOnly = parseBoolean(env.STRIPE_ACTIVE_ONLY, true);

if (!secretKey) throw new Error("Set STRIPE_SECRET_KEY");

const cfg = readHeadbandEnv(env, { index: "stripe_catalog", deleteIdsVar: "STRIPE_DELETE_PRODUCT_IDS" });
cfg.deleteIds = cfg.deleteIds?.map((id) => (id.startsWith("stripe_product_") ? id : `stripe_product_${id}`));

// STRIPE_API_BASE points the client somewhere else, such as stripe-mock
// (http://localhost:12111) for a test run. Leave it unset in production.
function stripeClient() {
  if (!env.STRIPE_API_BASE) return new Stripe(secretKey);
  const base = new URL(env.STRIPE_API_BASE);
  return new Stripe(secretKey, {
    host: base.hostname,
    port: Number(base.port || (base.protocol === "https:" ? 443 : 80)),
    protocol: base.protocol.replace(":", ""),
  });
}

// Lists up to `limit` items, following Stripe's pagination.
async function listAll(list, params, limit) {
  const items = [];
  for await (const item of list({ ...params, limit: Math.min(limit, 100) })) {
    items.push(item);
    if (items.length >= limit) break;
  }
  return items;
}

runMain(async () => {
  const stripe = stripeClient();
  const filter = activeOnly ? { active: true } : {};
  const [products, prices] = await Promise.all([
    listAll((p) => stripe.products.list(p), filter, productLimit),
    listAll((p) => stripe.prices.list(p), filter, priceLimit),
  ]);
  const documents = buildStripeCatalogDocuments({ products, prices, activeOnly });
  console.log(`Read ${products.length} product(s) and ${prices.length} price(s) from Stripe`);
  await runSync(cfg, {
    connector: "stripe",
    source: "stripe_catalog",
    documents,
    sourceCount: async () => documents.length,
  });
});
