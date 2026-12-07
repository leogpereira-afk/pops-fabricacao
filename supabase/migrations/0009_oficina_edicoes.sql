-- A linha seleciona uma edição completa de objetos imutáveis no bucket privado.
-- A edição "original" corresponde aos caminhos de raiz já publicados.
create table if not exists public.pops_oficina_publicacao (
  id boolean primary key default true check (id),
  atual text not null check (length(atual) between 1 and 64 and atual ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  anterior text check (anterior <> atual and length(anterior) between 1 and 64 and anterior ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
alter table public.pops_oficina_publicacao enable row level security;
revoke all on public.pops_oficina_publicacao from public, anon, authenticated;
grant select on public.pops_oficina_publicacao to service_role;
insert into public.pops_oficina_publicacao (id, atual) values (true, 'original') on conflict (id) do nothing;
