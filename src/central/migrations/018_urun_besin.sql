alter table products add column contents text, add column allergens jsonb, add column kcal int, add column half_price int;
alter table cash_shifts add column expected_card int, add column counted_card int;
