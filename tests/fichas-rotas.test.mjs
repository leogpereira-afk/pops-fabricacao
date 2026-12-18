import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { Element, esperar } from './escola-tela-harness.mjs';

const appFonte = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const aluno = {usuario:'aluno:rh1', nome:'Ana', papel:'aluno', colaboradorId:'rh1'};
const admin = {usuario:'admin-teste', nome:'Bia', papel:'admin'};

// A entrada e o roteador são os reais. Só os serviços e a página são fictícios.
async function tela(hash, {sessao = null, central = false} = {}) {
  const app = new Element('main', {id:'app'}), eventos = {}, acessos = [];
  let conta = sessao, mudanca, automaticas = 0, fechou = 0;
  const local = {hash,origin:'https://escola.test',pathname:'/pops-fabricacao/'};
  const STORE = {
    getUser: () => conta, setUser(s) { conta = s; return true; },
    on(nome, fn) { eventos[nome] = fn; }, col:()=>[], um:()=>null, getCFG:()=>({gestores:{},setores:[]}), getConhecimento:()=>({}),
    resumoSync:()=>({status:'ok'}), lastSync:()=>null, limparOutrosAlunos(){}, descartarConta(){},
    api:async()=>({vinculada:true, pessoa:{colaboradorId:'rh1'}}), trySync(){}, pull:async()=>{},
  };
  const AUTH = {
    entrarAluno:async()=>aluno, loginRH:async()=>admin, login:async()=>admin,
    esquecerAluno(){}, esquecer(){}, temCracha:()=>central, cracha:()=>central?'central':'',
    crachaDe:s=>s?.usuario, eu:async()=>admin,
  };
  const document = {querySelector:s=>s==='#app'?app:s==='#toasts'?{appendChild(){}}:app.querySelector(s),
    querySelectorAll:s=>app.querySelectorAll(s), addEventListener(){}, createElement:t=>new Element(t)};
  const window = {
    addEventListener(nome, fn) { if(nome==='hashchange') mudanca = fn; }, scrollTo(){},
    EntradaGoogle:{entrarSistema(){ automaticas++; }},
    POPS_ORGANIZACAO:{buscar:()=>[]}, ESCOLA_LETRAS:{limpar(){}, ligarDownload(n){assert.ok(n);}},
    EDUCACAO:{render(){}, limparCacheAparelho(){}, estadoGestao:()=>({}), estadoEnvio:()=>null},
    FICHAS:{abrir(el,id){ assert.equal(el,app); acessos.push([conta.papel,id]); }, fechar(){ fechou++; }},
  };
  const ctx = vm.createContext({window, document, STORE, AUTH, location:local, URL, navigator:{}, console, setTimeout(){}, setInterval(){}});
  vm.runInContext(appFonte,ctx);
  await esperar();
  return {app, acessos, local, automaticas:()=>automaticas, fechou:()=>fechou, eventos,
    ir(h){local.hash=h;mudanca();},
    async entrar(perfil) {
      if (perfil==='aluno') {
        app.querySelector('#lg-id').value='100001';app.querySelector('#lg-nome').value='ana';
        await app.querySelector('#lg-aluno').onsubmit({preventDefault(){}});
      } else {
        app.querySelector('#lg-porta-adm').onclick();
        app.querySelector('#lg-u').value='admin-teste';app.querySelector('#lg-s').value='teste';
        await app.querySelector('#lg-form').onsubmit({preventDefault(){}});
      }
      await esperar();
    }};
}

test('o link de uma ficha aguarda a entrada pessoal e conserva os zeros do número', async()=>{
  for (const perfil of ['aluno','admin']) {
    const t = await tela('#/fichas/021');
    assert.deepEqual(t.acessos,[]);
    assert.equal(t.app.querySelector('#lg-painel-aluno').hidden,false);
    assert.match(t.app.textContent,/ficha 021/i);
    assert.equal(t.automaticas(),0);
    await t.entrar(perfil);
    assert.equal(t.local.hash,'#/fichas/021');
    assert.deepEqual(t.acessos,[[perfil,'021']]);
    t.eventos.pull();
    assert.equal(t.acessos.length,1,'uma atualização não reinicia a aula');
    t.ir('#/pops');
    assert.equal(t.fechou(),1);
    assert.ok(t.app.querySelector('a[href="#/fichas"]'));
    assert.ok(t.app.querySelector('a[href="#/letras-caixa"]'));
    assert.match(t.app.textContent,/240 temas/);
  }
});

