import test from 'node:test';
import assert from 'node:assert/strict';
import {backend, jwtAluno} from './helpers.mjs';

const catalogo = {action:'escola', operacao:'letras.catalogo'};
const midias = {action:'escola', operacao:'letras.midias', video:'aulas/01-teste.mp4', poster:'aulas/01-teste.jpg', captions:'aulas/01-teste.vtt'};

test('oficina emite endereços apenas para uma conta pessoal ativa da escola', async () => {
  const b = backend();
  const d = await b.call(catalogo);
  assert.equal(d.status, 200);
  assert.match(d.body.catalogo, /aulas%2Faulas.json$/);
  assert.match(d.body.manual, /manual.pdf$/);
  assert.match(d.body.moldes, /moldes.pdf$/);
  assert.equal((await b.call(catalogo, {}, {semCracha:true})).status, 401);
  assert.equal((await b.call(catalogo, {}, {semCracha:true,xToken:'maquina-ficticia'})).status, 401);
  assert.equal((await backend({revoked:true}).call(catalogo)).status, 401);
  assert.equal((await b.call(catalogo, {}, {token:jwtAluno({exp:1})})).status, 401);
  const ficha = {id:'rh1', nome:'Ana Fictícia', idPessoa:'100001', setor:'Produção'};
  const matricula = backend({tables:{registros:[{id:ficha.id, colecao:'colaboradores', apagado:false, registro:ficha}]}});
  assert.equal((await matricula.call(catalogo, {}, {token:jwtAluno()})).status, 200);
});

test('oficina assina só os três formatos de aula dentro do bucket dedicado', async () => {
  const b = backend();
  const r = await b.call(midias);
  assert.equal(r.status, 200);
  assert.equal(decodeURIComponent(r.body.captions).endsWith(midias.captions), true);
  for (const alterar of [{video:'aulas/../../outro.mp4'}, {poster:'modulo/privado.jpg'}, {captions:'aulas/segredo.txt'}]) {
    assert.equal((await b.call({...midias, ...alterar})).status, 400);
  }
});

test('catálogo novo fixa a edição e a mídia usa a mesma raiz durante a troca', async () => {
  const politica = {id:true,atual:'edicao-dois',anterior:'edicao-um'};
  const b = backend({tables:{pops_oficina_publicacao:[politica]}});
  for (const legado of [catalogo,midias]) {
    const r = await b.call(legado);
    assert.equal(r.status, 200);
    assert.doesNotMatch(decodeURIComponent(r.body.catalogo || r.body.video), /edicoes\//);
  }
  const docs = (await b.call({...catalogo,protocolo:2})).body;
  assert.equal(docs.edicao,'edicao-dois');
  for(const k of ['catalogo','manual','moldes']) assert.ok(decodeURIComponent(docs[k]).includes('edicoes/edicao-dois/'));
  for(const edicao of ['edicao-dois','edicao-um']) {
    const r = await b.call({...midias,edicao});
    assert.equal(r.status,200);
    for (const k of ['video','captions','poster']) assert.ok(decodeURIComponent(r.body[k]).includes('edicoes/'+edicao+'/aulas/'));
  }
  assert.equal((await b.call({...midias,edicao:'inedita'})).status,409);
  assert.equal((await b.call({...midias,edicao:'../inedita'})).status,400);
  assert.equal((await b.call({...catalogo,protocolo:2},{},{semCracha:true})).status,401);
  assert.equal((await b.call({...midias,edicao:'edicao-dois'},{},{semCracha:true,xToken:'maquina-ficticia'})).status,401);
  assert.equal((await backend().call({...catalogo,protocolo:2})).status,503);
  const ficha={id:'rh1',nome:'Pessoa Fictícia',idPessoa:'100001',setor:'Produção'};
  const aluno=backend({tables:{pops_oficina_publicacao:[politica],registros:[{id:ficha.id,colecao:'colaboradores',apagado:false,registro:ficha}]}});
  const opcoes={token:jwtAluno()};
  assert.equal((await aluno.call({...catalogo,protocolo:2},{},opcoes)).body.edicao,'edicao-dois');
  assert.equal((await aluno.call({...midias,edicao:'inedita'},{},opcoes)).status,409);
});
