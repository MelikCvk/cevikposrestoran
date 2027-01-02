-- Banka hesapları: "Havale" ile yapılan ödemeler ana hesaptan düşer, diğer hareketler elle yazılır.
create table bank_accounts (id uuid primary key default gen_random_uuid(), name text not null, iban text not null default '', main boolean not null default false, active boolean not null default true, check (active or not main));
create unique index bank_accounts_main on bank_accounts(main) where main;
create unique index bank_accounts_name on bank_accounts(lower(name));
-- ref: hareketi doğuran kayıt (gider, çek, hesaplar arası aktarım). Kayıt silinince veya geri alınınca hareket de silinir.
create table bank_moves (
  id uuid primary key default gen_random_uuid(), account_id uuid not null references bank_accounts(id), amount int not null check (amount <> 0), day date not null,
  kind text not null check (kind in ('opening', 'pos', 'in', 'out', 'cash_in', 'cash_out', 'transfer', 'payment', 'cheque')),
  note text not null default '', ref uuid, user_id uuid references users(id), created_at timestamptz not null default now()
);
create index bank_moves_account on bank_moves(account_id, day);
create index bank_moves_ref on bank_moves(ref) where ref is not null;
-- given: bizim verdiğimiz, received: bize verilen. paid: bankadan ödendi/tahsil edildi, endorsed: tedarikçiye ciro edildi.
create table cheques (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('given', 'received')), type text not null check (type in ('cheque', 'note')),
  no text not null default '', bank text not null default '', party text not null, supplier_id uuid references suppliers(id), customer_id uuid references customers(id),
  amount int not null check (amount > 0), day date not null, due date not null,
  status text not null default 'open' check (status in ('open', 'paid', 'endorsed', 'bounced', 'cancelled')), endorsed_to uuid references suppliers(id), done_day date,
  note text not null default '', user_id uuid references users(id), created_at timestamptz not null default now()
);
create index cheques_due on cheques(due) where status = 'open';
