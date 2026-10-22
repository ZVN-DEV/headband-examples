import { boolean, integer, pgTable, serial, text } from "drizzle-orm/pg-core";

export const brands = pgTable("brands", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
});

export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  price: integer("price").notNull(),
  active: boolean("active").notNull().default(true),
  // No ON DELETE CASCADE: see the @headband/drizzle README on rel() fan-out.
  brandId: integer("brand_id").references(() => brands.id),
});
