-- Şubeyi merkeze bağlayan tek kullanımlık kod. Kodun kendisi değil özeti tutulur.
create table activations (
  code_hash text primary key, restaurant_id uuid not null references restaurants(id) on delete cascade,
  trial_days int check (trial_days between 1 and 365), created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days', used_at timestamptz, key_hash text
);
create index activations_restaurant on activations(restaurant_id);
