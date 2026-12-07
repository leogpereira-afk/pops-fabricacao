import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('ativação confere lote completo, é atômica, repetível e aceita volta condicional', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(),'pops-oficina-'));
  const db = new PGlite();
  try {
    const src=path.join(tmp,'fontes'), destino=path.join(tmp,'preparada');
    await fs.mkdir(src);
    const lesson={id:'exemplo',title:'Exemplo local',duration:10,chapters:[{start:0,title:'Abertura'}],
      quiz:[{question:'Pergunta fictícia'}],video:'aulas/exemplo.mp4',captions:'aulas/exemplo.vtt',poster:'aulas/exemplo.jpg'};
    await fs.writeFile(path.join(src,'aulas.json'),JSON.stringify({version:1,lessons:[lesson]}));
    for(const n of ['mp4','jpg']) await fs.writeFile(path.join(src,'exemplo.'+n),'conteudo ficticio');
    await fs.writeFile(path.join(src,'exemplo.vtt'),'WEBVTT\n\n');
    const pdf=path.join(src,'folha.pdf');await fs.writeFile(pdf,'%PDF-1.4 exemplo');
    execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/preparar-oficina.mjs',import.meta.url)),'teste-2','original',src,pdf,pdf,destino]);
    await db.exec('create role anon;create role authenticated;create role service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(bucket_id text,name text,metadata jsonb);');
    for(const n of ['0008_oficina_letras.sql','0009_oficina_edicoes.sql']) await db.exec(await fs.readFile(new URL('../supabase/migrations/'+n,import.meta.url),'utf8'));
    const suporte=path.join(destino,'controle','teste-2');
    const ativar=await fs.readFile(path.join(suporte,'ativar.sql'),'utf8'), voltar=await fs.readFile(path.join(suporte,'reverter.sql'),'utf8');
    const atual=async()=>(await db.query('select atual,anterior from public.pops_oficina_publicacao')).rows[0];
    const lote=JSON.parse(await fs.readFile(path.join(suporte,'inventario.json'),'utf8'));
    assert.equal(lote.length,6);
    assert.deepEqual(await atual(),{atual:'original',anterior:null});
    await assert.rejects(db.exec(ativar),/divergentes/);
    for(const i of lote) await db.query('insert into storage.objects values ($1,$2,$3)', ['pops-escola-letras','edicoes/teste-2/'+i.nome,{size:i.bytes,mimetype:i.mime,eTag:'"'+i.multipart+'"'}]);
    await db.query("update storage.objects set metadata=metadata||'{\"eTag\":\"corrompido\"}' where name='edicoes/teste-2/manual.pdf'");
    await assert.rejects(db.exec(ativar),/divergentes/);
    assert.equal((await atual()).atual,'original');
    await db.query("update storage.objects set metadata=metadata||jsonb_build_object('eTag',$1::text) where name='edicoes/teste-2/manual.pdf'",[lote.find(i=>i.nome==='manual.pdf').md5]);
    await db.exec(ativar);await db.exec(ativar);
    assert.deepEqual(await atual(),{atual:'teste-2',anterior:'original'});
    await db.exec(voltar);await db.exec(voltar);
    assert.deepEqual(await atual(),{atual:'original',anterior:null});
    await db.exec("update public.pops_oficina_publicacao set atual='outra' where id");
    await assert.rejects(db.exec(ativar),/edição ativa mudou/);
    await assert.rejects(db.exec(voltar),/anterior mudou/);
    const q=await db.query("select has_table_privilege('anon','public.pops_oficina_publicacao','select') as anon,has_table_privilege('authenticated','public.pops_oficina_publicacao','update') as gravar,has_table_privilege('service_role','public.pops_oficina_publicacao','select') as servidor");
    assert.deepEqual(q.rows[0],{anon:false,gravar:false,servidor:true});
  } finally {
    await db.close();
    await fs.rm(tmp,{recursive:true,force:true});
  }
});
