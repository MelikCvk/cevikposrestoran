-- Platform siparişi onaylanırken çıkarılan ürünler ([{line, qty}]) ve platformdan gelen, kasiyerin görmesi gereken uyarı.
alter table incoming_orders add column missing jsonb, add column notice text;
-- Tek işlemde gelen ürünler (QR, platform) adisyonda sipariş sırasıyla görünsün: now() hepsine aynı saati yazıyordu.
alter table order_items alter column created_at set default clock_timestamp();
