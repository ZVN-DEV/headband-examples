-- 50 sample products for a local test run.
create table if not exists products (
  id int primary key,
  title varchar(200) not null,
  brand varchar(100) not null,
  category varchar(100) not null,
  price decimal(10, 2) not null,
  in_stock tinyint(1) not null default 1,
  internal_cost decimal(10, 2),
  updated_at timestamp not null default current_timestamp
);
truncate table products;
insert into products (id, title, brand, category, price, in_stock, internal_cost)
with recursive seq (n) as (select 1 union all select n + 1 from seq where n < 50)
select
  n,
  concat(elt(1 + n % 5, 'Trail', 'Road', 'Summit', 'Harbor', 'Canyon'), ' ',
         elt(1 + (n div 5) % 5, 'jacket', 'boots', 'mitts', 'pack', 'tent'), ' ', n),
  elt(1 + n % 4, 'Contoso', 'Fabrikam', 'Northwind', 'Tailspin'),
  elt(1 + n % 3, 'outerwear', 'footwear', 'gear'),
  19.99 + n * 3.5,
  n % 7 <> 0,
  n * 1.1
from seq;
