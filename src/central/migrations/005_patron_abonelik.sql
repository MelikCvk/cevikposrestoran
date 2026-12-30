create table product_images (restaurant_id uuid not null references restaurants(id) on delete cascade, product_id uuid not null, hash text not null, data bytea not null, primary key (restaurant_id, product_id));
alter table restaurants add column paid_until date, add column monthly_fee int not null default 0 check (monthly_fee >= 0), add column contact text not null default '';
create table subscription_payments (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants(id), amount int not null check (amount >= 0),
  months int not null check (months between 1 and 36), paid_until date not null, note text not null default '', created_at timestamptz not null default now());
-- Restoran sahibinin telefondan baktığı hesap. Yalnızca bağlı olduğu şubeleri görür.
create table owners (id uuid primary key default gen_random_uuid(), username text not null unique, name text not null, password_hash text not null, active boolean not null default true);
create table owner_restaurants (owner_id uuid not null references owners(id) on delete cascade, restaurant_id uuid not null references restaurants(id) on delete cascade, primary key (owner_id, restaurant_id));
create table owner_sessions (token_hash text primary key, owner_id uuid not null references owners(id) on delete cascade, expires_at timestamptz not null);
