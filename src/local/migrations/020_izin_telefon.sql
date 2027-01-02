-- İzin istekleri ve personelin kendi telefonundan açtığı sayfanın anahtarı (yalnız özeti tutulur).
create table leave_requests (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users(id), kind text not null check (kind in ('off', 'annual', 'sick')),
  from_day date not null, to_day date not null, note text not null default '', status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by text, created_at timestamptz not null default now(), decided_at timestamptz, check (to_day >= from_day)
);
create index leave_requests_user on leave_requests(user_id, created_at);
create table staff_links (user_id uuid primary key references users(id), token_hash text not null unique, created_at timestamptz not null default now());
