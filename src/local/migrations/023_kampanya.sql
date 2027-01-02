-- "3 al 2 öde" ve "alana hediye" kampanyaları. Bedava adet ayrı satırdır: fiyatı 0, eski fiyatı deal_price'ta durur.
alter table campaigns alter column percent drop not null;
alter table campaigns add column kind text not null default 'percent' check (kind in ('percent', 'deal', 'gift')), add column buy_qty int, add column pay_qty int, add column gift_qty int,
  add column product_id uuid references products(id), add column gift_product_id uuid references products(id),
  add check (kind <> 'percent' or percent is not null), add check (kind <> 'deal' or (buy_qty between 2 and 50 and pay_qty between 1 and buy_qty - 1)),
  add check (kind <> 'gift' or (buy_qty between 1 and 50 and gift_qty between 1 and 20 and gift_product_id is not null));
alter table order_items add column deal_id uuid, add column deal_price int;
