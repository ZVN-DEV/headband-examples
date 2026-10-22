// Stripe products and prices to Headband documents: one document per product,
// with its prices nested. No customer or payment data is read.

const metadataOf = (m) => (m && typeof m === "object" ? { ...m } : {});
const idOf = (value) =>
  typeof value === "string" ? value : value && typeof value.id === "string" ? value.id : null;

export function buildStripeCatalogDocuments({ products, prices, activeOnly = true }) {
  const pricesByProduct = new Map();
  for (const price of prices) {
    const productId = idOf(price.product);
    if (!productId) continue;
    if (activeOnly && price.active === false) continue;
    const list = pricesByProduct.get(productId) ?? [];
    list.push({
      id: price.id,
      currency: price.currency.toLowerCase(),
      unitAmount: price.unit_amount ?? null,
      unitAmountDecimal: price.unit_amount_decimal ?? null,
      nickname: price.nickname ?? null,
      active: price.active !== false,
      lookupKey: price.lookup_key ?? null,
      recurringInterval: price.recurring?.interval ?? null,
      recurringIntervalCount: price.recurring?.interval_count ?? null,
      usageType: price.recurring?.usage_type ?? null,
      metadata: metadataOf(price.metadata),
    });
    pricesByProduct.set(productId, list);
  }

  return products
    .filter((product) => !activeOnly || product.active !== false)
    .map((product) => {
      const productPrices = (pricesByProduct.get(product.id) ?? []).sort((a, b) =>
        a.id.localeCompare(b.id)
      );
      const metadata = metadataOf(product.metadata);
      const description = product.description ?? null;
      const searchableText = [
        product.name,
        description,
        product.url,
        ...Object.values(metadata),
        ...productPrices.flatMap((p) => [p.nickname, p.lookupKey, p.currency]),
      ]
        .filter((part) => typeof part === "string" && part.trim().length > 0)
        .join(" ");
      return {
        id: `stripe_product_${product.id}`,
        source: "stripe",
        objectType: "stripe_product",
        stripeProductId: product.id,
        name: product.name,
        description,
        active: product.active !== false,
        url: product.url ?? null,
        images: Array.isArray(product.images) ? [...product.images] : [],
        metadata,
        defaultPriceId: idOf(product.default_price),
        priceIds: productPrices.map((p) => p.id),
        prices: productPrices,
        searchableText,
        updatedAt:
          typeof product.updated === "number" && Number.isFinite(product.updated)
            ? new Date(product.updated * 1000).toISOString()
            : null,
      };
    });
}
