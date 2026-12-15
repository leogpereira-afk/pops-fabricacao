// O HTML e as consultas são os da escola. O navegador, as pessoas e o
// servidor são fictícios. O relógio da rede avança quando o teste manda.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {telaEscola,esperar} from './escola-tela-harness.mjs';

const fonte=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
function bloco(de,ate){
  const i=fonte.indexOf(de),fim=fonte.indexOf(ate,i+1);
  assert.ok(i>=0 && fim>i);
  return fonte.slice(i,fim);
}
function pendente(){
  let resolver,recusar;
  const promessa=new Promise((resolve,reject)=>{resolver=resolve;recusar=reject;});
  return {promessa,resolver,recusar};
}
const biblioteca=podeGerir=>({ok:true,podeGerir,materiais:[],estudos:[],pessoas:[]});
const material=titulo=>({material:{id:'m1',titulo,versao:'1',tipo:'texto',paginas:['Teste'],objetivo:'Exemplo'}});
function ambiente({perfil='admin',travar='biblioteca'}={}){
  const t=telaEscola({sessao:{usuario:'teste',papel:perfil,pessoaRH:null}});
  const {ctx,app,acad,edu}=t;
  const espera=pendente(),pedidos=[];
  let user=ctx.SESSAO,travou=false;
  const consultar=(tipo,valor)=>{
    pedidos.push([tipo,ctx.SESSAO?.pessoaRH?.colaboradorId]);
    if(!travou && tipo===travar){travou=true;return espera.promessa;}
    return Promise.resolve(valor);
  };
  ctx.souAluno=()=>false;
  ctx.STORE.setUser=d=>{user=d;return true;};
  ctx.STORE.getUser=()=>user;
  ctx.STORE.api=(acao,p={})=>{
    if(acao==='identidadeRH')return consultar(acao,{vinculada:true,pessoa:{colaboradorId:'rh-exemplo'}});
    if(p.operacao==='academia.abrirMaterial')return consultar('material',material('Atual'));
    assert.equal(p.operacao,'academia.biblioteca');
    return consultar('biblioteca',biblioteca(perfil==='admin'));
  };
  edu.obterPainel=()=>consultar('painel',{});
  ctx.renderApp=()=>acad.render(app);
  vm.runInContext(bloco('async function conferirIdentidadeRH()', 'async function sincronizarAgora()'),ctx);
  const iniciar=async(nome='material-editor',id='novo')=>{
    t.rotear(nome,id);const aberta=ctx.renderApp();await esperar();return {aberta};
  };
  const conferir=async()=>{await ctx.conferirIdentidadeRH();await esperar();};
  return {...t,espera,pedidos,iniciar,conferir};
}

for(const travar of ['biblioteca','painel','material']){
  test('abre direto mesmo com o vínculo do RH mudando durante a consulta de '+travar,async()=>{
    const t=ambiente({travar});
    const {aberta}=await t.iniciar('material-editor',travar==='material'?'m1':'novo');
    await t.conferir();
    // Não é preciso aguardar o prazo da consulta antiga.
    const titulo=t.node('#ac-titulo');
    assert.ok(titulo,t.text().slice(0,200));
    titulo.value='Rascunho da pessoa';
    t.espera.resolver(travar==='material'?material('Conteúdo antigo'):biblioteca(true));
    await aberta;await t.conferir();
    assert.equal(t.node('#ac-titulo'),titulo);
    assert.equal(titulo.value,'Rascunho da pessoa');
    assert.deepEqual(t.pedidos.filter(x=>x[0]==='biblioteca').map(x=>x[1]),[undefined,'rh-exemplo']);
  });
}

test('não desenha o editor quando a nova consulta recusa a permissão',async()=>{
  const t=ambiente({perfil:'equipe'});
  const {aberta}=await t.iniciar();await t.conferir();
  t.espera.resolver(biblioteca(true));await aberta;
  assert.equal(t.node('#ac-editor'),null);
  assert.match(t.text(),/Área restrita/);
});

