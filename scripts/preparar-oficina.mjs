// Prepara arquivos e SQL fora do Git. Não se conecta ao servidor nem ativa a edição.
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const raizGit = fileURLToPath(new URL('../', import.meta.url));
const [edicao, vigente, aulas, manual, moldes, saida] = process.argv.slice(2);
const slug = s => typeof s === 'string' && s.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
if (!slug(edicao) || !slug(vigente) || edicao === 'original' || edicao === vigente || !aulas || !manual || !moldes || !saida)
  throw Error('Uso: node scripts/preparar-oficina.mjs NOVA_EDICAO EDICAO_ATUAL PASTA_AULAS MANUAL.pdf MOLDES.pdf PASTA_PRIVADA');
await fs.mkdir(saida, {recursive:true});
const dentroDoGit = path.relative(await fs.realpath(raizGit), await fs.realpath(saida));
if (!dentroDoGit.startsWith('..'+path.sep) && dentroDoGit !== '..') throw Error('Escolha uma pasta privada fora do repositório.');
const destino = path.join(saida, 'edicoes', edicao);
const catalogoPath = path.join(aulas,'aulas.json');
const catalogo = JSON.parse(await fs.readFile(catalogoPath,'utf8'));
if (catalogo.version !== 1 || !catalogo.lessons?.length) throw Error('Catálogo inválido.');
const arquivos = new Map(), ids = new Set();
for (const aula of catalogo.lessons) {
  if (!/^[a-zA-Z0-9_-]{1,96}$/.test(aula.id) || ids.has(aula.id) || !aula.title || !aula.chapters?.length || !aula.quiz?.length || !(aula.duration > 0))
    throw Error('Identificador duplicado ou aula incompleta.');
  if (aula.pdfPage !== undefined && (!Number.isSafeInteger(aula.pdfPage) || aula.pdfPage < 1)) throw Error('Página de manual inválida.');
  if (aula.mixExample !== undefined) {
    const x = aula.mixExample;
    let fonte;
    try { fonte = new URL(x?.source); } catch { throw Error('Ficha técnica inválida na atividade de mistura.'); }
    if (fonte.protocol !== 'https:' || fonte.username || fonte.password || !x.product || x.basis !== 'volume' || x.unit !== 'mL' ||
        !Array.isArray(x.parts) || x.parts.length < 2 || !x.parts.every(c => typeof c?.label === 'string' && c.label.trim() && Number.isFinite(c.ratio) && c.ratio > 0) ||
        !Number.isFinite(x.parts.reduce((n,c) => n+c.ratio, 0))) throw Error('Exemplo volumétrico ou fonte inválidos.');
  }
  ids.add(aula.id);
  for (const [campo, ext] of [['video','mp4'],['captions','vtt'],['poster','(?:jpg|webp|png)']]) {
    const nome = aula[campo];
    if (!new RegExp('^aulas/[a-zA-Z0-9_-]{1,96}[.]'+ext+'$').test(nome)) throw Error('Caminho inválido de mídia.');
    arquivos.set(nome,path.join(aulas,path.basename(nome)));
  }
}
arquivos.set('manual.pdf',manual);
arquivos.set('moldes.pdf',moldes);
arquivos.set('aulas/aulas.json',catalogoPath);
const inventario = [];
const tipos = {mp4:'video/mp4',jpg:'image/jpeg',webp:'image/webp',png:'image/png',vtt:'text/vtt',pdf:'application/pdf',json:'application/json'};
const hash = (alg, b) => createHash(alg).update(b).digest();
for (const [nome,origem] of arquivos) {
  const conteudo = await fs.readFile(origem);
  if (conteudo.length < 8 || conteudo.length > 52428800) throw Error('Tamanho inválido para '+nome);
  const ext = path.extname(nome).slice(1);
  if (ext === 'pdf' && conteudo.subarray(0,5).toString() !== '%PDF-') throw Error('PDF inválido para '+nome);
  if (ext === 'vtt' && !conteudo.toString('utf8').replace(/^\uFEFF/, '').startsWith('WEBVTT')) throw Error('WebVTT inválido: '+nome);
  const local = path.join(destino,nome);
  await fs.mkdir(path.dirname(local),{recursive:true});
  try { await fs.writeFile(local,conteudo,{flag:'wx'}); }
  catch(e) {
    if (e.code !== 'EEXIST') throw e;
    if (!(await fs.readFile(local)).equals(conteudo)) throw Error('Arquivo já preparado com conteúdo diferente. Use outra pasta de staging: '+nome);
  }
  const partes = [];
  for (let i=0; i<conteudo.length; i+=6*1024*1024) partes.push(hash('md5',conteudo.subarray(i,i+6*1024*1024)));
  inventario.push({nome,bytes:conteudo.length,mime:tipos[ext],sha256:hash('sha256',conteudo).toString('hex'),
    md5:hash('md5',conteudo).toString('hex'),multipart:hash('md5',Buffer.concat(partes)).toString('hex')+'-'+partes.length});
}
const prefixo = 'edicoes/'+edicao+'/';
const sql = `do $publicar$
declare
  atual_antes text;
  arquivos_invalidos integer;
begin
  select atual into strict atual_antes from public.pops_oficina_publicacao where id for update;
  if atual_antes not in ('${vigente}','${edicao}') then
    raise exception 'A edição ativa mudou desde a preparação. Verifique antes de continuar.';
  end if;
  if not exists (select from storage.buckets where id='pops-escola-letras' and not public)
     or not exists (select from pg_policies where schemaname='storage' and tablename='objects' and policyname='pops_letras_somente_servidor' and permissive='RESTRICTIVE') then
    raise exception 'O bucket privado ou a política restritiva está indisponível.';
  end if;
  with esperado as (
    select * from jsonb_to_recordset($arquivos$${JSON.stringify(inventario)}$arquivos$::jsonb)
    as i(nome text, bytes bigint, mime text, md5 text, multipart text)
  ), recebido as (
    select substr(name,length('${prefixo}')+1) as nome, metadata from storage.objects
    where bucket_id='pops-escola-letras' and left(name,length('${prefixo}'))='${prefixo}' and name not like '%/.emptyFolderPlaceholder'
  )
  select count(*) into arquivos_invalidos from esperado e full join recebido r using(nome)
  where e.nome is null or r.nome is null or (r.metadata->>'size')::bigint is distinct from e.bytes
    or (r.metadata->>'mimetype') is distinct from e.mime
    or coalesce(trim(both '"' from r.metadata->>'eTag'),'') not in (e.md5,e.multipart);
  if arquivos_invalidos > 0 then raise exception 'Objetos ausentes, inesperados ou divergentes: %.', arquivos_invalidos; end if;
  if atual_antes <> '${edicao}' then
    update public.pops_oficina_publicacao set anterior=atual,atual='${edicao}' where id;
  end if;
end $publicar$;
select atual,anterior from public.pops_oficina_publicacao where id;
`;
const rollback = `do $reverter$
declare atual_antes text; anterior_antes text;
begin
  select atual,anterior into strict atual_antes,anterior_antes from public.pops_oficina_publicacao where id for update;
  if atual_antes = '${vigente}' then return; end if;
  if atual_antes <> '${edicao}' or anterior_antes is distinct from '${vigente}' then
    raise exception 'A edição ativa ou a anterior mudou. Verifique antes de reverter.';
  end if;
  update public.pops_oficina_publicacao set atual='${vigente}',anterior=null where id;
end $reverter$;
select atual,anterior from public.pops_oficina_publicacao where id;
`;
const suporte = path.join(saida,'controle',edicao);
await fs.mkdir(suporte,{recursive:true});
await fs.writeFile(path.join(suporte,'inventario.json'),JSON.stringify(inventario,null,2));
await fs.writeFile(path.join(suporte,'ativar.sql'),sql);
await fs.writeFile(path.join(suporte,'reverter.sql'),rollback);
console.log(JSON.stringify({edicao,objetos:inventario.length,bytes:inventario.reduce((n,i)=>n+i.bytes,0),destino,suporte}));
