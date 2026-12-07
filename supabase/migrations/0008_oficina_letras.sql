-- Pacote didático privado. A função da Escola assina os arquivos após verificar
-- o crachá. Nenhuma política de leitura anônima ou de gravação pelo app.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pops-escola-letras', 'pops-escola-letras', false, 52428800,
  array['application/json','application/pdf','video/mp4','image/jpeg','image/png','image/webp','text/vtt']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- A política só restringe o novo bucket; o serviço da Escola assina as leituras.
-- Continua valendo se outro aplicativo adicionar políticas permissivas no futuro.
do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'pops_letras_somente_servidor'
  ) then
    create policy pops_letras_somente_servidor on storage.objects as restrictive
      for all to anon, authenticated
      using (bucket_id is distinct from 'pops-escola-letras')
      with check (bucket_id is distinct from 'pops-escola-letras');
  end if;
end $$;
