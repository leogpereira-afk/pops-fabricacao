import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { Element, esperar } from './escola-tela-harness.mjs';

// Entrada da equipe com Google. O crachá do aluno (pops_cracha_aluno) não entra.
// Nomes e tokens são fictícios.
const ler = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const appFonte = ler('app.js');
const CLIENT = '1234567890.apps.googleusercontent.com';

function entrada(opcoes = {}) {
  const mem = new Map(Object.entries(opcoes.inicial || {}));
  const pedidos = [];
  const gis = {
    initialize(o) { this.cb = o.callback; this.init = o; },
    prompt(fn) {
      this.promptou = true;
      if (opcoes.silencio === 'credencial') this.cb({ credential: 'id-token-ficticio' });
      else if (opcoes.silencio === 'nao') fn({ isNotDisplayed() { return true; }, isSkippedMoment() { return false; }, isDismissedMoment() { return false; } });
    },
    cancel() { this.cancelou = true; },
    disableAutoSelect() { this.desligou = true; },
  };
  const fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    pedidos.push([url, body.action]);
    if (body.action === 'configGoogle') return { ok: true, status: 200, json: async () => ({ clientId: opcoes.clientId === undefined ? CLIENT : opcoes.clientId }) };
    const resp = opcoes.resposta || { ok: true, crachas: { pops: { token: 'pops-ficticio' }, painel: { token: 'nao-gravar' } } };
    const status = opcoes.status || (resp.ok ? 200 : 401);
    return { ok: status < 400, status, json: async () => resp };
  };
  const ctx = {
    document: { head: { appendChild() {} }, createElement: () => ({}) },
    localStorage: { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) },
    fetch, setTimeout: (fn, ms) => (ms >= 8000 ? setTimeout(fn, 0) : setTimeout(fn, ms || 0)), clearTimeout,
  };
  ctx.window = ctx;
  ctx.google = { accounts: { id: gis } };
  vm.createContext(ctx);
  vm.runInContext(ler('entrada-google.js'), ctx);
  return { EG: ctx.EntradaGoogle, mem, pedidos, gis };
}

test('trecho grava só o crachá pops e não mexe no do aluno', async () => {
  const h = entrada({ silencio: 'credencial', inicial: { pops_cracha_aluno: 'aluno-fica', impresilk_google_sem_auto: '' } });
  h.mem.delete('impresilk_google_sem_auto');
  const r = await h.EG.entrarSistema('pops', 'pops_cracha');
  assert.equal(r.token, 'pops-ficticio');
  assert.equal(h.mem.get('pops_cracha'), 'pops-ficticio');
  assert.equal(h.mem.get('pops_cracha_aluno'), 'aluno-fica');
  assert.equal(h.mem.has('painel'), false);
  assert.equal(h.pedidos.some(([, a]) => a === 'entrarGoogle'), true);
  assert.match(h.pedidos[0][0], /\/acesso-entrar$/);
  assert.equal(h.gis.init.auto_select, true);
  assert.equal(h.gis.init.use_fedcm_for_prompt, true);
});

test('crachá já guardado, saída explícita ou client id vazio não chamam o Google', async () => {
  const ja = entrada({ inicial: { pops_cracha: 'ja-tem' } });
  assert.equal((await ja.EG.entrarSistema('pops', 'pops_cracha')).token, 'ja-tem');
  assert.equal(ja.pedidos.length, 0);
  const saiu = entrada({ inicial: { impresilk_google_sem_auto: '1' } });
  assert.equal((await saiu.EG.entrarSistema('pops', 'pops_cracha')).motivo, 'sem-auto');
  assert.equal(saiu.pedidos.length, 0);
  const sem = entrada({ clientId: '' });
  assert.equal((await sem.EG.entrarSistema('pops', 'pops_cracha')).motivo, 'sem-client-id');
  assert.equal(sem.mem.has('pops_cracha'), false);
});

test('conta pendente não grava crachá; silêncio sem sessão também não', async () => {
  const pendente = entrada({ silencio: 'credencial', status: 401, resposta: { ok: false, motivo: 'pendente', erro: 'A direção ainda não aprovou.' }, inicial: { pops_cracha_aluno: 'aluno-fica' } });
  const r = await pendente.EG.entrarSistema('pops', 'pops_cracha');
  assert.equal(r.motivo, 'pendente');
  assert.equal(r.erro, 'A direção ainda não aprovou.');
  assert.equal(pendente.mem.has('pops_cracha'), false);
  assert.equal(pendente.mem.get('pops_cracha_aluno'), 'aluno-fica');
  const quieto = entrada({ silencio: 'nao' });
  assert.equal((await quieto.EG.entrarSistema('pops', 'pops_cracha')).motivo, 'silencio');
  assert.equal(quieto.gis.cancelou, true);
  assert.equal(quieto.mem.has('pops_cracha'), false);
});