test('um crachá da Central confirmado no servidor abre o catálogo sem login automático no Google',async()=>{
  const t=await tela('#/fichas',{central:true});
  assert.equal(t.automaticas(),0);
  assert.deepEqual(t.acessos,[['admin','']]);
});

test('o aluno pode percorrer as fichas de 001 a 240 e sai sem deixar o leitor aberto',async()=>{
  const t=await tela('#/fichas/001',{sessao:aluno});
  t.ir('#/fichas/240');
  assert.deepEqual(t.acessos,[['aluno','001'],['aluno','240']]);
  t.eventos.sessao('Sessão encerrada');
  assert.equal(t.fechou(),1);
  assert.ok(t.app.querySelector('#lg-id'));
  await t.entrar('aluno');
  assert.equal(t.local.hash,'#/','a próxima pessoa não herda o último tema da sessão anterior');
});

test('números fora do catálogo e segmentos extras não são encaminhados ao leitor',async()=>{
  for (const id of ['000','241','1','021/240','1e2']) {
    const t=await tela('#/fichas/'+id,{sessao:aluno});
    assert.equal(t.local.hash,'#/fichas');
    assert.deepEqual(t.acessos,[]);
  }
});

test('crachá de aluno vencido no aparelho exige nova entrada antes de abrir a ficha',async()=>{
  const t=await tela('#/fichas/001',{sessao:{...aluno,validoAte:'2020-01-01'}});
  assert.deepEqual(t.acessos,[]);
  assert.ok(t.app.querySelector('#lg-id'));
  await t.entrar('aluno');
  assert.deepEqual(t.acessos,[['aluno','001']]);
});

test('crachá vencido no aparelho não repassa o endereço pessoal à próxima pessoa',async()=>{
  const t=await tela('#/perfil',{sessao:{...aluno,validoAte:'2020-01-01'}});
  assert.ok(t.app.querySelector('#lg-id'));
  await t.entrar('aluno');
  assert.equal(t.local.hash,'#/');
});

test('na entrada o atalho dos 240 temas preserva o formulário e aguarda o login pessoal',async()=>{
  for (const perfil of ['aluno','admin']) {
    const t=await tela('#/');
    const atalho=t.app.querySelector('#lg-fichas');
    assert.ok(atalho);
    assert.match(atalho.textContent,/240 temas e vídeos/);
    t.app.querySelector('#lg-id').value='123';
    atalho.onclick();
    assert.equal(t.app.querySelector('#lg-id').value,'123');
    assert.equal(atalho.attributes['aria-pressed'],'true');
    assert.deepEqual(t.acessos,[]);
    assert.equal(t.automaticas(),0);
    await t.entrar(perfil);
    assert.deepEqual(t.acessos,[[perfil,'']]);
    assert.equal(t.local.hash,'#/fichas');
  }
  const t=await tela('');
  const atalho=t.app.querySelector('#lg-fichas');
  atalho.onclick();
  atalho.onclick();
  await t.entrar('aluno');
  assert.equal(t.local.hash,'#/');
  assert.equal((await tela('#/fichas/240')).app.querySelector('#lg-fichas'),null);
});

test('o login seguido de hashchange faz uma só consulta do catálogo',async()=>{
  const fonte=fs.readFileSync(new URL('../escola-fichas.js',import.meta.url),'utf8');
  const app=new Element('main'), pedidos=[];
  const ctx=vm.createContext({
    window:{addEventListener(){}},document:{addEventListener(){}},location:{hash:'#/fichas'},
    STORE:{getUser:()=>aluno,api:async(_,args)=>{pedidos.push(args.operacao);return {ok:false};}},
    SESSAO:aluno,htmlTopo:()=>'',ligarTopo(){},AbortController
  });
  vm.runInContext(fonte,ctx);
  await Promise.all([ctx.window.FICHAS.abrir(app),ctx.window.FICHAS.abrir(app)]);
  assert.deepEqual(pedidos,['fichas.catalogo']);
  assert.ok(app.querySelector('button'),'a falha ainda oferece nova tentativa');
});
