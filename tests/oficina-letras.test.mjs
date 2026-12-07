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