test('o silêncio desiste em 8 segundos e Sair desliga a entrada automática', async () => {
  const h = entrada({ silencio: 'travar' });
  const r = await h.EG.entrarSistema('pops', 'pops_cracha');
  assert.equal(r.motivo, 'silencio');
  h.EG.aoSair();
  assert.equal(h.mem.get('impresilk_google_sem_auto'), '1');
  assert.equal(h.gis.desligou, true);
});

function tela({ sessao = null, auth = {}, google = null } = {}) {
  const app = new Element('main', { id: 'app' });
  const chamadas = [];
  let user = sessao ? structuredClone(sessao) : null;
  const STORE = {
    getUser: () => user, setUser: u => { chamadas.push(['setUser', u && structuredClone(u)]); user = u ? structuredClone(u) : null; return true; },
    resumoSync: () => ({ status: 'ok', pendentes: 0, naoGravados: 0 }), on() {}, col: () => [], um: () => null, getCFG: () => ({ setores: [] }), lastSync: () => null, getConhecimento: () => ({}),
    trySync: () => chamadas.push(['trySync']), pull: async () => { chamadas.push(['pull']); }, limparOutrosAlunos: () => chamadas.push(['limparOutrosAlunos']), descartarConta: () => chamadas.push(['descartarConta']),
    api: async () => ({ ok: true, vinculada: false }),
  };
  const AUTH = {
    temCracha: () => false, cracha: () => '', crachaDe: () => '', esquecer: () => chamadas.push(['esquecer']), esquecerAluno: () => chamadas.push(['esquecerAluno']),
    eu: async () => { chamadas.push(['eu']); return null; }, entrarAluno: async () => { throw new Error('não'); },
    loginRH: async (u, s) => { chamadas.push(['loginRH', u, s]); return { usuario: 'ana', nome: 'Ana', papel: 'equipe' }; },
    login: async (u, s) => { chamadas.push(['login', u, s]); return { usuario: u, nome: 'Ana', papel: 'equipe' }; },
    ...auth,
  };
  const gis = { initialize() {}, renderButton(el, op) { chamadas.push(['renderButton', op]); el.innerHTML = '<span class="google-falso">Google</span>'; }, cancel() {} };
  const window = {
    addEventListener() {}, scrollTo() {}, ESCOLA_TELA_VERSAO: 'teste', API_BASE: 'http://local.test',
    google: { accounts: { id: gis } },
    EDUCACAO: { estadoEnvio: () => ({}), limparCacheAparelho: () => chamadas.push(['limparCacheAparelho']), descartarEnvio: () => {}, render() {} },
  };
  if (google) window.EntradaGoogle = google;
  const documento = {
    title: '', head: { appendChild() {} }, createElement: t => new Element(t),
    querySelector: s => s === '#app' ? app : app.querySelector(s), querySelectorAll: s => app.querySelectorAll(s), addEventListener() {}, visibilityState: 'visible',
  };
  const ctx = vm.createContext({
    STORE, AUTH, document: documento, location: { hash: '#/', href: 'https://exemplo.test/pops/', origin: 'https://exemplo.test', pathname: '/pops/' }, URL, Date, crypto: webcrypto, console, navigator: {},
    setInterval() {}, setTimeout, clearTimeout, confirm: () => true, window,
  });
  vm.runInContext(appFonte.split("window.addEventListener('hashchange'")[0], ctx);
  const rodar = codigo => vm.runInContext(codigo, ctx);
  return { app, ctx, chamadas, rodar, user: () => user, gis };
}

function googleOk() {
  return { clientId: async () => CLIENT, entrarSistema: async () => ({ motivo: 'sem-auto' }), aoSair() { this.saiu = (this.saiu || 0) + 1; } };
}

test('sem o trecho, a senha da administração continua aberta como hoje', () => {
  const t = tela();
  t.rodar('renderLogin(document.querySelector("#app"))');
  assert.equal(t.app.querySelector('#lg-porta-aluno').attributes['aria-selected'], 'true');
  assert.equal(t.app.querySelector('#lg-abrir-senha'), null);
  assert.equal(t.app.querySelector('#lg-senha-bloco').hidden, false);
  assert.equal(t.app.querySelector('#lg-s').attributes.type, 'password');
  assert.doesNotMatch(t.app.textContent, /—/);
});

