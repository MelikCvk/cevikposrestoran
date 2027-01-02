-- Kasa kapanışında kart toplamı da sayılır. Boş: sayılmadı.
alter table cash_shifts add column expected_card int, add column counted_card int;
-- Ürünün içindekileri, alerjenleri ve kalorisi. allergens boş (null): bilgi girilmedi; '[]': listedeki alerjenlerden hiçbiri yok.
alter table products add column contents text not null default '', add column allergens jsonb, add column kcal int check (kcal >= 0),
  add column half_price int check (half_price >= 0); -- yarım porsiyon fiyatı; boş: yarım satılmaz
-- Ödemeyi kasadan başka cihaz (garson telefonu) başlattıysa para çekmecesi açılmaz.
alter table fiscal_jobs add column from_till boolean not null default true;
