-- Paket ve al götürde farklı KDV oranı. Boşsa ürünün tek oranı geçerlidir.
alter table products add column takeaway_vat_rate int check (takeaway_vat_rate between 0 and 100);
