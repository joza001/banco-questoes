-- supabase.sql — cole no SQL Editor do Supabase e clique em Run.
-- Pode ser executado mais de uma vez sem erro.

create table if not exists public.respostas (
  id            uuid primary key default gen_random_uuid(),   -- gerado pelo app (evita duplicar ao sincronizar)
  user_id       uuid not null default auth.uid()
                  references auth.users (id) on delete cascade,
  question_id   text        not null,                          -- uid da questão em data/questoes.json
  materia       text        not null,
  assunto       text        not null,
  acertou       boolean     not null,
  resposta      text,                                          -- letra marcada (null em autoavaliação de discursiva)
  respondida_em timestamptz not null default now()
);

create index if not exists respostas_user_data_idx
  on public.respostas (user_id, respondida_em desc);
create index if not exists respostas_user_questao_idx
  on public.respostas (user_id, question_id);

-- Row Level Security: cada pessoa acessa somente as próprias linhas.
alter table public.respostas enable row level security;

drop policy if exists "respostas_select_proprias" on public.respostas;
create policy "respostas_select_proprias"
  on public.respostas for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "respostas_insert_proprias" on public.respostas;
create policy "respostas_insert_proprias"
  on public.respostas for insert
  to authenticated
  with check (auth.uid() = user_id);

-- O app usa upsert (insert ... on conflict), que exige também a política de update.
drop policy if exists "respostas_update_proprias" on public.respostas;
create policy "respostas_update_proprias"
  on public.respostas for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
