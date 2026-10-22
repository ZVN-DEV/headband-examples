// Creates the two tables and a few rows. In a real app, your Drizzle
// migrations own this; it is here so the example runs on an empty database.
import { db, pool } from "../db";
import { brands, products } from "../schema";

await pool.query(`
  CREATE TABLE IF NOT EXISTS brands (id serial PRIMARY KEY, name text NOT NULL);
  CREATE TABLE IF NOT EXISTS products (
    id serial PRIMARY KEY,
    title text NOT NULL,
    price integer NOT NULL,
    active boolean NOT NULL DEFAULT true,
    brand_id integer REFERENCES brands(id)
  );
`);

const [contoso, fabrikam] = await db
  .insert(brands)
  .values([{ name: "Contoso" }, { name: "Fabrikam" }])
  .returning();

await db.insert(products).values([
  { title: "Trail running shoes", price: 129, brandId: contoso.id },
  { title: "Road running shoes", price: 149, brandId: fabrikam.id },
  { title: "Waterproof hiking boots", price: 189, brandId: contoso.id },
  { title: "Lightweight rain jacket", price: 159, brandId: fabrikam.id },
  { title: "Discontinued sandals", price: 39, brandId: contoso.id, active: false },
]);

const { rows } = await pool.query("select count(*)::int as n from products");
console.log(`tables ready, ${rows[0].n} products (1 inactive)`);
await pool.end();