test('leitura de material reabre com o vínculo confirmado e descarta a resposta anterior',async()=>{
  const t=ambiente({travar:'material'});
  const {aberta}=await t.iniciar('material','m1');await t.conferir();
  t.espera.resolver(material('Conteúdo antigo'));await aberta;
  assert.match(t.text(),/Atual/);
  assert.doesNotMatch(t.text(),/Conteúdo antigo|Consultando os materiais/);
});

test('não mexe no texto que a pessoa já estava digitando quando o vínculo chega',async()=>{
  const t=ambiente({travar:'nada'});
  const {aberta}=await t.iniciar();await aberta;
  const titulo=t.node('#ac-titulo');titulo.value='Texto em andamento';
  await t.conferir();
  assert.equal(t.node('#ac-titulo'),titulo);
  assert.equal(titulo.value,'Texto em andamento');
  assert.equal(t.pedidos.filter(x=>x[0]==='biblioteca').length,1);
});

test('erro tardio de biblioteca não substitui a nova tela',async()=>{
  const t=ambiente();
  const {aberta}=await t.iniciar();
  t.rotear('pops');t.app.innerHTML='<div>Procedimentos</div>';
  t.espera.recusar(new Error('Consulta ultrapassada'));await aberta;
  assert.equal(t.text(),'Procedimentos');
});

test('troca de conta durante a consulta ao RH não leva o vínculo nem abre a ficha antiga',async()=>{
  const t=ambiente({travar:'identidadeRH'});
  const conferindo=t.conferir();
  t.ctx.SESSAO={usuario:'outra',papel:'equipe'};t.app.innerHTML='<div>Nova conta</div>';
  t.espera.resolver({vinculada:true,pessoa:{colaboradorId:'pessoa anterior'}});
  await conferindo;
  assert.equal(t.ctx.SESSAO.pessoaRH,undefined);
  assert.equal(t.text(),'Nova conta');
});

test('link de procedimento sem cópia neste aparelho mantém o destino até a sincronização',()=>{
  const t=ambiente();
  t.rotear('pop','p1');
  vm.runInContext(bloco('function renderPop(app)', '// A fabricação não é uma lista'),t.ctx);
  t.ctx.renderPop(t.app);
  assert.equal(t.ctx.location.hash,'#/pop/p1');
  assert.match(t.app.innerHTML,/href="#\/pops"/);
  assert.equal(t.node('#bt-li'),null);
});

test('a validação do acesso não carrega a ficha do perfil anterior para outro login ou papel',async()=>{
  for(const confirmado of [{usuario:'novo',papel:'admin'},{usuario:'teste',papel:'equipe'}]){
    const vinculo=pendente(),telas=[];
    let local={usuario:'teste',papel:'admin',pessoaRH:{colaboradorId:'rh-anterior'},identidadeConferida:true};
    const ctx=vm.createContext({
      navigator:{},document:{addEventListener(){}},setInterval(){},
      ROTA:{nome:'material-editor'},ROTAS_DE_EDICAO:['material-editor'],SESSAO:local,
      AUTH:{cracha:()=>'simulado',temCracha:()=>true,eu:async()=>confirmado},
      STORE:{setUser(x){local=x;return true;},getUser:()=>local,trySync(){},pull:async()=>{}},
      renderApp:()=>telas.push(ctx.SESSAO),atualizarIdentidadeRH:()=>vinculo.promessa
    });
    vm.runInContext(fonte.slice(fonte.indexOf('(function boot() {')),ctx);
    await esperar();
    assert.equal(telas.length,2);
    assert.equal(telas[1].usuario,confirmado.usuario);
    assert.equal(telas[1].papel,confirmado.papel);
    assert.equal(local.pessoaRH,undefined);
    assert.equal(local.identidadeConferida,undefined);
    vinculo.resolver();await esperar();
  }
});
