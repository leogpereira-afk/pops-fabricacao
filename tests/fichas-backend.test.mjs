import test from 'node:test';
import assert from 'node:assert/strict';
import {backend, jwtAluno} from './helpers.mjs';

const catalogo = {action:'escola', operacao:'fichas.catalogo'};
const abrir = {action:'escola', operacao:'fichas.abrir', id:'001'};
const caminho = url => decodeURIComponent(new URL(url).pathname).split('/signed/')[1];
const pasta = 'fichas/20261218-v1/';

test('fichas exigem conta pessoal ativa e preservam a entrada de aluno', async () => {
  const pessoa = {id:'rh1', nome:'Ana Fictícia', idPessoa:'100001', setor:'Produção'};
  const aluno = backend({tables:{registros:[{id:pessoa.id, colecao:'colaboradores', apagado:false, registro:pessoa}]}});
  const b = backend();
  for (const cmd of [catalogo, abrir]) {
    for(const extra of [{semCracha:true},{semCracha:true,xToken:'maquina-ficticia'},{token:jwtAluno({exp:1})}]) {
      assert.equal((await b.call(cmd, {}, extra)).status, 401);
    }
    assert.equal((await backend({revoked:true}).call(cmd)).status,401);
    assert.equal((await aluno.call(cmd, {}, {token:jwtAluno()})).status,200);
  }
  const r = await b.call(catalogo);
  assert.equal(r.status,200);
  assert.equal(caminho(r.body.catalogo),pasta+'catalogo.json');
  assert.equal(caminho(r.body.manual),pasta+'manual.pdf');
  assert.equal(r.body.video,undefined);
});

test('a escola resolve os caminhos dos 240 temas, vídeos e PDFs sem confiar em caminhos do cliente', async () => {
  const b=backend();
  const tamanhos=[20,20,20,20,20,20,20,20,16,12,12,16,12,12];
  let numero=0;
  for (const [indice,tamanho] of tamanhos.entries()) {
    const modulo=String(indice+1).padStart(2,'0');
    for (let i=0;i<tamanho;i++) {
      const id=String(++numero).padStart(3,'0');
      const r=await b.call({...abrir,id,video:'../segredo',modulo:99,edicao:'outra'});
      assert.equal(r.status,200);
      for(const [key,ext] of [['ficha','json'],['video','mp4'],['pdf','pdf']])
        assert.equal(caminho(r.body[key]),pasta+'aulas/'+id+'.'+ext);
      assert.equal(caminho(r.body.modulo),pasta+'modulos/'+modulo+'.pdf');
    }
  }
  assert.equal(numero,240);
  for(const id of ['000','241','999','00','01',1,['001'],null,'001/../','001.mp4',' 001','001\n'])
    assert.equal((await b.call({...abrir,id})).status,400);
});
