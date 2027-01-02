-- Şubelerin gönderdiği vardiya ve mesai özeti, izin istekleri, personelin telefon sayfası anahtarları.
create table staff_snapshots (restaurant_id uuid primary key references restaurants(id) on delete cascade, data jsonb not null, updated_at timestamptz not null default now());
create table staff_links (token_hash text primary key, restaurant_id uuid not null references restaurants(id) on delete cascade, user_id uuid not null);
create index staff_links_branch on staff_links(restaurant_id);
create table leave_requests (
  id uuid primary key, restaurant_id uuid not null references restaurants(id) on delete cascade, user_id uuid not null, kind text not null check (kind in ('off', 'annual', 'sick')),
  from_day date not null, to_day date not null, note text not null default '', status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')), decided_by text, created_at timestamptz not null default now()
);
create index leave_requests_branch on leave_requests(restaurant_id, created_at);
