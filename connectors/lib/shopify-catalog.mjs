// Shopify products to Headband documents, plus the webhook HMAC check.
import { createHmac, timingSafeEqual } from "node:crypto";

export const SHOPIFY_PRODUCTS_QUERY = `#graphql
query HeadbandShopifyProducts($first: Int!, $after: String, $query: String) {
  products(first: $first, after: $after, query: $query, sortKey: UPDATED_AT) {
    edges {
      cursor
      node {
        id
        title
        handle
        descriptionHtml
        vendor
        productType
        status
        tags
        onlineStoreUrl
        createdAt
        updatedAt
        publishedAt
        featuredMedia { preview { image { url altText } } }
        variants(first: 50) {
          nodes { id title sku price compareAtPrice inventoryQuantity }
        }
      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

function stripHtml(value) {
  if (!value) return null;
  const text = value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text || null;
}

function parsePrice(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** "gid://shopify/Product/123" becomes "123". */
export function shopifyIdSuffix(gid) {
  const suffix = gid.split("/").pop()?.trim();
  if (suffix && /^[a-zA-Z0-9_-]+$/.test(suffix)) return suffix;
  return Buffer.from(gid).toString("base64url");
}

/** The Headband document id for a product: shopify_product_<numeric id>. */
export function shopifyProductDocumentId(gidOrId) {
  if (gidOrId.startsWith("shopify_product_")) return gidOrId;
  return `shopify_product_${shopifyIdSuffix(gidOrId)}`;
}

export function buildShopifyGraphqlUrl(shopDomain, apiVersion) {
  const host = shopDomain
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  if (!host || host.includes("/") || host.includes("@")) {
    throw new Error("SHOPIFY_SHOP_DOMAIN must be a hostname like store.myshopify.com");
  }
  if (!/^\d{4}-\d{2}$/.test(apiVersion)) throw new Error("SHOPIFY_API_VERSION must look like 2026-07");
  return `https://${host}/admin/api/${apiVersion}/graphql.json`;
}

/**
 * Verifies a Shopify webhook. Pass the raw request body exactly as received
 * (not re-serialized JSON) and the X-Shopify-Hmac-Sha256 header.
 */
export function verifyShopifyWebhookHmac({ rawBody, hmacHeader, secret }) {
  if (!hmacHeader || !secret) return false;
  const digest = createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(hmacHeader, "base64");
  if (digest.length !== received.length) return false;
  return timingSafeEqual(digest, received);
}

/** Maps Shopify products (GraphQL nodes) to one Headband document each. */
export function buildShopifyCatalogDocuments(products) {
  return products.map((product) => {
    const variants = [...(product.variants?.nodes ?? [])]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((variant) => ({
        id: shopifyIdSuffix(variant.id),
        shopifyVariantId: variant.id,
        title: variant.title ?? null,
        sku: variant.sku?.trim() || null,
        price: parsePrice(variant.price),
        compareAtPrice: parsePrice(variant.compareAtPrice),
        inventoryQuantity: variant.inventoryQuantity ?? null,
      }));
    const prices = variants.map((v) => v.price).filter((p) => typeof p === "number");
    const tags = Array.isArray(product.tags) ? [...product.tags].sort() : [];
    const description = stripHtml(product.descriptionHtml);
    const image = product.featuredMedia?.preview?.image;
    const searchableText = [
      product.title,
      product.handle,
      description,
      product.vendor,
      product.productType,
      product.status,
      ...tags,
      ...variants.flatMap((v) => [v.title, v.sku]),
    ]
      .filter((part) => typeof part === "string" && part.trim().length > 0)
      .join(" ");

    return {
      id: shopifyProductDocumentId(product.id),
      source: "shopify",
      objectType: "shopify_product",
      shopifyProductGid: product.id,
      shopifyProductId: shopifyIdSuffix(product.id),
      title: product.title,
      handle: product.handle ?? null,
      description,
      vendor: product.vendor ?? null,
      productType: product.productType ?? null,
      status: product.status ?? null,
      tags,
      onlineStoreUrl: product.onlineStoreUrl ?? null,
      imageUrl: image?.url ?? null,
      imageAlt: image?.altText ?? null,
      variants,
      variantSkus: variants.map((v) => v.sku).filter(Boolean),
      minPrice: prices.length ? Math.min(...prices) : null,
      maxPrice: prices.length ? Math.max(...prices) : null,
      searchableText,
      createdAt: product.createdAt ?? null,
      updatedAt: product.updatedAt ?? null,
      publishedAt: product.publishedAt ?? null,
    };
  });
}
