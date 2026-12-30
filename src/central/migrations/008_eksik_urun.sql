-- Şubenin onaylarken çıkardığı ürünler; platforma bildirilir.
alter table web_orders add column platform_missing jsonb;
