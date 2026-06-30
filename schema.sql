-- Выполнить в Supabase SQL editor (можно в том же проекте, что и AVENOIR-приложение —
-- это отдельная таблица, она никак не пересекается с каталогом/заказами).

create table if not exists intercompany_ledger (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id bigint not null,           -- telegram id того, кто внёс запись
  user_name text,                    -- имя/username для истории
  type text not null,                -- courier | expense | transfer_to_gne | transfer_from_gne
  affects_balance boolean not null default false,
  direction text,                    -- to_gne | from_gne | null
  currency text not null,            -- KZT | USD | KRW
  amount numeric not null check (amount > 0),
  comment text,
  deleted boolean not null default false
);

create index if not exists idx_ledger_not_deleted on intercompany_ledger (deleted, created_at desc);
