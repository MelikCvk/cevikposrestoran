-- KDV istisnalı (diplomatik) satış. saved: ürün satırı -> [KDV'li fiyat, KDV oranı]; istisna kaldırılınca geri yazılır. vat: alınmayan KDV.
create table tax_exempt (
  order_id uuid primary key references orders(id) on delete cascade, name text not null, doc_no text not null,
  saved jsonb not null, vat int not null, user_id uuid references users(id), created_at timestamptz not null default now()
);
