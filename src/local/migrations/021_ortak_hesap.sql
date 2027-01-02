-- Firmanın öbür şubelerindeki puan ve veresiye. Yalnız merkezde ortak hesap açıksa dolar.
create table customer_pool (
  customer_id uuid primary key references customers(id), balance int not null default 0, points int not null default 0, credit_limit int not null default 0,
  share_points boolean not null, share_credit boolean not null
);
-- Öbür şubelerin bilgisi en son ne zaman tamdı.
create table customer_pool_seen (one boolean primary key default true check (one), at timestamptz not null);
insert into customer_pool_seen(at) values ('-infinity');
-- Müşterinin geçerli hesabı. strict: merkezle bağ 2 dakikadan eskiyse öbür şubelerin alacağı ve puanı sayılmaz, borcu ve harcaması yine sayılır.
create function customer_money(cid uuid, strict boolean default true) returns table(balance int, points int, credit_limit int, other_balance int, other_points int, stale boolean) language sql stable as $$
  select (own.b + o.b)::int, (own.p + o.p)::int, greatest(c.credit_limit, case when x.share_credit then x.credit_limit else 0 end), o.b, o.p, x.customer_id is not null and not f.fresh
  from customers c
    left join customer_pool x on x.customer_id = c.id
    cross join lateral (select coalesce((select sum(amount) from customer_ledger where customer_id = cid), 0) b, coalesce((select sum(amount) from points_ledger where customer_id = cid), 0) p) own
    cross join lateral (select not strict or exists (select 1 from customer_pool_seen where at > now() - interval '2 minutes') fresh) f
    cross join lateral (select case when not coalesce(x.share_credit, false) then 0 when f.fresh then x.balance else greatest(x.balance, 0) end b,
      case when not coalesce(x.share_points, false) then 0 when f.fresh then x.points else least(x.points, 0) end p) o
  where c.id = cid
$$;
