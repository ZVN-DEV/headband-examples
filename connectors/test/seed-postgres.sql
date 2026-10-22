-- 50 sample products for a local test run.
create table if not exists products (
  id integer primary key,
  title text not null,
  brand text not null,
  category text not null,
  price double precision not null,
  in_stock boolean not null default true,
  internal_cost double precision,
  updated_at timestamptz not null default now()
);
truncate products;
insert into products (id, title, brand, category, price, in_stock, internal_cost)
select
  g,
  (array['Trail', 'Road', 'Summit', 'Harbor', 'Canyon'])[1 + g % 5] || ' ' ||
    (array['jacket', 'boots', 'mitts', 'pack', 'tent'])[1 + g % 5 * 0 + (g / 5) % 5] || ' ' || g,
  (array['Contoso', 'Fabrikam', 'Northwind', 'Tailspin'])[1 + g % 4],
  (array['outerwear', 'footwear', 'gear'])[1 + g % 3],
  round((19.99 + g * 3.5)::numeric, 2)::double precision,
  g % 7 <> 0,
  g * 1.1
from generate_series(1, 50) as g;