test('na administração o Google é a opção principal e a senha fica recolhida', async () => {
  const g = googleOk();
  const t = tela({ google: g });
  t.rodar('renderLogin(document.querySelector("#app"))');
  await esperar();
  assert.equal(t.app.querySelector('#lg-painel-aluno').hidden, false, 'a porta do aluno continua a primeira');
  t.app.querySelector('#lg-porta-adm').onclick();
  const link = t.app.querySelector('#lg-abrir-senha');
  assert.equal(link.textContent, 'Não tem Google? Entrar com usuário e senha');
  assert.equal(link.attributes.type, 'button');
  assert.equal(link.attributes['aria-expanded'], 'false');
  assert.equal(link.attributes['aria-controls'], 'lg-senha-bloco');
  assert.equal(t.app.querySelector('#lg-senha-bloco').hidden, true);
  assert.equal(t.chamadas.find(c => c[0] === 'renderButton')[1].locale, 'pt-BR');
  link.onclick();
  assert.equal(link.attributes['aria-expanded'], 'true');
  assert.equal(t.app.querySelector('#lg-senha-bloco').hidden, false);
  link.onclick();
  assert.equal(link.attributes['aria-expanded'], 'false');
  assert.equal(t.app.querySelector('#lg-senha-bloco').hidden, true);
});

test('se o botão do Google não carrega, a senha abre com um aviso', async () => {
  const t = tela({ google: { clientId: async () => '', entrarSistema: async () => ({}), aoSair() {} } });
  t.rodar('renderLogin(document.querySelector("#app"))');
  await esperar();
  t.app.querySelector('#lg-porta-adm').onclick();
  assert.equal(t.app.querySelector('#lg-abrir-senha').attributes['aria-expanded'], 'true');
  assert.equal(t.app.querySelector('#lg-senha-bloco').hidden, false);
  assert.match(t.app.querySelector('#lg-google-aviso').textContent, /Não consegui carregar o botão do Google/);
});

test('usuário e senha da equipe seguem iguais, com a senha aberta pelo link', async () => {
  const t = tela({ google: googleOk() });
  t.rodar('renderLogin(document.querySelector("#app"))');
  await esperar();
  t.app.querySelector('#lg-porta-adm').onclick();
  t.app.querySelector('#lg-abrir-senha').onclick();
  t.app.querySelector('#lg-u').value = 'ana';
  t.app.querySelector('#lg-s').value = 'ficticia';
  await t.app.querySelector('#lg-form').onsubmit({ preventDefault() {} });
  await esperar();
  assert.deepEqual(t.chamadas.find(c => c[0] === 'loginRH'), ['loginRH', 'ana', 'ficticia']);
  assert.equal(t.user().origemLogin, 'rh');
  assert.equal(t.user().papel, 'equipe');
});

test('recusa do Google abre a senha e mostra a frase do servidor', () => {
  const t = tela({ google: googleOk() });
  t.ctx.window.__entradaGoogle = { motivo: 'pendente', erro: 'A direção ainda não aprovou.' };
  t.rodar('renderLogin(document.querySelector("#app"))');
  assert.equal(t.app.querySelector('#lg-porta-adm').attributes['aria-selected'], 'true');
  assert.equal(t.app.querySelector('#lg-senha-bloco').hidden, false);
  assert.match(t.app.querySelector('#lg-google-aviso').textContent, /A direção ainda não aprovou/);
  assert.equal(t.app.querySelector('#lg-painel-aluno').querySelector('#lg-id').attributes.inputmode, 'numeric');
});

test('Sair da equipe chama aoSair; Sair do aluno não', () => {
  const equipe = googleOk();
  const t = tela({ sessao: { usuario: 'ana', nome: 'Ana', papel: 'equipe', origemLogin: 'google' }, google: equipe });
  t.rodar('renderMenu(document.querySelector("#app"))');
  t.app.querySelector('#bt-sair').onclick();
  assert.equal(equipe.saiu, 1);
  assert.ok(t.chamadas.some(c => c[0] === 'esquecer'));
  assert.equal(t.chamadas.some(c => c[0] === 'esquecerAluno'), false);
  const aluno = googleOk();
  const a = tela({ sessao: { usuario: 'aluno:rh1', nome: 'Ana', papel: 'aluno', origemLogin: 'aluno', colaboradorId: 'rh1' }, google: aluno });
  a.rodar('renderMenu(document.querySelector("#app"))');
  a.app.querySelector('#bt-sair').onclick();
  assert.equal(aluno.saiu, undefined);
  assert.ok(a.chamadas.some(c => c[0] === 'esquecerAluno'));
  assert.equal(a.chamadas.some(c => c[0] === 'esquecer'), false);
});

test('botão do Google grava pops_cracha e não apaga o crachá do aluno', async () => {
  const mem = new Map([['pops_cracha_aluno', 'aluno-fica']]);
  const t = tela({ auth: { eu: async () => ({ usuario: 'ana', nome: 'Ana', papel: 'equipe' }) }, google: googleOk() });
  t.ctx.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
  t.ctx.fetch = async (url, opts) => {
    assert.match(url, /\/acesso-entrar$/);
    assert.equal(JSON.parse(opts.body).action, 'entrarGoogle');
    return { ok: true, status: 200, json: async () => ({ ok: true, crachas: { pops: { token: 'tok-google' } } }) };
  };
  await t.rodar('entrarPeloBotaoGoogle("id-token-ficticio")');
  await esperar();
  assert.equal(mem.get('pops_cracha'), 'tok-google');
  assert.equal(mem.get('pops_cracha_aluno'), 'aluno-fica');
  assert.equal(mem.has('impresilk_google_sem_auto'), false);
  assert.equal(t.user().origemLogin, 'google');
  assert.equal(t.user().usuario, 'ana');
});

