import { ProductSearch } from "./product-search";

// A server component page that renders the client-side search UI.
export default function Page() {
  return (
    <main>
      <h1>Products</h1>
      <ProductSearch />
    </main>
  );
}