function bootDe({ sessao = null, cracha = '', entrar, semAuto = false, relogio } = {}) {
  const ev = { entrando: 0, app: 0, aluno: 0, usuarios: [] };
  let token = cracha;
  let user = sessao;
  const AUTH = {
    temCracha: () => !!token, cracha: () => token, crachaDe: () => (sessao?.papel === 'aluno' ? 'aluno' : token),
    esquecer() { token = ''; ev.esqueceu = true; }, esquecerAluno() { ev.aluno++; },
    eu: async () => ({ usuario: 'ana', nome: 'Ana', papel: 'equipe' }),
  };
  const ctx = vm.createContext({
    SESSAO: sessao, ROTA: { nome: '' }, AUTH, navigator: {}, document: { addEventListener() {}, visibilityState: 'visible', querySelector: () => null },
    renderApp() { ev.app++; }, renderEntrando() { ev.entrando++; }, loginEmUso: () => false,
    STORE: { setUser: u => { user = u; ev.usuarios.push(u); return true; }, getUser: () => user, trySync() {}, pull: async () => {} },
    atualizarIdentidadeRH: async () => {}, setInterval() {}, setTimeout: relogio || setTimeout, clearTimeout: relogio ? () => {} : clearTimeout,
    ROTAS_DE_EDICAO: ['matriz'], window: { EntradaGoogle: entrar ? { entrarSistema: entrar } : undefined },
    localStorage: { getItem: k => (k === 'impresilk_google_sem_auto' && semAuto ? '1' : null), setItem() {}, removeItem() {} },
  });
  vm.runInContext('(function boot() {' + appFonte.split('(function boot() {')[1], ctx);
  return { ev, user: () => user, ctx };
}

test('abertura sem crachá entra pelo Google e grava a sessão da equipe', async () => {
  let token = '';
  let sistema = '', chave = '';
  const h = bootDe({
    entrar: async (s, c) => { sistema = s; chave = c; token = 'tok-google'; return { token: 'tok-google' }; },
  });
  h.ctx.AUTH.temCracha = () => !!token;
  h.ctx.AUTH.cracha = () => token;
  await esperar();
  assert.equal(sistema, 'pops');
  assert.equal(chave, 'pops_cracha');
  assert.equal(h.ev.entrando, 1);
  assert.equal(h.user().origemLogin, 'google');
  assert.equal(h.user().papel, 'equipe');
  assert.equal(h.ev.aluno, 0, 'não apaga o crachá do aluno');
});

test('sem sessão do Google a tela de entrada volta; aluno com sessão não tenta o Google', async () => {
  let token = '';
  const h = bootDe({ entrar: async () => ({ motivo: 'silencio' }) });
  h.ctx.AUTH.temCracha = () => !!token;
  await esperar();
  assert.equal(h.ev.entrando, 1);
  assert.equal(h.ev.app, 1);
  assert.equal(h.ctx.window.__entradaGoogle.motivo, 'silencio');
  assert.equal(h.user(), null);
  let chamou = false;
  const aluno = bootDe({ sessao: { usuario: 'aluno:rh1', nome: 'Ana', papel: 'aluno' }, entrar: async () => { chamou = true; return {}; } });
  await esperar();
  assert.equal(chamou, false);
  assert.equal(aluno.ev.entrando, 0);
  const teto = [];
  let token2 = '';
  const lento = bootDe({
    entrar: () => new Promise(() => {}),
    relogio: (fn, ms) => { if (ms === 8000) teto.push(fn); return 1; },
  });
  lento.ctx.AUTH.temCracha = () => !!token2;
  assert.equal(lento.ev.entrando, 1);
  assert.equal(lento.ev.app, 0);
  teto[0]();
  assert.equal(lento.ev.app, 1, 'oito segundos devolvem a tela de entrada');
});

test('o script do Google é deste repositório e entra no shell publicado', () => {
  assert.match(ler('index.html'), /<script src="\.\/entrada-google\.js"><\/script>/);
  assert.doesNotMatch(ler('index.html'), /painel-impresilk\/snippets/);
  assert.match(ler('sw.js'), /'\.\/entrada-google\.js'/);
  assert.match(ler('app.js'), /entrarSistema\('pops', 'pops_cracha'\)/);
  assert.match(ler('app.js'), /EntradaGoogle\.aoSair\(\)/);
});
