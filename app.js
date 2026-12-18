// ============================================================================
// app.js — Pops & Fabricação · Impresilk
// POPs por setor (o procedimento oficial de cada área) + Jornadas de
// fabricação (trilhas passo a passo dos processos técnicos). Login pela
// Central de Acessos (mesma conta do Painel). Offline-first: lê na bancada
// sem sinal; leituras e progresso sobem quando a rede volta.
//
// Papéis: admin edita tudo e vê o mapa de treinamento; gestor edita os POPs
// do(s) setor(es) dele; equipe lê e registra leitura/progresso.
// ============================================================================

const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
const fmtData = iso => { if (!iso) return ''; const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T12:00:00' : iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR'); };
const fmtDataHora = iso => { if (!iso) return ''; const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T12:00:00' : iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };

let SESSAO = STORE.getUser();

// A estrutura da empresa (4 macroáreas × 21 setores e as 4 linhas de produção)
// vem do servidor, no cfg. O padrão abaixo é só o primeiro boot, antes do pull.
const AREAS_PADRAO = [
  { nome: 'Mercado e Vendas', ic: '📣', setores: ['Comercial', 'Marketing', 'Pós-venda'] },
  { nome: 'Criação e Engenharia', ic: '✏️', setores: ['Design de criação', 'Arte-final e pré-impressão', 'Projetos técnicos'] },
  { nome: 'Operações', ic: '🏭', setores: ['PCP e Expedição', 'Compras e almoxarifado', 'Impressão digital e recorte',
    'DTF UV e brindes', 'Corte de chapas e usinagem', 'Metalurgia', 'Pintura', 'Montagem de letras',
    'Portas de ACM', 'Acabamento', 'Instalação de placas'] },
  { nome: 'Apoio e Gestão', ic: '🧭', setores: ['Financeiro', 'RH e DP', 'TI e sistemas', 'Manutenção'] },
];
function areas() {
  const a = STORE.getCFG().areas;
  return (a && a.length ? a : AREAS_PADRAO);
}
function setores() {
  const cfg = STORE.getCFG();
  if (cfg.setores && cfg.setores.length) return cfg.setores;
  return areas().reduce((t, a) => t.concat(a.setores || []), []);
}
function areaDoSetor(setor) {
  return areas().find(a => (a.setores || []).some(x => norm(x) === norm(setor)));
}
function resumoDoSetor(setor) {
  return (STORE.getCFG().resumoSetor || {})[setor] || '';
}
function linhas() {
  const l = STORE.getCFG().linhas;
  return (l && l.length ? l.slice().sort((x, y) => (x.ordem || 0) - (y.ordem || 0)) : []);
}
function souAdmin() { return SESSAO && SESSAO.papel === 'admin'; }
// Aluno: entrou pelo ID do RH e primeiro nome. Alcança o próprio aprendizado e a
// leitura dos POPs, jornadas e treinamentos; nada de gestão (o servidor confere).
function souAluno() { return !!SESSAO && SESSAO.papel === 'aluno'; }
function meusSetores() {
  if (souAdmin()) return setores();
  const g = (STORE.getCFG().gestores || {})[norm(SESSAO && SESSAO.usuario)] || [];
  return SESSAO && SESSAO.papel === 'gestor' ? g : [];
}
function possoEditar(pop) { return souAdmin() || meusSetores().some(s => norm(s) === norm(pop.setor)); }

/* ══════════ toasts e modal ══════════ */
function toast(msg, tipo) {
  const t = document.createElement('div');
  t.className = 'toast' + (tipo ? ' ' + tipo : '');
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), 4200);
}
function associarRotulos(raiz) {
  $$('.campo', raiz).forEach(campo => {
    const rotulo = $('label', campo), controle = $('input:not([type=checkbox]), select, textarea', campo);
    if (rotulo && controle && !rotulo.htmlFor) {
      if (!controle.id) controle.id = 'campo-' + uuid();
      rotulo.htmlFor = controle.id;
    }
  });
}
function abrirModal(html) {
  const veu = document.createElement('dialog');
  veu.className = 'veu';
  veu.innerHTML = '<div class="modal">' + html + '</div>';
  veu.setAttribute('aria-label', $('h3', veu)?.textContent || 'Detalhes');
  const remover = veu.remove.bind(veu);
  veu.remove = () => { veu.close(); remover(); };
  veu.addEventListener('cancel', e => { e.preventDefault(); veu.remove(); });
  veu.onclick = e => { if (e.target === veu) veu.remove(); };
  $('#overlays').appendChild(veu);
  associarRotulos(veu); veu.showModal();
  return veu;
}
function salvarLocal(colecao, registro) {
  if (['leituras','progresso'].includes(colecao) && !podeRegistrarAprendizado()) {
    toast('Para registrar seu aprendizado, a gestão precisa conferir seu vínculo com o RH.', 'erro'); return false;
  }
  if (STORE.salvar(colecao, registro)) return true;
  toast('Não foi possível guardar a alteração neste aparelho. Libere espaço e tente novamente.', 'erro'); return false;
}
function arquivarLocal(colecao, id) {
  if (STORE.apagar(colecao, id)) return true;
  toast('Não foi possível guardar esta alteração. O item foi mantido.', 'erro'); return false;
}
function mensagemSalvo() { return 'Salvo neste aparelho · aguardando sincronização'; }
function etapasFeitas(j, pr) { return (j.etapas || []).filter(e => !!pr?.etapas?.[e.id]).length; }
function expiracaoTreinamento(t, em) {
  if (!t?.validadeMeses || !em) return null;
  const d = new Date(em), dia = d.getDate();
  if (!Number.isFinite(d.getTime())) return null;
  d.setDate(1); d.setMonth(d.getMonth() + Number(t.validadeMeses));
  const fim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(dia, fim)); return d;
}

/* ══════════ blocos: dado ↔ tela ↔ texto do editor ══════════
   O conteúdo de POPs e etapas é uma lista de blocos:
   {tipo:'paragrafo'|'subtitulo'|'passos'|'lista'|'destaque'|'alerta'|'checklist', texto|itens}
   (o MESMO formato dos 5 POPs que vieram do RH — eles migram sem conversão).
   No editor vira texto simples: "## Sub", "1. passo", "- item", "! destaque",
   "!! alerta", "[ ] item de checklist", linha solta = parágrafo. */
function blocosParaHtml(blocos) {
  return (blocos || []).map(b => {
    if (b.tipo === 'subtitulo') return '<div class="bloco-sub">' + esc(b.texto) + '</div>';
    if (b.tipo === 'passos') return '<ol class="bloco-passos">' + (b.itens || []).map(i => '<li>' + esc(i) + '</li>').join('') + '</ol>';
    if (b.tipo === 'lista') return '<ul class="bloco-lista">' + (b.itens || []).map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>';
    if (b.tipo === 'destaque') return '<div class="bloco-destaque">' + esc(b.texto) + '</div>';
    if (b.tipo === 'alerta') return '<div class="bloco-alerta">⚠️ ' + esc(b.texto) + '</div>';
    if (b.tipo === 'checklist') return '<div class="bloco-check">' + (b.itens || []).map(i =>
      '<label><input type="checkbox"><span>' + esc(i) + '</span></label>').join('') + '</div>';
    return '<p class="bloco-par">' + esc(b.texto) + '</p>';
  }).join('');
}
function blocosParaTexto(blocos) {
  return (blocos || []).map(b => {
    if (b.tipo === 'subtitulo') return '## ' + b.texto;
    if (b.tipo === 'passos') return (b.itens || []).map((i, n) => (n + 1) + '. ' + i).join('\n');
    if (b.tipo === 'lista') return (b.itens || []).map(i => '- ' + i).join('\n');
    if (b.tipo === 'destaque') return '! ' + b.texto;
    if (b.tipo === 'alerta') return '!! ' + b.texto;
    if (b.tipo === 'checklist') return (b.itens || []).map(i => '[ ] ' + i).join('\n');
    return b.texto || '';
  }).join('\n\n');
}
function textoParaBlocos(txt) {
  const out = [];
  let grupo = null; // {tipo, itens}
  const fechar = () => { if (grupo) { out.push(grupo); grupo = null; } };
  for (const linhaCrua of String(txt || '').split('\n')) {
    const l = linhaCrua.trim();
    if (!l) { fechar(); continue; }
    let m;
    if ((m = l.match(/^##\s+(.*)/))) { fechar(); out.push({ tipo: 'subtitulo', texto: m[1] }); }
    else if ((m = l.match(/^!!\s+(.*)/))) { fechar(); out.push({ tipo: 'alerta', texto: m[1] }); }
    else if ((m = l.match(/^!\s+(.*)/))) { fechar(); out.push({ tipo: 'destaque', texto: m[1] }); }
    else if ((m = l.match(/^\[[ xX]?\]\s+(.*)/))) {
      if (!grupo || grupo.tipo !== 'checklist') { fechar(); grupo = { tipo: 'checklist', itens: [] }; }
      grupo.itens.push(m[1]);
    } else if ((m = l.match(/^\d+[.)]\s+(.*)/))) {
      if (!grupo || grupo.tipo !== 'passos') { fechar(); grupo = { tipo: 'passos', itens: [] }; }
      grupo.itens.push(m[1]);
    } else if ((m = l.match(/^[-•]\s+(.*)/))) {
      if (!grupo || grupo.tipo !== 'lista') { fechar(); grupo = { tipo: 'lista', itens: [] }; }
      grupo.itens.push(m[1]);
    } else { fechar(); out.push({ tipo: 'paragrafo', texto: l }); }
  }
  fechar();
  return out;
}

/* ══════════ enviar por WhatsApp ══════════ */
// O POP mora no app (é lá que ele fica versionado e a leitura fica registrada),
// mas a conversa da empresa acontece no WhatsApp. Este botão faz a ponte: manda
// o TRECHO que interessa agora — "olha o ponto de atenção antes de sair" — com
// o link para abrir o resto no app. Sem número de telefone: quem escolhe o
// destinatário é o próprio WhatsApp, com os contatos do aparelho.
const LINK_APP = new URL(location.pathname, location.origin).href;

// Formatação do WhatsApp: *negrito*, e nada de HTML.
function blocosParaWhats(blocos) {
  return (blocos || []).map(b => {
    if (b.tipo === 'subtitulo') return '*' + b.texto + '*';
    if (b.tipo === 'passos') return (b.itens || []).map((i, n) => (n + 1) + '. ' + i).join('\n');
    if (b.tipo === 'lista') return (b.itens || []).map(i => '• ' + i).join('\n');
    if (b.tipo === 'checklist') return (b.itens || []).map(i => '☐ ' + i).join('\n');
    if (b.tipo === 'destaque') return '👉 ' + b.texto;
    if (b.tipo === 'alerta') return '⚠️ ' + b.texto;
    return b.texto || '';
  }).filter(Boolean).join('\n\n');
}

// Fatia o conteúdo em seções pelos subtítulos — são elas que viram as opções
// de envio ("Passo a passo", "Pontos de atenção", "Checklist final"...).
function secoesDe(blocos) {
  const out = [];
  let atual = { titulo: 'Início', blocos: [] };
  (blocos || []).forEach(b => {
    if (b.tipo === 'subtitulo') {
      if (atual.blocos.length) out.push(atual);
      atual = { titulo: b.texto, blocos: [] };
    } else atual.blocos.push(b);
  });
  if (atual.blocos.length) out.push(atual);
  return out;
}

const LIMITE_WHATS = 1500;   // acima disso a mensagem vira parede no celular

function abrirEnviarWhats(item, tipo) {
  const rota = tipo === 'pop' ? '#/pop/' : tipo === 'treinamento' ? '#/treinamento/' : '#/jornada/';
  const link = LINK_APP + rota + encodeURIComponent(item.id);
  const cab = '*' + (item.codigo ? item.codigo + ' · ' : '') + item.titulo + '*' +
    (item.setor ? '\n_' + item.setor + ' · v' + (item.versao || '1.0') + '_' : '');
  const secoes = secoesDe(item.blocos);
  const opcoes = [{ k: 'resumo', rot: '📌 Resumo + link (recomendado)', corpo: item.objetivo || item.resumo || '' }]
    .concat(item.epis && item.epis.length ? [{ k: 'epi', rot: '🦺 EPIs obrigatórios', corpo: '*EPIs obrigatórios*\n' + item.epis.map(e => '• ' + e).join('\n') }] : [])
    .concat(secoes.map((sc, i) => ({ k: 's' + i, rot: '📄 ' + sc.titulo, corpo: '*' + sc.titulo + '*\n' + blocosParaWhats(sc.blocos) })))
    .concat([{ k: 'tudo', rot: '📚 O conteúdo inteiro', corpo: blocosParaWhats(item.blocos) }]);

  const m = abrirModal(
    '<h3>Enviar por WhatsApp</h3>' +
    '<p class="dica">Escolha o que mandar. O link para abrir no app vai junto, assim quem recebe lê a versão sempre atualizada.</p>' +
    '<div class="campo"><label>Recado (opcional)</label>' +
    '<input type="text" id="wa-nota" placeholder="Ex.: Marcos, confere isso antes de sair"></div>' +
    '<div class="campo"><label>O que enviar</label><div id="wa-ops">' +
    opcoes.map(o => '<button class="botao suave largo" style="margin-bottom:8px;text-align:left" data-wa="' + o.k + '">' +
      esc(o.rot) + '</button>').join('') + '</div></div>' +
    '<div class="acoes-modal"><button class="botao fantasma btn-fechar">Cancelar</button></div>'
  );
  $('.btn-fechar', m).onclick = () => m.remove();
  $$('[data-wa]', m).forEach(b => b.onclick = () => {
    const o = opcoes.find(x => x.k === b.dataset.wa);
    const nota = ($('#wa-nota', m).value || '').trim();
    let corpo = o.corpo || '';
    let cortado = false;
    if (corpo.length > LIMITE_WHATS) { corpo = corpo.slice(0, LIMITE_WHATS).replace(/\s+\S*$/, ''); cortado = true; }
    const txt = [
      nota, cab, corpo,
      cortado ? '_(trecho: o conteúdo completo está no app)_' : '',
      'Abrir no app: ' + link,
    ].filter(Boolean).join('\n\n');
    // wa.me SEM número: o próprio WhatsApp pergunta para quem — nenhum telefone
    // sai do RH para cá, e quem escolhe o destinatário é quem está enviando.
    window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank', 'noopener');
    m.remove();
  });
}

/* ══════════ leituras e progresso ══════════ */
function registroDaPessoa(colecao, prefixo, campo, refId, usuario) {
  const u=norm(usuario), pessoa=u===norm(SESSAO?.usuario)?minhaPessoa():pessoas().find(p=>norm(p.usuario)===u);
  const rhId=pessoa?.colaboradorId;
  const atuais=STORE.col(colecao).filter(r=>r[campo]===refId && (rhId?r.colaboradorId===rhId || (!r.colaboradorId && norm(r.usuario)===u):norm(r.usuario)===u));
  atuais.sort((a,b)=>String(b.em || b.atualizadoEm || '').localeCompare(String(a.em || a.atualizadoEm || '')));
  const legado=STORE.um(colecao,prefixo+'-'+u+'-'+refId);
  return atuais[0] || (legado && (!rhId || !legado.colaboradorId || legado.colaboradorId===rhId)?legado:null);
}
function minhaLeitura(popId) { return registroDaPessoa('leituras','l','popId',popId,SESSAO.usuario); }

function registrarLeitura(pop) {
  return salvarLocal('leituras', {
    id: 'l-' + norm(SESSAO.usuario) + '-' + pop.id,
    usuario: norm(SESSAO.usuario), nome: SESSAO.nome,
    popId: pop.id, versaoLida: pop.versao || '1.0', em: new Date().toISOString(),
  });
}
function meuProgresso(jId) {
  const anterior=registroDaPessoa('progresso','j','jornadaId',jId,SESSAO.usuario);
  return anterior ? {...anterior,id:'j-'+norm(SESSAO.usuario)+'-'+jId,usuario:norm(SESSAO.usuario),nome:SESSAO.nome} :
    { id: 'j-' + norm(SESSAO.usuario) + '-' + jId, usuario: norm(SESSAO.usuario), nome: SESSAO.nome, jornadaId: jId, etapas: {} };
}

/* ══════════ pessoas, atribuições e treinamentos ══════════ */
// A pessoa vem do RH (espelho mínimo). A CONTA vem da Central. O elo entre as
// duas é o campo `usuario` da pessoa — é ele que faz "o treinamento do Fulano"
// virar "o que EU tenho para fazer" quando o Fulano entra no app.
function pessoas() { return STORE.col('pessoas').sort((a, b) => a.nome.localeCompare(b.nome)); }
function minhaPessoa() {
  if (!SESSAO) return null;
  if (SESSAO.pessoaRH) return {...(STORE.um('pessoas', SESSAO.pessoaRH.id) || {}),...SESSAO.pessoaRH};
  if (SESSAO.identidadeConferida) return null;
  return pessoas().find(p => p.usuario && norm(p.usuario) === norm(SESSAO.usuario)) || null;
}
function podeRegistrarAprendizado() {
  return !(SESSAO?.identidadeConferida && !SESSAO.pessoaRH && SESSAO.vinculoRH !== 'sem_vinculo_central');
}
let identidadeEmCurso = null;
async function atualizarIdentidadeRH() {
  if (identidadeEmCurso) return identidadeEmCurso;
  identidadeEmCurso = conferirIdentidadeRH();
  try { await identidadeEmCurso; } finally { identidadeEmCurso = null; }
}
async function conferirIdentidadeRH() {
  const usuario = SESSAO?.usuario, cracha = AUTH.crachaDe(SESSAO);
  if (!usuario) return;
  try {
    const r = await STORE.api('identidadeRH');
    if (SESSAO?.usuario !== usuario || AUTH.crachaDe(SESSAO) !== cracha) return;
    // Aluno: a ficha que volta tem de ser a da sessão. Outra pessoa é sinal de
    // crachá trocado; a sessão termina em vez de mostrar (e gravar) a ficha alheia.
    if (souAluno() && r.vinculada && r.pessoa?.colaboradorId !== SESSAO.colaboradorId) { encerrarSessaoAluno(FIM_ALUNO); return; }
    const proxima = { ...SESSAO, pessoaRH:r.vinculada ? r.pessoa : null, vinculoRH:r.motivo || '', identidadeConferida:true };
    const mudouVinculo = proxima.pessoaRH?.colaboradorId !== SESSAO.pessoaRH?.colaboradorId;
    if (JSON.stringify(proxima) !== JSON.stringify(SESSAO) && STORE.setUser(proxima)) {
      SESSAO = STORE.getUser();
      // A primeira consulta na Escola pode ter começado sem o vínculo do RH.
      // A resposta antiga será descartada. Retome apenas a tela em espera.
      // Um formulário já aberto ou uma leitura em andamento ficam intactos.
      if (mudouVinculo && ['material','material-editor'].includes(ROTA.nome) &&
          $('#academia-conteudo')?.dataset?.aberturaMaterial === location.hash) renderApp();
    }
  } catch { /* Offline conserva o último vínculo validado, sem inventar uma pessoa. */ }
}
async function sincronizarAgora() {
  await atualizarIdentidadeRH();
  if (!SESSAO) return;
  STORE.trySync(); await STORE.pull();
}
function catalogoLocal() { return {pops:STORE.col('pops'),jornadas:STORE.col('jornadas'),treinamentos:STORE.col('treinamentos')}; }
function revisaoPop(p) { return window.POPS_ORGANIZACAO.revisao(p); }
function cartaoConteudo(p) {
  const tipo=p.tipo || 'pop', t=TIPOS_CONTEUDO[tipo];
  return '<a class="item-lista" href="'+t.rota+encodeURIComponent(p.id)+'"><div class="cod">'+esc(p.codigo || t.rot)+'</div><h3>'+esc(p.titulo)+'</h3><p class="dica">'+esc(p.objetivo || p.resumo || p.descricao || p.setor || '')+'</p><div class="meta"><span class="selo setor">'+esc(t.rot)+'</span>'+(p.setor?'<span>'+esc(p.setor)+'</span>':'')+'</div></a>';
}
function htmlVinculoRH() {
  const p=minhaPessoa();
  return '<div class="card vinculo-rh"><div class="sub">Sua identidade na equipe</div>'+(p ? '<h2>'+esc(p.nome)+'</h2><p>'+esc([p.funcao,p.area,p.setor].filter(Boolean).join(' · '))+'</p><span class="selo lido">Vinculado ao RH</span><p class="dica">Seus procedimentos e treinamentos acompanham sua ficha de colaborador.</p>' : '<h2>'+esc(SESSAO.nome)+'</h2><p>O vínculo com sua ficha do RH ainda precisa ser conferido na Central de Acessos.</p><p class="dica">Você pode consultar a biblioteca. As atribuições pessoais aparecem depois do vínculo.</p>')+'</div>';
}

const TIPOS_CONTEUDO = {
  pop: { rot: 'POP', col: 'pops', rota: '#/pop/' },
  jornada: { rot: 'Jornada', col: 'jornadas', rota: '#/jornada/' },
  treinamento: { rot: 'Treinamento', col: 'treinamentos', rota: '#/treinamento/' },
};
function conteudoDe(a) {
  const t = TIPOS_CONTEUDO[a.tipo];
  return t ? STORE.um(t.col, a.refId) : null;
}
function atribuicoesDe(pessoaId) {
  return STORE.col('atribuicoes').filter(a => a.pessoaId === pessoaId);
}
// Atribuição cujo conteúdo foi APAGADO depois (o POP saiu do ar, a jornada foi
// removida). Ela não some sozinha: sem tratar, a pessoa nunca consegue concluir
// (a tela nem mostra) e o gestor vê "0/1" para sempre, sem entender por quê.
// Então: não conta contra a pessoa, e aparece para o gestor limpar.
function atribuicaoOrfa(a) { return !conteudoDe(a); }
function atribuicoesValidasDe(pessoaId) {
  return atribuicoesDe(pessoaId).filter(a => !atribuicaoOrfa(a));
}
// Concluído? Cada tipo tem a sua prova: POP = leitura; jornada = todas as
// etapas; treinamento = registro de conclusão (com aceite, quando exigido).
function conclusaoDe(a, usuario) {
  const u = norm(usuario);
  if (a.tipo === 'pop') {
    const l = registroDaPessoa('leituras','l','popId',a.refId,usuario);
    const pop = STORE.um('pops', a.refId);
    if (!l) return null;
    if (pop && l.versaoLida !== (pop.versao || '1.0')) return { em: l.em, desatualizado: true };
    return { em: l.em };
  }
  if (a.tipo === 'jornada') {
    const pr = registroDaPessoa('progresso','j','jornadaId',a.refId,usuario);
    const j = STORE.um('jornadas', a.refId);
    if (!pr || !j) return null;
    const feitas = etapasFeitas(j, pr);
    return (j.etapas || []).length > 0 && feitas === j.etapas.length ? { em: pr.concluidaEm } : null;
  }
  const l = registroDaPessoa('leituras','t','treinamentoId',a.refId,usuario);
  if (!l) return null;
  const t = STORE.um('treinamentos', a.refId);
  if (t && l.versaoLida !== (t.versao || '1.0')) return { em: l.em, desatualizado: true };
  // Reciclagem: treinamento com validade vence e volta a aparecer como pendente.
  if (t && t.validadeMeses && l.em) {
    const venceEm = expiracaoTreinamento(t, l.em);
    if (venceEm && venceEm < new Date()) return { em: l.em, vencido: true, venceuEm: venceEm.toISOString() };
  }
  return { em: l.em };
}
function minhasPendencias() {
  const p = minhaPessoa();
  if (!p) return [];
  return atribuicoesValidasDe(p.id).map(a => ({ a, c: conclusaoDe(a, SESSAO.usuario), item: conteudoDe(a) }))
    .filter(x => !x.c || x.c.vencido || x.c.desatualizado);
}

/* ══════════ shell ══════════ */
function rotuloSync(st) {
  const escola=typeof window!=='undefined'?window.EDUCACAO?.estadoEnvio():null;
  if(escola?.enviando)return 'Confirmando atividade…';
  if(escola?.pendente)return 'Atividade sem confirmação';
  if(escola?.erro)return 'Escola: conferir atualização';
  if(escola?.consultando)return 'Consultando escola…';
  if (!st) return STORE.lastSync() ? 'Atualizado' : 'Atualizando…';
  if (st.status === 'erro') return st.naoGravados ? 'Alteração não salva' : 'Atualização pendente';
  if (st.status === 'parcial') return 'Atualização parcial';
  if (st.status === 'aguardando') return 'Aguardando atualização';
  if (st.status === 'sincronizando') return 'Sincronizando…';
  if (st.status === 'ok') return STORE.lastSync() ? 'Sincronizado' : 'Conferindo dados…';
  if (st.status === 'revisar') return st.pendentes + ' para revisar';
  if (st.status === 'pendente') return st.pendentes + ' pendente(s)';
  if (st.status === 'offline') return 'Sem internet';
  return 'Servidor fora';
}
let _ultimoSync = STORE.resumoSync();
if(typeof window!=='undefined' && typeof window.addEventListener==='function')window.addEventListener('educacao:estado',()=>{const chip=$('#chip-sync');if(chip){chip.textContent=rotuloSync(_ultimoSync);const e=window.EDUCACAO.estadoEnvio();chip.classList.toggle('pendente',_ultimoSync?.status!=='ok'||!!(e.pendente||e.erro||e.enviando));}});
let _avisoConhecimento = '';
let _avisoCache = '';
STORE.on('conhecimentoErro', erro => { _avisoConhecimento=erro?'A base de conhecimento não pôde ser atualizada. Os procedimentos continuam disponíveis; tente sincronizar novamente.':''; });
STORE.on('cachePreservado', info => { if (info.pendentes || info.rascunhos) _avisoCache='Alterações do acesso anterior foram preservadas para conferência. Elas não serão enviadas com a nova identidade.'; });
STORE.on('sync', st => {
  _ultimoSync = st;
  const chip = $('#chip-sync');
  if (chip) { chip.textContent = rotuloSync(st); chip.classList.toggle('pendente', st.status !== 'ok'); }
});
// Telas em que a pessoa preenche ou lê com estado na tela: atualização vinda de
// fora não redesenha por cima. O catálogo entra aqui: ele não usa nada do pull
// (vem do painel da escola, que se confere sozinho), e redesenhar a cada 90 s
// apagava a busca e o filtro e voltava a página para o topo.
const ROTAS_DE_EDICAO = ['editor','formacao-editor','jornada-editor','formacao','material-editor','material','perfil-editor','perfil-teste','importar','matriz','catalogo','maquinas-escola','letras-caixa','fichas'];
STORE.on('pull', () => { if(STORE.getConhecimento().versao===window.CONHECIMENTO_VERSAO) _avisoConhecimento=''; if (!document.querySelector('dialog[open], .nav-escola[open], textarea:focus, input:focus, select:focus') && !ROTAS_DE_EDICAO.includes(ROTA.nome)) renderApp(); });
STORE.on('escopoGestor', () => {if(SESSAO?.papel==='gestor' && ['pessoas','mapa','meus'].includes(ROTA.nome))renderApp();});
STORE.on('pullErro', msg => { _ultimoSync = { status: 'erro' }; const chip = $('#chip-sync'); if (chip) { chip.textContent = 'Atualização pendente'; chip.title = msg; } });
// Cache da escola no aparelho sai junto com a sessão, mesmo com envio pendente:
// o próximo crachá do aparelho não lê o pacote de quem saiu.
function limparEscolaDoAparelho() { try { window.ESCOLA_LETRAS?.limpar(); window.EDUCACAO?.limparCacheAparelho?.(); } catch { /* sem cache */ } }
// Fim da sessão do aluno sem ser pelo Sair (401 do servidor, entrada vencida,
// crachá que não é dele): sai do aparelho tudo o que é do aluno, o cache dos POPs
// com a fila (sem destino: o servidor não aceita mais aquele crachá), o crachá
// dele e o cache da escola. O crachá da Central, que é da Entrada Única, fica.
const FIM_ALUNO = 'Sua entrada de aluno terminou. Entre de novo com seu ID do RH e primeiro nome.';
function encerrarSessaoAluno(msg) {
  limparEscolaDoAparelho();
  try { STORE.descartarConta(STORE.getUser()); } catch { /* nada guardado */ }
  AUTH.esquecerAluno(); STORE.setUser(null); SESSAO = null; _ultimoSync = null; renderApp();
  if (msg) toast(msg, 'erro');
}
// Sair. Para o aluno, sai tudo o que é dele neste aparelho (crachá, cache e fila
// dos POPs, envio da escola guardado na aba) e o cache da escola de quem quer que
// seja; registro ainda não enviado só sai se a pessoa confirmar. Qualquer Sair
// apaga também o cache de outros alunos que ficou no aparelho (aparelho dividido).
function sairDaConta() {
  const aluno = souAluno();
  if (aluno) {
    const st = STORE.resumoSync(), envio = window.EDUCACAO?.estadoEnvio?.() || {}, faltam = (st.pendentes || 0) + (st.naoGravados || 0) + (envio.pendente ? 1 : 0);
    if (faltam && !confirm('Há ' + faltam + (faltam === 1 ? ' registro seu ainda não enviado' : ' registros seus ainda não enviados') + '. Saindo agora, ' + (faltam === 1 ? 'ele é apagado' : 'eles são apagados') + ' deste aparelho. Sair mesmo assim?')) return false;
    try { window.EDUCACAO?.descartarEnvio?.(); } catch { /* nada guardado */ }
    STORE.descartarConta(STORE.getUser());
  }
  STORE.limparOutrosAlunos(null);
  // O aluno leva só o crachá dele: o da Central é da Entrada Única do Painel.
  limparEscolaDoAparelho();
  // Sair da equipe desliga a entrada automática do Google nesta origem.
  // Sair do aluno não: o crachá da Central não é dele, e a trava vale para os outros sistemas.
  if (aluno) AUTH.esquecerAluno();
  else {
    try { if (typeof window !== 'undefined' && window.EntradaGoogle) window.EntradaGoogle.aoSair(); } catch { /* a saída da equipe segue */ }
    AUTH.esquecer();
  }
  STORE.setUser(null); SESSAO = null; location.hash = '#/'; renderApp();
  return true;
}
STORE.on('sessao', msg => {
  if (souAluno() || STORE.getUser()?.papel === 'aluno') { encerrarSessaoAluno(msg); return; }
  limparEscolaDoAparelho(); AUTH.esquecer(); STORE.setUser(null); SESSAO = null; _ultimoSync = null; renderApp(); toast(msg, 'erro');
});
STORE.on('quota', () => { _ultimoSync=STORE.resumoSync(); const chip=$('#chip-sync'); if(chip){chip.textContent=rotuloSync(_ultimoSync);chip.classList.add('pendente');} toast('Não foi possível gravar neste aparelho. Abra o estado de sincronização para tentar novamente ou baixar uma cópia.', 'erro'); });

// Navegação enxuta (auditoria de 14/10/2026, P1): o aluno tem quatro destinos e
// quem gerencia ganha o menu "Escola". O destino aceso sai da ROTA atual, não do
// parâmetro de quem desenha a tela: antes Alunos, NRs e Vídeos acendiam
// "Biblioteca e vídeos", porque a academia passava sempre 'conhecimento'.
const GRUPO_DA_ROTA = { inicio:'inicio', '':'inicio', formacao:'inicio', conquistas:'inicio', avaliacoes:'inicio', perfil:'inicio', 'perfil-teste':'inicio', meus:'inicio',
  catalogo:'catalogo', pops:'pops', pop:'pops', 'letras-caixa':'pops', fichas:'pops', fab:'pops', jornada:'pops', etapa:'pops',
  conhecimento:'conhecimento', treinamento:'conhecimento', biblioteca:'conhecimento', videos:'conhecimento', material:'conhecimento', nrs:'conhecimento',
  escola:'escola', 'formacao-editor':'escola', alunos:'escola', aluno:'escola', 'jornada-editor':'escola', 'maquinas-escola':'escola', matriz:'escola', importar:'escola', 'material-editor':'escola', 'perfil-editor':'escola', pessoas:'escola', mapa:'escola',
  menu:'conta', senha:'conta' };
function grupoDaRota(r) {
  r = r || (typeof ROTA !== 'undefined' ? ROTA : { nome: 'inicio' });
  if (r.nome === 'editor') return r.tipoEditor === 'treinamento' ? 'conhecimento' : 'pops';
  // Provas para aprovar (gestão) é a mesma tela de avaliações com outro recorte:
  // vinda do menu Escola, fica na Escola em vez de acender o Início do aluno.
  if (r.nome === 'avaliacoes' && r.arg === 'equipe') return 'escola';
  return GRUPO_DA_ROTA[r.nome] || 'inicio';
}
// Itens do menu Escola conforme a permissão: gestão completa para admin e gestor,
// só as práticas para quem é instrutor; importar pacote é da administração.
// Equipe e vínculos e o histórico anterior têm a mesma guarda das telas deles.
// Biblioteca, Vídeos e NRs são as telas de Conhecimento (com os botões de quem
// gerencia): o menu diz isso, para ninguém sair da Escola sem perceber.
function itensEscola() {
  if (souAluno()) return [];
  const g = (typeof window !== 'undefined' && window.EDUCACAO?.estadoGestao?.()) || {};
  const gere = souAdmin() || meusSetores().length > 0 || !!g.podeGerir;
  if (!gere && !g.podeValidar) return [];
  const itens = [['escola', gere ? 'Gestão de cursos' : 'Práticas para validar', '#/escola']];
  if (gere) itens.push(['alunos','Acompanhamento','#/alunos'],['avaliacoes-equipe','Provas para aprovar','#/avaliacoes/equipe'],['matriz','Matriz de cargos','#/matriz']);
  if (souAdmin() || meusSetores().length > 0) itens.push(['pessoas','Equipe e vínculos','#/pessoas'],['mapa','Histórico anterior','#/mapa']);
  if (souAdmin()) itens.push(['importar','Importar pacote','#/importar'],['entrada-aluno','Entrada do aluno','#/escola/entrada']);
  if (gere) itens.push(['biblioteca','Biblioteca','#/biblioteca','Abrem em Conhecimento'],['videos','Vídeos','#/videos','Abrem em Conhecimento'],['nrs','NRs','#/nrs','Abrem em Conhecimento']);
  return itens;
}
// Item do menu Escola que corresponde à rota atual.
function itemEscolaAtual(id, r) {
  if (id === 'avaliacoes-equipe') return r.nome === 'avaliacoes' && r.arg === 'equipe';
  if (id === 'entrada-aluno') return r.nome === 'escola' && r.arg === 'entrada';
  if (id === 'escola' && r.nome === 'escola' && r.arg === 'entrada') return false;
  return r.nome === id || (id === 'escola' && r.nome === 'formacao-editor') || (id === 'alunos' && ['aluno','jornada-editor'].includes(r.nome));
}
// Subnavegação do grupo: os destinos que dividem uma aba do topo. Fica numa linha
// curta logo abaixo do topo e quebra em vez de rolar para o lado.
const SUBNAV = {
  pops: [['pops','POPs','#/pops',['pops','pop','letras-caixa','fichas']],['fab','Jornadas de fabricação','#/fab',['fab','jornada','etapa']]],
  conhecimento: [['biblioteca','Biblioteca','#/biblioteca',['biblioteca','material']],['videos','Vídeos','#/videos',['videos']],['nrs','NRs','#/nrs',['nrs']],['conhecimento','Treinamentos','#/conhecimento',['conhecimento','treinamento']],['referencias','Referências','#/conhecimento/referencias',[]]],
  inicio: [['inicio','Meus cursos','#/',['inicio','','formacao']],['avaliacoes','Avaliações','#/avaliacoes',['avaliacoes']],['conquistas','Histórico','#/conquistas',['conquistas']],['perfil','Perfil','#/perfil',['perfil','perfil-teste']],['meus','Atribuições anteriores','#/meus',['meus']]],
};
function htmlSubnav(grupo) {
  const r = typeof ROTA !== 'undefined' ? ROTA : { nome: 'inicio', arg: '' };
  // Início, curso e aula mostram os atalhos e o "voltar" no próprio conteúdo: o
  // título sobe na tela do celular. As listas pessoais (avaliações, histórico...) usam a fileira.
  if (!SUBNAV[grupo] || (grupo === 'inicio' && ['inicio','','formacao'].includes(r.nome))) return '';
  const atual = grupo === 'conhecimento' && r.nome === 'conhecimento' && r.arg ? 'referencias' : null;
  return '<nav class="subnav" aria-label="Nesta área"><div class="subnav-itens">' + SUBNAV[grupo].filter(([id]) => !(souAluno() && id === 'referencias')).map(([id, nome, url, rotas]) => {
    const ativo = atual ? id === atual : rotas.includes(r.nome) && !(id === 'conhecimento' && r.nome === 'conhecimento' && r.arg);
    return '<a href="' + url + '"' + (ativo ? ' class="ativa" aria-current="page"' : '') + '>' + nome + '</a>';
  }).join('') + '</div></nav>';
}
function htmlTopo(aba) {
  const grupo = grupoDaRota(), pend = minhasPendencias().length, escola = itensEscola();
  const destinos = [['inicio','Início','#/','⌂'],['catalogo','Catálogo','#/catalogo','▦'],['pops','POPs e Fabricação','#/pops','▤'],['conhecimento','Conhecimento','#/conhecimento','◈']];
  const r = typeof ROTA !== 'undefined' ? ROTA : { nome: 'inicio' };
  const link = ([id, nome, url, ic]) => '<a href="' + url + '"' + (grupo === id ? ' class="ativa" aria-current="page"' : '') + '><span class="nav-ic" aria-hidden="true">' + ic + '</span><span class="nav-rotulo">' + nome + '</span>' +
    (id === 'inicio' && pend ? '<b class="nav-badge" aria-label="' + pend + (pend === 1 ? ' atribuição anterior pendente' : ' atribuições anteriores pendentes') + '">' + pend + '</b>' : '') + '</a>';
  const menuEscola = escola.length ? '<details class="nav-escola' + (grupo === 'escola' ? ' ativa' : '') + '"><summary' + (grupo === 'escola' ? ' aria-current="page"' : '') + '><span class="nav-ic" aria-hidden="true">▣</span><span class="nav-rotulo">Escola</span></summary><div class="nav-escola-lista">' +
    escola.map(([id, nome, url, grupoItem], i) => (grupoItem && grupoItem !== escola[i - 1]?.[3] ? '<p class="nav-escola-grupo">' + grupoItem + '</p>' : '') + '<a href="' + url + '"' + (itemEscolaAtual(id, r) ? ' aria-current="page"' : '') + '>' + nome + '</a>').join('') + '</div></details>' : '';
  return '<a class="pular" href="#conteudo">Ir para o conteúdo</a><header class="app-cab"><div class="topo">' +
    '<a href="#/" class="topo-logo" aria-label="Início"><img src="./logo-impresilk.png" alt="Impresilk"></a>' +
    // No celular o nome é cortado com reticências: "Minha conta" ganha linha
    // própria (styles.css) e nunca some, mesmo com nome longo.
    '<a class="tit" href="#/menu"' + (grupo === 'conta' ? ' aria-current="page"' : '') + '><b>Escola Impresilk</b><span>' + esc(SESSAO.nome) + '<small class="tit-sep"> · </small><em class="tit-conta">Minha conta</em></span></a>' +
    '<button class="chip-sync" id="chip-sync" title="Conferir sincronização">' + rotuloSync(_ultimoSync) + '</button></div>' +
    '<nav class="nav-principal' + (escola.length ? ' com-escola' : '') + '" aria-label="Navegação principal">' + destinos.map(link).join('') + menuEscola + '</nav></header>' +
    htmlSubnav(grupo) +
    (_avisoConhecimento ? '<div class="aviso amarelo aviso-app" role="status">' + esc(_avisoConhecimento) + '</div>' : '') + (_avisoCache ? '<div class="aviso amarelo aviso-app" role="status">' + esc(_avisoCache) + '</div>' : '');
}

// Clique fora do menu Escola aberto fecha o menu (o <details> sozinho não fecha).
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('click', e => { const m = document.querySelector('.nav-escola[open]'); if (m && !m.contains(e.target)) m.open = false; });
function ligarTopo() {
  if (!podeRegistrarAprendizado()) $$('#bt-li, #bt-ok, #bt-concluir').forEach(bt => {
    bt.disabled=true;
    bt.insertAdjacentHTML('afterend','<p class="aviso amarelo">Você pode consultar este conteúdo. Para registrar seu aprendizado, a gestão precisa conferir seu vínculo com o RH.</p>');
  });
  const chip = $('#chip-sync');
  if (chip) chip.onclick = () => { const escola=window.EDUCACAO?.estadoEnvio();if(escola?.pendente || escola?.erro){window.EDUCACAO.conferirEstado();return;} if (STORE.resumoSync().pendentes || ['erro','revisar'].includes(STORE.resumoSync().status)) abrirPendencias(); else { sincronizarAgora(); toast('Conferindo atualizações…'); } };
  associarRotulos($('#app'));
  // Menu Escola fecha ao escolher, ao clicar fora e com Esc (o <details> sozinho não fecha).
  const menu = $('.nav-escola');
  if (menu) { $$('a', menu).forEach(a => a.onclick = () => { menu.open = false; }); menu.onkeydown = e => { if (e.key === 'Escape') { menu.open = false; $('summary', menu)?.focus(); } }; }
  const conteudo=$('.miolo'); if(conteudo){conteudo.id='conteudo';conteudo.tabIndex=-1;}
  const pular=$('.pular'); if(pular) pular.onclick=e=>{e.preventDefault();conteudo?.focus();};
  $$('[data-etapa], [data-pessoa]').forEach(el => { el.setAttribute('role','button'); el.tabIndex=0; el.onkeydown=e => { if (e.key==='Enter' || e.key===' ') { e.preventDefault(); el.click(); } }; });
}

/* ══════════ telas ══════════ */
// Duas portas (pedido do Léo, 14/10/2026: "o acesso na escola é feito pelo id do
// RH e o seu primeiro nome minúsculo; a senha fica pros adm"). "Sou aluno" é a
// padrão: ID do RH e primeiro nome, sem senha. "Administração" é a da equipe:
// o Google entra só no clique do botão. Não há entrada silenciosa na abertura
// (aparelho compartilhado na fábrica). Usuário e senha ficam recolhidos.
// Link pedido antes de entrar (por exemplo, um curso mandado pelo líder): depois de
// entrar, a pessoa volta para ele. O renderApp continua barrando o que não é dela.
let _rotaPedida='',_houveSessao=false,_googleLogin=0;
const rotaDepoisDeEntrar=()=>{const r=_rotaPedida;_rotaPedida='';return /^#\/[a-z]/.test(r)&&!/^#\/senha/.test(r)?r:'#/';};
const AVISO_BOTAO_GOOGLE='Não consegui carregar o botão do Google. Entre com usuário e senha.';
const MOTIVOS_SENHA_GOOGLE=new Set(['pendente','nao_vinculada','desativada','revogada','sem-client-id','script']);
function temEntradaGoogle(){return typeof window!=='undefined'&&window.EntradaGoogle&&typeof window.EntradaGoogle.clientId==='function';}
function senhaEquipeAberta(aberta){
  const bloco=$('#lg-senha-bloco'),bt=$('#lg-abrir-senha');
  if(bloco)bloco.hidden=!aberta;
  if(bt)bt.setAttribute('aria-expanded',aberta?'true':'false');
}
function avisoGoogle(texto,tipo){
  const el=$('#lg-google-aviso');if(!el)return;
  el.innerHTML=texto?'<div class="aviso '+(tipo||'amarelo')+'">'+esc(texto)+'</div>':'';
}
function googleFalhou(texto){senhaEquipeAberta(true);avisoGoogle(texto||AVISO_BOTAO_GOOGLE,'amarelo');}
function carregarScriptGoogle(){
  const pronto=window.google&&window.google.accounts&&window.google.accounts.id;
  if(pronto)return Promise.resolve(pronto);
  return new Promise((resolve,reject)=>{
    const head=document.head||document.querySelector('head');
    if(!head||typeof head.appendChild!=='function'){reject(new Error('script'));return;}
    const tag=document.createElement('script');
    tag.src='https://accounts.google.com/gsi/client?hl=pt-BR';tag.async=true;
    tag.onload=()=>{const api=window.google&&window.google.accounts&&window.google.accounts.id;if(api)resolve(api);else reject(new Error('sem google'));};
    tag.onerror=()=>reject(new Error('script'));
    head.appendChild(tag);
  });
}
function comTeto(p,ms){
  return new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(new Error('timeout')),ms);
    Promise.resolve(p).then(v=>{clearTimeout(t);resolve(v);},e=>{clearTimeout(t);reject(e);});
  });
}
async function prepararGoogle(){
  const vez=++_googleLogin,EG=window.EntradaGoogle;
  if(!EG||!$('#lg-google-botao'))return;
  let id='';
  try{id=await comTeto(EG.clientId(),8000);}catch{id='';}
  if(vez!==_googleLogin||!$('#lg-google-botao')?.isConnected)return;
  if(!id){googleFalhou();return;}
  let gis;
  try{gis=await comTeto(carregarScriptGoogle(),8000);}catch{if(vez===_googleLogin&&$('#lg-google-botao')?.isConnected)googleFalhou();return;}
  if(vez!==_googleLogin||!$('#lg-google-botao')?.isConnected)return;
  try{
    // auto_select fica desligado: neste sistema o Google não entra sozinho na abertura.
    gis.initialize({client_id:id,callback:resp=>{if(resp&&resp.credential)entrarPeloBotaoGoogle(resp.credential);},ux_mode:'popup',auto_select:false,cancel_on_tap_outside:true});
    const caixa=$('#lg-google-botao');
    if(caixa.replaceChildren)caixa.replaceChildren();else caixa.innerHTML='';
    gis.renderButton(caixa,{type:'standard',theme:'outline',size:'large',text:'signin_with',shape:'rectangular',width:280,locale:'pt-BR',logo_alignment:'left'});
  }catch{googleFalhou();}
}
async function entrarPeloBotaoGoogle(idToken){
  if(!idToken)return;
  avisoGoogle('','');
  const rotulo=$('#lg-google-rotulo');if(rotulo)rotulo.textContent='Entrando…';
  try{
    const response=await fetch(window.API_BASE+'/acesso-entrar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'entrarGoogle',idToken})});
    let b=null;try{b=await response.json();}catch{b=null;}
    const token=b&&b.crachas&&b.crachas.pops&&b.crachas.pops.token;
    if(!response.ok||!token){
      const motivo=(b&&b.motivo)||'';
      if(MOTIVOS_SENHA_GOOGLE.has(motivo))senhaEquipeAberta(true);
      avisoGoogle((b&&b.erro)||'Não consegui entrar com o Google.','vermelho');
      return;
    }
    // Só o crachá da equipe. pops_cracha_aluno fica com o aluno.
    try{localStorage.removeItem('impresilk_google_sem_auto');localStorage.setItem('pops_cracha',token);}catch{throw new Error('Não consegui guardar a sessão neste aparelho.');}
    await abrirSessaoGoogle();
  }catch(err){
    avisoGoogle(err&&err.message?err.message:'Não consegui entrar com o Google. Confira a internet e tente de novo.','vermelho');
    senhaEquipeAberta(true);
  }finally{if(rotulo&&rotulo.isConnected)rotulo.textContent='Entrar com Google';}
}
async function abrirSessaoGoogle(){
  const r=await AUTH.eu();
  if(r===false){try{localStorage.removeItem('pops_cracha');}catch{/* sem armazenamento */}throw new Error('Não consegui confirmar sua entrada. Tente de novo.');}
  if(!r||!r.usuario||!r.papel)throw new Error('Sem conexão com o servidor. A entrada com Google precisa de internet.');
  if(!STORE.setUser({usuario:r.usuario,nome:r.nome,papel:r.papel,trocarSenha:!!r.trocarSenha,origemLogin:'google'}))throw new Error('Não consegui guardar a sessão neste aparelho.');
  SESSAO=STORE.getUser();_ultimoSync=null;await atualizarIdentidadeRH();STORE.trySync();STORE.pull();location.hash=r.trocarSenha?'#/senha':rotaDepoisDeEntrar();renderApp();
}
const haviaContaAoAbrir = !!SESSAO;
const LINK_FICHAS = /^#\/fichas(?:\/(\d{3}))?$/;
const numeroDeFicha = id => /^\d{3}$/.test(id) && Number(id) >= 1 && Number(id) <= 240;
function avisoDeFicha(hash) {
  const rota = LINK_FICHAS.exec(hash);
  if (!rota) return '';
  const destino = numeroDeFicha(rota[1]) ? 'a ficha ' + rota[1] : 'as fichas e os vídeos';
  return '<p class="dica">Entre para abrir ' + destino + '.</p>';
}
function renderLogin(app) {
  // Só o link aberto antes de qualquer sessão nesta aba: o da pessoa que saiu (ou
  // cuja sessão venceu) não passa para a próxima pessoa do aparelho.
  // Se havia um crachá vencido ao abrir, só uma ficha compartilhável pode ser retomada.
  const aceitarLink = !_houveSessao && (!haviaContaAoAbrir || LINK_FICHAS.test(location.hash));
  _rotaPedida = aceitarLink && location.hash && location.hash !== '#/' && location.hash !== '#' ? location.hash : '';
  document.title="Escola Impresilk · Entrada";
  const google=temEntradaGoogle();
  const googleHtml=google?'<div class="login-google" id="lg-google"><p id="lg-google-rotulo">Entrar com Google</p><div id="lg-google-botao"></div></div><div id="lg-google-aviso" role="status"></div><button type="button" class="login-senha-link" id="lg-abrir-senha" aria-expanded="false" aria-controls="lg-senha-bloco">Não tem Google? Entrar com usuário e senha</button>':'';
  const subAdm=google?'Administração, gestão e instrutores: a conta Google vinculada na Entrada Única.':'Administração, gestão e instrutores: o mesmo usuário e senha da Entrada Única.';
  app.innerHTML='<div class="tela-login"><div class="login-layout"><section class="login-apresentacao"><img class="silk silk-entrada" src="./silk/silk-boas-vindas-g.webp" width="208" height="334" alt="" aria-hidden="true" decoding="async"><div class="login-texto"><div class="eyebrow">ESCOLA IMPRESILK</div><h1>O jeito certo de fazer.<br>Ao alcance da equipe.</h1><p>Cursos da sua área, prova e prática no posto, com os procedimentos da casa sempre à mão.</p><div class="login-beneficios"><p><b>01</b> Comece pelo curso que a escola indica.</p><p><b>02</b> Pratique no posto com quem valida.</p><p><b>03</b> Consulte os POPs da sua tarefa.</p></div></div></section><div class="cartao-login"><img src="./logo-impresilk.png" alt="Impresilk">'+
    (!_rotaPedida || _rotaPedida==='#/inicio'
      ? '<button type="button" id="lg-fichas" class="atalho-fichas" aria-pressed="false" aria-describedby="lg-destino"><span aria-hidden="true"></span>240 temas e vídeos</button><p id="lg-destino" class="dica" role="status"></p>'
      : avisoDeFicha(_rotaPedida))+
    '<div class="login-portas" role="tablist" aria-label="Como você entra"><button type="button" role="tab" id="lg-porta-aluno" aria-controls="lg-painel-aluno" aria-selected="true">Sou aluno</button><button type="button" role="tab" id="lg-porta-adm" aria-controls="lg-painel-adm" aria-selected="false" tabindex="-1">Administração</button></div>'+
    '<section id="lg-painel-aluno" role="tabpanel" aria-labelledby="lg-porta-aluno"><h2>Entre com seu ID do RH</h2><p class="sub2">Seu ID do RH e seu primeiro nome. Não precisa de senha.</p><form id="lg-aluno" novalidate><div class="campo"><label for="lg-id">ID do RH (6 números)</label><input id="lg-id" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" required aria-describedby="lg-id-ajuda"><p class="dica" id="lg-id-ajuda">O ID está no seu cadastro do RH. Não sabe o seu? Peça ao seu líder ou ao RH.</p></div><div class="campo"><label for="lg-nome">Primeiro nome</label><input id="lg-nome" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="60" required></div><div id="lg-aluno-erro" role="alert"></div><button class="botao largo" id="lg-aluno-entrar" type="submit">Entrar</button></form></section>'+
    '<section id="lg-painel-adm" role="tabpanel" aria-labelledby="lg-porta-adm" hidden><h2>Administração</h2><p class="sub2">'+subAdm+'</p>'+googleHtml+'<div id="lg-senha-bloco"'+(google?' hidden':'')+'><form id="lg-form"><div class="campo"><label for="lg-u">Usuário</label><input id="lg-u" type="text" autocomplete="username" autocapitalize="none" required></div><div class="campo"><label for="lg-s">Senha</label><input id="lg-s" type="password" autocomplete="current-password" required></div><div id="lg-erro" role="alert"></div><button class="botao largo" id="lg-entrar" type="submit">Entrar</button><details class="login-alternativo"><summary>Outras formas de acesso</summary><div class="campo"><label for="lg-tipo">Tipo de conta</label><select id="lg-tipo"><option value="rh">Conta da equipe / RH</option><option value="legado">Senha própria antiga dos POPs</option></select></div><a href="https://leogpereira-afk.github.io/painel-impresilk/">Abrir a Entrada Única</a></details></form></div></section>'+
    '<p class="dica">O primeiro acesso precisa de internet. Depois de sincronizar, consulte os conteúdos disponíveis mesmo sem sinal.</p></div></div></div>';
  // A escolha vale para esta entrada. Preserve os dados já digitados e a porta atual.
  const atalhoFichas=$('#lg-fichas');
  if(atalhoFichas)atalhoFichas.onclick=()=>{
    const ativo=_rotaPedida!=='#/fichas';
    _rotaPedida=ativo?'#/fichas':'';
    atalhoFichas.setAttribute('aria-pressed',String(ativo));
    $('#lg-destino').textContent=ativo?'Entre para ir direto aos temas e vídeos.':'';
    if(ativo&&!$('#lg-painel-aluno').hidden)$('#lg-id').focus();
  };
  // Abas acessíveis: setas trocam de porta, como num grupo de abas.
  const portas=[['aluno','#lg-porta-aluno','#lg-painel-aluno','#lg-id'],['adm','#lg-porta-adm','#lg-painel-adm','#lg-u']];
  const abrirPorta=(qual,foco)=>{for(const [nome,aba,painel,campo] of portas){const sim=nome===qual;$(aba).setAttribute('aria-selected',String(sim));$(aba).tabIndex=sim?0:-1;$(painel).hidden=!sim;if(sim&&foco){if(nome==='adm'&&$('#lg-senha-bloco')?.hidden)$('#lg-abrir-senha')?.focus();else $(campo)?.focus();}}};
  for(const [nome,aba] of portas){$(aba).onclick=()=>abrirPorta(nome,true);$(aba).onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const outra=nome==='aluno'?'adm':'aluno';abrirPorta(outra,false);$(portas.find(p=>p[0]===outra)[1]).focus();}};}
  const erroAluno=html=>{$('#lg-aluno-erro').innerHTML=html?'<div class="aviso vermelho">'+html+'</div>':'';};
  $('#lg-id').oninput=e=>{const so=e.target.value.replace(/\D/g,'').slice(0,6);if(so!==e.target.value)e.target.value=so;};
  $('#lg-aluno').onsubmit=async e=>{
    e.preventDefault();
    const id=$('#lg-id').value.replace(/\s/g,''), nome=$('#lg-nome').value.trim();
    if(!/^\d{6}$/.test(id)){erroAluno('O ID do RH tem 6 números. Ele está no seu cadastro do RH.');$('#lg-id').focus();return;}
    if(!nome){erroAluno('Escreva seu primeiro nome.');$('#lg-nome').focus();return;}
    if(/\s/.test(nome)){erroAluno('Escreva só o primeiro nome, sem o sobrenome.');$('#lg-nome').focus();return;}
    const bt=$('#lg-aluno-entrar');bt.disabled=true;bt.textContent='Entrando…';erroAluno('');
    try {
      const r=await AUTH.entrarAluno(id,nome);
      // Aparelho dividido: o que ficou de outra pessoa sai antes de a nova sessão começar.
      limparEscolaDoAparelho();
      const sessao={usuario:r.usuario,nome:r.nome,papel:'aluno',origemLogin:'aluno',colaboradorId:r.colaboradorId,validoAte:r.validoAte};
      STORE.limparOutrosAlunos(sessao);
      if(!STORE.setUser(sessao))throw new Error('Não consegui guardar a sessão neste aparelho.');
      SESSAO=STORE.getUser();_ultimoSync=null;await atualizarIdentidadeRH();if(!SESSAO)return;STORE.trySync();STORE.pull();location.hash=rotaDepoisDeEntrar();renderApp();
    } catch(err){
      const ajuda=err.status===401?' Confira o ID no seu cadastro do RH e escreva só o primeiro nome.':err.status===429?' Se outras pessoas na mesma rede também erraram, a administração pode liberar a entrada na hora.':'';
      erroAluno(esc(err.message || 'Não foi possível entrar. Tente novamente.')+ajuda);
    } finally {if(bt.isConnected){bt.disabled=false;bt.textContent='Entrar';}}
  };
  $('#lg-form').onsubmit=async e=>{
    e.preventDefault(); const u=$('#lg-u').value.trim(), senha=$('#lg-s').value;
    if(!u || !senha) return;
    const bt=$('#lg-entrar');bt.disabled=true;bt.textContent='Entrando…';$('#lg-erro').textContent='';
    try {
      const rh=$('#lg-tipo').value==='rh', r=await (rh?AUTH.loginRH(u,senha):AUTH.login(u,senha));
      if(rh && r.trocarSenha){$('#lg-erro').innerHTML='<div class="aviso amarelo">Antes do primeiro acesso, crie sua senha na <a href="https://leogpereira-afk.github.io/painel-impresilk/">Entrada Única</a>. Depois volte aos POPs.</div>';return;}
      if(!STORE.setUser({usuario:r.usuario,nome:r.nome,papel:r.papel,trocarSenha:!!r.trocarSenha,origemLogin:rh?'rh':'legado'}))throw new Error('Não consegui guardar a sessão neste aparelho.');
      SESSAO=STORE.getUser();_ultimoSync=null;await atualizarIdentidadeRH();STORE.trySync();STORE.pull();location.hash=r.trocarSenha?'#/senha':rotaDepoisDeEntrar();renderApp();
    } catch(err){$('#lg-erro').innerHTML='<div class="aviso vermelho">'+esc(err.erro || err.message || 'Não foi possível entrar. Tente novamente.')+'</div>';}
    finally {if(bt.isConnected){bt.disabled=false;bt.textContent='Entrar';}}
  };
  const abrirSenha=$('#lg-abrir-senha');
  if(abrirSenha)abrirSenha.onclick=()=>{const aberta=!!$('#lg-senha-bloco')?.hidden;senhaEquipeAberta(aberta);if(aberta)$('#lg-u')?.focus();};
  if(google)prepararGoogle().catch(()=>googleFalhou());
}
function renderInicio(app) { return window.EDUCACAO.render(app); }
function renderInicioLegado(app) {
  const p=minhaPessoa(), pend=minhasPendencias(), pops=STORE.col('pops'), jornadas=STORE.col('jornadas');
  const atribuicoes=p?atribuicoesValidasDe(p.id):[], concluidas=atribuicoes.length-pend.length;
  const revisar=pops.filter(x=>!revisaoPop(x).validada).length;
  app.innerHTML=htmlTopo('inicio')+'<div class="miolo"><section class="painel-hero"><div class="eyebrow">APRENDER · EXECUTAR · EVOLUIR</div><h1>Seu trabalho, com o próximo passo claro.</h1><p>Encontre orientações, retome seu aprendizado e leve o conhecimento da Impresilk para a prática.</p><div class="acoes"><a class="botao" href="#/meus">Meu aprendizado'+(pend.length?' · '+pend.length+' pendentes':'')+'</a><a class="botao suave" href="#/pops">Explorar procedimentos</a></div></section><div class="indicadores"><div class="indicador"><b>'+pops.length+'</b><span>Procedimentos disponíveis</span></div><div class="indicador"><b>'+jornadas.length+'</b><span>Jornadas de fabricação</span></div><div class="indicador"><b>'+concluidas+'/'+atribuicoes.length+'</b><span>Atribuições em dia</span></div>'+(souAdmin()?'<div class="indicador"><b>'+revisar+'</b><span>POPs para revisar</span></div>':'')+'</div><section class="card"><div class="secao-titulo"><h2>Encontre o que precisa</h2></div><div class="campo busca-global"><label for="inicio-busca">Buscar por tarefa, material, código ou palavra</label><input id="inicio-busca" type="search" placeholder="Ex.: lona, ACM, expedição, POP-CMP-01"></div><div id="inicio-resultados" aria-live="polite"><p class="dica">Busca nos POPs, jornadas e treinamentos já sincronizados.</p></div></section><div class="painel-grid"><section class="card"><div class="secao-titulo"><h2>Seu próximo passo</h2><a href="#/meus">Ver todos</a></div>'+(pend.length?pend.slice(0,3).map(x=>cartaoConteudo({...x.item,tipo:x.a.tipo})).join(''):'<div class="aprendizado-vazio"><h3>'+(p?'Nenhuma atribuição pendente':'Conheça a biblioteca')+'</h3><p>'+(p?'Explore os procedimentos ou retome uma jornada. Novas atribuições aparecem aqui.':'Enquanto a gestão confere seu vínculo, você já pode consultar os procedimentos.')+'</p><a class="botao suave" href="#/fab">Ver jornadas</a></div>')+'</section>'+htmlVinculoRH()+'</div><section class="card"><div class="secao-titulo"><h2>Conhecimento da Impresilk</h2><a href="#/conhecimento">Abrir base</a></div><p>Entenda como as áreas se conectam, consulte os princípios da empresa e veja as oportunidades de evolução identificadas.</p><p class="dica">Os conteúdos de referência indicam sua fonte. Sugestões de melhoria não substituem procedimentos validados.</p></section></div>';
  ligarTopo();$('#inicio-busca').oninput=e=>{const q=e.target.value.trim(),rs=q?window.POPS_ORGANIZACAO.buscar(catalogoLocal(),q):[];$('#inicio-resultados').innerHTML=q?'<p class="dica">'+rs.length+' resultado(s)</p>'+rs.slice(0,12).map(cartaoConteudo).join(''):'<p class="dica">Busca nos POPs, jornadas e treinamentos já sincronizados.</p>';};
}

// A lista de POPs com 21 setores não cabe numa fileira de chips no celular.
// Então são dois níveis: primeiro a MACROÁREA, depois os setores dela — e cada
// setor mostra quantos POPs tem, inclusive ZERO. Ver o vazio é o mais útil:
// é assim que se enxerga onde falta procedimento escrito.
function renderPops(app) {
  const todos=STORE.col('pops'), alvo=ROTA.arg || '', asAreas=areas();
  const areaSel=asAreas.find(a=>norm(a.nome)===norm(alvo)), setorSel=!areaSel && alvo?alvo:'';
  const areaAberta=areaSel || (setorSel?areaDoSetor(setorSel):null);
  const daTela=todos.filter(p=>setorSel?norm(p.setor)===norm(setorSel):areaAberta?(areaAberta.setores || []).some(x=>norm(x)===norm(p.setor)):true).sort((a,b)=>String(a.codigo || '').localeCompare(String(b.codigo || '')));
  const destaques = alvo ? '' : '<div class="lc-destaques">' +
    '<section class="lc-destaque destaque-fichas"><div><div class="eyebrow">ESCOLA IMPRESILK</div><h1>Fichas visuais</h1>' +
    '<p>Escolha entre 240 temas e veja cada sequência em quatro quadrinhos ou em vídeo.</p>' +
    '<div class="lc-acoes"><a class="botao" href="#/fichas">Abrir fichas e vídeos <span aria-hidden="true">→</span></a></div></div></section>' +
    '<section class="lc-destaque"><div><div class="eyebrow">OFICINA DE PRODUÇÃO</div><h1>Fabricação de letras-caixa</h1><p>Escolha uma aula, acompanhe a fabricação e pratique com os moldes de bancada.</p><div class="lc-acoes"><a class="botao" href="#/letras-caixa">Abrir oficina <span aria-hidden="true">→</span></a><span class="lc-download"></span></div></div></section></div>';
  app.innerHTML=htmlTopo('pops')+'<div class="miolo">'+destaques+'<section class="lc-procedimentos"><h2>Biblioteca de procedimentos</h2><p>Busque pela tarefa ou navegue pelas áreas.</p></section><div class="chips"><a class="chip '+(!alvo?'marcado':'')+'" href="#/pops">Todos · '+todos.length+'</a>'+asAreas.map(a=>'<a class="chip '+(areaAberta===a?'marcado':'')+'" href="#/pops/'+encodeURIComponent(a.nome)+'">'+esc(a.nome)+'</a>').join('')+'</div>'+(areaAberta?'<div class="chips">'+(areaAberta.setores || []).map(st=>'<a class="chip '+(st===setorSel?'marcado':'')+'" href="#/pops/'+encodeURIComponent(st)+'">'+esc(st)+' · '+todos.filter(p=>p.setor===st).length+'</a>').join('')+'</div>':'')+'<section class="card"><div class="painel-grid"><div class="campo busca-global"><label for="pop-busca">Buscar neste grupo</label><input id="pop-busca" type="search" placeholder="Código, material ou instrução"></div><div class="campo"><label for="pop-filtro">Mostrar</label><select id="pop-filtro"><option value="todos">Todos os procedimentos</option><option value="pendentes">Minha leitura pendente</option><option value="lidos">Minha leitura em dia</option><option value="revisar">Precisam de revisão</option></select></div></div><p id="pop-contagem" class="dica" aria-live="polite"></p></section><div id="pop-resultados" class="conteudo-grid"></div>'+(souAdmin() || meusSetores().length?'<div class="acoes"><a class="botao" href="#/editor/pop/novo">Criar procedimento</a></div>':'')+'</div>';
  if (!alvo) window.ESCOLA_LETRAS?.ligarDownload?.(app.querySelector('.lc-download'));
  const pintar=()=>{
    const busca=$('#pop-busca').value, filtro=$('#pop-filtro').value;
    const encontrados=window.POPS_ORGANIZACAO.buscar({pops:daTela},busca).filter(p=>{const l=minhaLeitura(p.id),emDia=l?.versaoLida===(p.versao || '1.0');return filtro==='pendentes'?!emDia:filtro==='lidos'?emDia:filtro==='revisar'?!revisaoPop(p).validada:true;});
    $('#pop-contagem').textContent=encontrados.length+' procedimento(s) neste filtro';
    $('#pop-resultados').innerHTML=encontrados.length?encontrados.map(p=>{const l=minhaLeitura(p.id),ok=l?.versaoLida===(p.versao || '1.0'),r=revisaoPop(p);return '<a class="item-lista" href="#/pop/'+encodeURIComponent(p.id)+'"><div class="cod">'+esc(p.codigo || 'POP')+' · v'+esc(p.versao || '1.0')+'</div><h2>'+esc(p.titulo)+'</h2><p>'+esc(p.objetivo || '')+'</p><div class="meta"><span class="selo setor">'+esc(p.setor || 'Geral')+'</span><span class="selo '+(ok?'lido':'pendente')+'">'+(ok?'Leitura em dia':l?'Mudou · releia':'Não lido')+'</span><span class="selo '+(r.validada?'lido':'pendente')+'">'+esc(r.rotulo)+'</span></div></a>';}).join(''):'<div class="card"><h2>Nenhum procedimento encontrado</h2><p>Tente outra palavra ou altere os filtros.</p></div>';
  };$('#pop-busca').oninput=pintar;$('#pop-filtro').onchange=pintar;pintar();ligarTopo();
}
function baseConhecimento() { return window.POPS_CONHECIMENTO.criar(STORE.getConhecimento()); }
function htmlRelacionados(p) {
  const dados=catalogoLocal(), base=baseConhecimento(), sugestoes=base.relacionados(p);
  const vinculados=window.POPS_ORGANIZACAO.relacionados(p,dados);
  const ids=new Set(vinculados.map(x=>x.tipo+':'+x.id));
  const relacionados=dados.pops.filter(x=>sugestoes.pops.includes(x.codigo) && !ids.has('pop:'+x.id));
  const jornadas=dados.jornadas.filter(x=>sugestoes.jornadas.some(j=>j.id===x.id) && !ids.has('jornada:'+x.id));
  return '<section class="card conteudo-relacionado"><h2>Conexões deste procedimento</h2>'+(vinculados.length?'<h3>Vínculos registrados</h3>'+vinculados.map(cartaoConteudo).join(''):'<p class="dica">Ainda não há vínculos registrados pela gestão.</p>')+(relacionados.length || jornadas.length?'<h3>Referências relacionadas</h3><p class="dica">Sugestões da base documental para consultar o processo completo.</p><div class="conteudo-grid">'+relacionados.slice(0,4).map(x=>cartaoConteudo({...x,tipo:'pop'})).join('')+jornadas.slice(0,3).map(x=>cartaoConteudo({...x,tipo:'jornada'})).join('')+'</div>':'')+sugestoes.topicos.map(t=>'<a class="botao suave" href="#/conhecimento/'+encodeURIComponent(t.id)+'">'+esc(t.titulo)+'</a>').join(' ')+'</section>';
}
function abasConhecimento(referencias) {
  if (souAluno()) return '';
  return '<nav class="chips treino-abas" aria-label="Base de conhecimento"><a class="chip '+(!referencias?'marcado':'')+'" href="#/conhecimento"'+(!referencias?' aria-current="page"':'')+'>Treinamentos</a><a class="chip '+(referencias?'marcado':'')+'" href="#/conhecimento/referencias"'+(referencias?' aria-current="page"':'')+'>Referências da empresa</a></nav>';
}
function atribuirTreinamento(t) {
  if (!souAdmin()) return;
  abrirLote([{tipo:'treinamento',id:t.id,titulo:t.titulo,grupo:'Treinamentos'}]);
}
function renderConhecimento(app) {
  if (ROTA.arg && souAluno()) { location.hash = '#/conhecimento'; return; }
  if (ROTA.arg) { renderReferencias(app); return; }
  const lista=STORE.col('treinamentos').slice().sort((a,b)=>String(a.titulo).localeCompare(String(b.titulo),'pt-BR'));
  const ss=[...new Set(lista.map(t=>t.setor || 'Geral'))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  app.innerHTML=htmlTopo('conhecimento')+'<div class="miolo"><header class="treino-cab"><div><div class="eyebrow">BASE DE CONHECIMENTO</div><h1>Aprender para fazer melhor.</h1><p>Treinamentos e orientações para consultar no dia a dia.</p></div>'+(souAdmin()?'<a class="botao" href="#/editor/treinamento/novo">+ Novo treinamento</a>':'')+'</header>'+abasConhecimento(false)+
    '<section class="card treino-filtros"><div class="campo"><label for="treino-busca">Encontrar treinamento</label><input id="treino-busca" type="search" placeholder="Título, assunto ou instrução"></div><div class="campo"><label for="treino-setor">Setor</label><select id="treino-setor"><option value="">Todos os setores</option>'+ss.map(x=>'<option>'+esc(x)+'</option>').join('')+'</select></div><p id="treino-contagem" class="dica" aria-live="polite"></p></section><div id="treino-lista" class="conteudo-grid"></div></div>';
  function pintar() {
    const q=norm($('#treino-busca').value), setor=$('#treino-setor').value;
    const encontrados=lista.filter(t=>(!setor || (t.setor || 'Geral')===setor) && norm([t.titulo,t.resumo,t.setor,t.responsavel,blocosParaTexto(t.blocos),(t.materiais || []).map(m=>m.titulo).join(' ')].join(' ')).includes(q));
    $('#treino-contagem').textContent=encontrados.length+' de '+lista.length+' treinamento(s)';
    $('#treino-lista').innerHTML=encontrados.length?encontrados.map(t=>{
      const c=conclusaoDe({tipo:'treinamento',refId:t.id},SESSAO.usuario), emDia=c && !c.desatualizado && !c.vencido;
      const status=emDia?'Leitura em dia':c?.desatualizado?'Nova versão · releia':c?.vencido?'Reciclagem pendente':'Ainda não concluído';
      return '<article class="card treino-card"><div class="meta"><span class="selo setor">'+esc(t.setor || 'Geral')+'</span><span class="selo '+(emDia?'lido':'pendente')+'">'+status+'</span></div><h2><a href="#/treinamento/'+encodeURIComponent(t.id)+'">'+esc(t.titulo)+'</a></h2><p>'+esc(t.resumo || 'Abra para consultar as instruções e os materiais de apoio.')+'</p><div class="dica">Versão '+esc(t.versao || '1.0')+((t.materiais || []).length?' · '+t.materiais.length+' material(is) de apoio':'')+'</div>'+(t.revisadoEm?'<p class="dica">Atualizado em '+fmtData(t.revisadoEm)+(t.revisadoPor?' por '+esc(t.revisadoPor):'')+'</p>':'')+'<div class="acoes"><a class="botao mini suave" href="#/treinamento/'+encodeURIComponent(t.id)+'">Abrir treinamento</a>'+(souAdmin()?'<a class="botao mini fantasma" href="#/editor/treinamento/'+encodeURIComponent(t.id)+'">Editar</a><button class="botao mini fantasma" data-atribuir-treino="'+esc(t.id)+'" aria-label="Atribuir '+esc(t.titulo)+'">Atribuir</button>':'')+'</div></article>';
    }).join(''):'<section class="card treino-vazio"><h2>'+(lista.length?'Nenhum resultado':'O conhecimento da equipe começa aqui')+'</h2><p>'+(lista.length?'Tente outra palavra ou selecione todos os setores.':souAdmin()?'Cadastre um treinamento específico com instruções e materiais de apoio. Depois, escolha quem precisa fazê-lo.':'Os treinamentos cadastrados pela gestão aparecerão aqui.')+'</p></section>';
    $$('[data-atribuir-treino]').forEach(bt=>bt.onclick=()=>atribuirTreinamento(STORE.um('treinamentos',bt.dataset.atribuirTreino)));
  }
  $('#treino-busca').oninput=pintar;$('#treino-setor').onchange=pintar;pintar();ligarTopo();
}

function renderReferencias(app) {
  const k=baseConhecimento(), alvo=ROTA.arg;
  const fontesHtml=t=>(t.fontes || []).map(id=>{const f=k.fonteDe(id);return f?'<li>'+esc(f.titulo)+' · '+fmtData(f.data)+(f.url && /^https:\/\//.test(f.url)?' · <a href="'+esc(f.url)+'" target="_blank" rel="noopener noreferrer">Abrir documento</a>':'')+'</li>':'';}).join('');
  const topico=t=>'<article class="card conhecimento-card"><div class="meta"><span class="selo setor">'+esc(k.status[t.status] || t.status || 'Referência')+'</span></div><h2>'+esc(t.titulo)+'</h2><p>'+esc(t.resumo)+'</p><ol>'+t.passos.map(x=>'<li>'+esc(x)+'</li>').join('')+(t.pendencias.length?'<div class="aviso amarelo"><b>Pontos para conferir</b><ul>'+t.pendencias.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':'')+'<div class="chips">'+STORE.col('pops').filter(p=>t.codigos.includes(p.codigo)).map(p=>'<a class="chip" href="#/pop/'+encodeURIComponent(p.id)+'">'+esc(p.codigo)+'</a>').join('')+'</div><details class="fonte-nota"><summary>Fontes desta orientação</summary><ul>'+fontesHtml(t)+'</ul></details></article>';
  app.innerHTML=htmlTopo('conhecimento')+'<div class="miolo"><header class="treino-cab"><div><div class="eyebrow">BASE DE CONHECIMENTO</div><h1>Referências da empresa</h1><p>'+esc(k.aviso || 'A base de conhecimento será carregada na próxima sincronização com internet.')+'</p></div></header>'+abasConhecimento(true)+(k.identidade?.missao?'<div class="painel-grid"><section class="card"><div class="sub">Nossa missão</div><h2>'+esc(k.identidade.missao)+'</h2></section><section class="card"><div class="sub">Nossa visão</div><h2>'+esc(k.identidade.visao)+'</h2></section></div>':'')+'<div class="card"><div class="campo busca-global"><label for="conhecimento-busca">Buscar na base</label><input id="conhecimento-busca" type="search" placeholder="Compras, preços, passagem de setor, comissões…"></div><div class="chips"><button class="chip" id="conhecimento-todos">Todos os temas</button></div><p class="dica">Organizado em '+fmtData(k.compiladoEm)+'. A data de cada fonte aparece no tema.</p></div><div id="conhecimento-lista"></div>'+(k.identidade?.missao?'<details class="card"><summary>Os 12 valores da Impresilk</summary>'+k.identidade.valores.map(v=>'<h3>'+esc(v.titulo)+'</h3><p>'+esc(v.texto)+'</p>').join('')+'</details>':'')+'</div>';
  const pintar=q=>{const itens=k.buscar(q);$('#conhecimento-lista').innerHTML=itens.length?itens.map(topico).join(''):'<div class="card">Nenhum tema encontrado. Confira a sincronização ou tente outra busca.</div>';};
  const escolhido=k.topicos.find(t=>t.id===alvo);if(escolhido)$('#conhecimento-lista').innerHTML=topico(escolhido);else pintar('');
  $('#conhecimento-busca').oninput=e=>pintar(e.target.value);$('#conhecimento-todos').onclick=()=>{$('#conhecimento-busca').value='';pintar('');};ligarTopo();
}

function renderPop(app) {
  const p = STORE.um('pops', ROTA.arg);
  if (!p) {
    // Na primeira abertura o aparelho ainda pode estar sem a lista. Mantenha
    // o destino para o próximo pull, sem antecipar dados ou ações de leitura.
    app.innerHTML = htmlTopo('pops') + '<div class="miolo"><div class="card" role="status">' +
      '<h2>Procedimento indisponível neste aparelho</h2>' +
      '<p>O documento abre aqui assim que a sincronização confirmar seu acesso. Confira a conexão ou consulte a lista.</p>' +
      '<a class="botao suave" href="#/pops">Voltar aos procedimentos</a></div></div>';
    ligarTopo();
    return;
  }
  const li = minhaLeitura(p.id);
  const desatualizada = li && li.versaoLida !== (p.versao || '1.0');
  const quemLeu = (souAdmin() || possoEditar(p))
    ? STORE.col('leituras').filter(l => l.popId === p.id)
    : [];
  app.innerHTML = htmlTopo('pops') +
    '<div class="miolo">' +
    '<div class="card pop-cab">' +
    (p.codigo ? '<div class="cod" style="color:var(--cinza-4); font-weight:700; font-size:12.5px">' + esc(p.codigo) + '</div>' : '') +
    '<h1>' + esc(p.titulo) + '</h1>' +
    '<div class="linha-meta"><span class="selo setor">' + esc(p.setor || 'Geral') + '</span>' +
    '<span>versão ' + esc(p.versao || '1.0') + '</span>' +
    (p.revisadoEm ? '<span>atualizado em ' + fmtData(p.revisadoEm) + '</span>' : '') +
    (p.responsavel ? '<span>executa: ' + esc(p.responsavel) + '</span>' : '') + '</div>' +
    (p.objetivo ? '<div class="aviso azul" style="margin-bottom:0"><b>Objetivo:</b> ' + esc(p.objetivo) + '</div>' : '') +
    '</div>' +
    (p.epis && p.epis.length ? '<div class="card"><div class="sub">EPIs obrigatórios</div><div class="chips" style="margin:0">' +
      p.epis.map(e => '<span class="chip">🦺 ' + esc(e) + '</span>').join('') + '</div></div>' : '') +
    '<div class="aviso '+(revisaoPop(p).validada?'verde':'amarelo')+'"><b>'+esc(revisaoPop(p).rotulo)+'</b> · '+(revisaoPop(p).validada?'Conferido por '+esc(revisaoPop(p).por)+' em '+fmtData(revisaoPop(p).em):'Este conteúdo ainda precisa de conferência do responsável. O registro de leitura não comprova habilitação técnica.')+'</div>' +
    '<div class="card pop-leitura">' + blocosParaHtml(p.blocos) + '</div>' +
    ((p.fontes || []).length?'<div class="card fonte-nota"><h2>Fontes registradas</h2><ul>'+p.fontes.map(f=>'<li>'+esc(f)+'</li>').join('')+'</ul></div>':'') +
    htmlRelacionados(p) +
    (desatualizada ? '<div class="aviso amarelo">Este POP mudou desde a sua última leitura (você leu a v' + esc(li.versaoLida) + '). Releia e confirme de novo.</div>' : '') +
    '<div class="acoes">' +
    (li && !desatualizada
      ? '<div class="aviso verde" style="flex:1">✓ Você leu e confirmou em ' + fmtDataHora(li.em) + '</div>'
      : '<button class="botao verde largo" id="bt-li">✔ Li e entendi este procedimento</button>') +
    '</div>' +
    '<div class="acoes"><button class="botao suave" id="bt-whats">💬 Enviar por WhatsApp</button>' +
    (possoEditar(p) ? '<a class="botao suave" href="#/editor/pop/' + p.id + '">✏️ Editar</a>' : '') + '</div>' +
    (quemLeu.length ? '<div class="card"><div class="sub">Quem já leu (' + quemLeu.length + ')</div>' +
      quemLeu.map(l => '<div style="padding:4px 0; border-bottom:1px dashed var(--borda); font-size:14.5px">' +
        esc(l.nome || l.usuario) + ' · v' + esc(l.versaoLida) + ' · ' + fmtDataHora(l.em) +
        (l.versaoLida !== (p.versao || '1.0') ? ' <span class="selo pendente">versão antiga</span>' : '') + '</div>').join('') + '</div>' : '') +
    '</div>';
  ligarTopo();
  const bt = $('#bt-li');
  if (bt) bt.onclick = () => { if (!registrarLeitura(p)) return; toast(mensagemSalvo()); renderApp(); };
  $('#bt-whats').onclick = () => abrirEnviarWhats(p, 'pop');
}

// A fabricação não é uma lista de cursos: é a PEÇA andando pela fábrica. Por
// isso a tela é organizada pelas 4 linhas de produção, mostrando o fluxo real
// (Corte → Metalurgia → Pintura → ...) e, em cada etapa, a jornada que a
// ensina. Etapa sem jornada aparece assim mesmo — o buraco no treinamento fica
// visível em vez de escondido.
function renderFab(app) {
  const js = STORE.col('jornadas');
  const ls = linhas();
  const jornadaDe = setor => js.find(j => norm(j.setor) === norm(setor));
  const pctDe = j => {
    if (!j) return null;
    const total = (j.etapas || []).length;
    const feitas = etapasFeitas(j, meuProgresso(j.id));
    return total ? Math.round(feitas / total * 100) : 0;
  };
  const semLinha = js.filter(j => !j.linha);

  app.innerHTML = htmlTopo('fab') +
    '<div class="miolo">' +
    '<div class="card"><div class="sub">Como a peça é feita</div>' +
    '<p class="bloco-par">A Impresilk tem <b>' + ls.length + ' linhas de produção</b>. Cada etapa abaixo tem uma jornada que ensina aquele processo do começo ao fim, na ordem em que a peça anda pela fábrica.</p></div>' +
    ls.map(l => {
      const fluxo = l.fluxo || [];
      const comJornada = fluxo.filter(f => jornadaDe(f.setor)).length;
      return '<div class="card">' +
        '<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">' +
        '<h3 style="margin:0;font-size:17.5px">' + esc(l.ic || '') + ' ' + esc(l.nome) + '</h3>' +
        '<span class="selo setor">' + comJornada + '/' + fluxo.length + ' com jornada</span></div>' +
        (l.resumo ? '<p class="bloco-par" style="margin-top:4px">' + esc(l.resumo) + '</p>' : '') +
        '<div class="fluxo">' +
        fluxo.map((f, i) => {
          const j = jornadaDe(f.setor);
          const pct = pctDe(j);
          const cls = !j ? ' sem' : (pct >= 100 ? ' feita' : (pct ? ' andando' : ''));
          const dentro =
            '<div class="fx-etapa' + cls + '">' +
            '<div class="fx-n">' + (i + 1) + '</div>' +
            '<div class="fx-t"><b>' + esc(f.etapa) + '</b>' +
            '<span>' + esc(f.setor) + '</span></div>' +
            '<div class="fx-st">' + (!j ? 'sem jornada'
              : (pct >= 100 ? '🎓' : (pct ? pct + '%' : 'começar'))) + '</div>' +
            '</div>';
          return j ? '<a href="#/jornada/' + j.id + '" class="fx-link">' + dentro + '</a>' : dentro;
        }).join('') +
        '</div></div>';
    }).join('') +
    (semLinha.length ? '<div class="card"><div class="sub">Fora das linhas</div>' +
      semLinha.map(j => '<a class="item-lista" href="#/jornada/' + j.id + '" style="margin-bottom:6px">' +
        '<h3>' + esc(j.titulo) + '</h3></a>').join('') + '</div>' : '') +
    (souAdmin() ? '<div class="acoes"><a class="botao suave largo" href="#/editor/jornada/novo">➕ Nova jornada</a></div>' : '') +
    '</div>';
  ligarTopo();
}

function renderJornada(app) {
  const j = STORE.um('jornadas', ROTA.arg);
  if (!j) { location.hash = '#/fab'; return; }
  const pr = meuProgresso(j.id);
  const etapas = j.etapas || [];
  const feitas = etapasFeitas(j, pr);
  const pct = etapas.length ? Math.round(feitas / etapas.length * 100) : 0;
  app.innerHTML = htmlTopo('fab') +
    '<div class="miolo">' +
    '<div class="card pop-cab"><h1>' + esc(j.titulo) + '</h1>' +
    '<div class="linha-meta">' + (j.nivel ? '<span class="selo setor">' + esc(j.nivel) + '</span>' : '') +
    '<span>' + etapas.length + ' etapas</span><span>v' + esc(j.versao || '1.0') + '</span></div>' +
    (j.descricao ? '<p class="bloco-par">' + esc(j.descricao) + '</p>' : '') +
    '<div class="prog-barra"><i style="width:' + pct + '%"></i></div>' +
    (pct >= 100 ? '<div class="aviso verde">🎓 Jornada concluída em ' + fmtDataHora(pr.concluidaEm) + '. Você domina este processo.</div>' : '') +
    '</div>' +
    '<div class="card">' +
    etapas.map((e, i) => {
      const feita = !!(pr.etapas || {})[e.id];
      const liberada = i === 0 || !!(pr.etapas || {})[(etapas[i - 1] || {}).id];
      return '<div class="etapa-linha" data-etapa="' + i + '">' +
        '<div class="etapa-num' + (feita ? ' feita' : '') + '">' + (feita ? '✓' : (i + 1)) + '</div>' +
        '<div class="t"><b>' + esc(e.titulo) + '</b>' +
        '<span>' + (feita ? 'concluída' : (liberada ? 'disponível' : 'conclua a etapa anterior')) + '</span></div>' +
        '<div>›</div></div>';
    }).join('') +
    '</div>' +
    '<div class="acoes"><button class="botao suave" id="bt-whats">💬 Enviar por WhatsApp</button>' +
    (souAdmin() ? '<a class="botao suave" href="#/editor/jornada/' + j.id + '">✏️ Editar</a>' : '') + '</div>' +
    '</div>';
  ligarTopo();
  // A jornada não tem `blocos` — o conteúdo mora nas etapas. Manda a trilha:
  // título, descrição e a lista das etapas, com o link para fazer no app.
  $('#bt-whats').onclick = () => abrirEnviarWhats({
    id: j.id, titulo: j.titulo, versao: j.versao, setor: j.setor,
    objetivo: j.descricao || '',
    blocos: [{ tipo: 'subtitulo', texto: 'Etapas' },
             { tipo: 'passos', itens: (j.etapas || []).map(e => e.titulo) }],
  }, 'jornada');
  $$('[data-etapa]').forEach(l => l.onclick = () => {
    location.hash = '#/etapa/' + j.id + '/' + l.dataset.etapa;
  });
}

function renderEtapa(app) {
  const [jId, nStr] = (ROTA.arg || '').split('~');
  const j = STORE.um('jornadas', jId);
  const n = Number(nStr);
  if (!j || !(j.etapas || [])[n]) { location.hash = '#/fab'; return; }
  const e = j.etapas[n];
  const pr = meuProgresso(j.id);
  const feita = !!(pr.etapas || {})[e.id];
  const liberada = n === 0 || !!(pr.etapas || {})[(j.etapas[n - 1] || {}).id];
  app.innerHTML = htmlTopo('fab') +
    '<div class="miolo">' +
    '<a href="#/jornada/' + j.id + '" style="color:var(--azul); font-weight:600; text-decoration:none">← ' + esc(j.titulo) + '</a>' +
    '<div class="card pop-cab" style="margin-top:10px"><h1>Etapa ' + (n + 1) + ' · ' + esc(e.titulo) + '</h1></div>' +
    '<div class="card">' + blocosParaHtml(e.blocos) + '</div>' +
    (!liberada ? '<div class="aviso amarelo">Conclua a etapa anterior primeiro: a ordem faz parte do aprendizado.</div>' : '') +
    '<div class="acoes">' +
    (feita ? '<div class="aviso verde" style="flex:1">✓ Etapa concluída em ' + fmtDataHora(pr.etapas[e.id]) + '</div>'
      : (liberada ? '<button class="botao verde largo" id="bt-concluir">✔ Concluí esta etapa</button>' : '')) +
    '</div>' +
    (n + 1 < j.etapas.length && feita ? '<div class="acoes"><a class="botao largo" href="#/etapa/' + j.id + '/' + (n + 1) + '">Próxima etapa →</a></div>' : '') +
    '</div>';
  ligarTopo();
  const bt = $('#bt-concluir');
  if (bt) bt.onclick = () => {
    pr.etapas = pr.etapas || {};
    pr.etapas[e.id] = new Date().toISOString();
    if (j.etapas.length && etapasFeitas(j, pr) === j.etapas.length && !pr.concluidaEm) pr.concluidaEm = new Date().toISOString();
    pr.etapas = Object.fromEntries((j.etapas || []).filter(e => pr.etapas[e.id]).map(e => [e.id, pr.etapas[e.id]]));
    if (!salvarLocal('progresso', pr)) return;
    toast(mensagemSalvo());
    renderApp();
  };
}

/* ══════════ treinamento: ler, aceitar, concluir ══════════ */
function renderTreinamento(app) {
  const t = STORE.um('treinamentos', ROTA.arg);
  if (!t) { location.hash = '#/meus'; return; }
  const u = norm(SESSAO.usuario);
  const feito = registroDaPessoa('leituras','t','treinamentoId',t.id,u);
  const venc = expiracaoTreinamento(t, feito?.em);
  const desatualizado = feito && feito.versaoLida !== (t.versao || '1.0');
  const vencido = venc && venc < new Date();
  app.innerHTML = htmlTopo('conhecimento') +
    '<div class="miolo"><div class="acoes treino-navegacao"><a class="botao mini fantasma" href="#/conhecimento">← Treinamentos</a>' + (souAdmin()?'<a class="botao mini suave" href="#/editor/treinamento/'+encodeURIComponent(t.id)+'">Editar treinamento</a><button class="botao mini" id="treino-atribuir">Atribuir à equipe</button>':'') + '</div>' +
    '<div class="card pop-cab">' +
    '<div class="cod" style="color:var(--cinza-4);font-weight:700;font-size:12.5px">' +
    (t.tipo === 'etica' ? 'CÓDIGO DE ÉTICA' : t.tipo === 'norma' ? 'NORMA' : 'TREINAMENTO') + '</div>' +
    '<h1>' + esc(t.titulo) + '</h1>' +
    '<div class="linha-meta"><span>versão ' + esc(t.versao || '1.0') + '</span>' +
    (t.validadeMeses ? '<span>reciclagem a cada ' + esc(t.validadeMeses) + ' meses</span>' : '') + (t.setor?'<span>'+esc(t.setor)+'</span>':'') + '</div>' +
    (t.responsavel?'<p class="dica">Responsável pelo conteúdo: '+esc(t.responsavel)+'</p>':'') +
    (t.revisadoEm?'<p class="dica">Atualizado em '+fmtDataHora(t.revisadoEm)+(t.revisadoPor?' por '+esc(t.revisadoPor):'')+'</p>':'') +
    (t.resumo ? '<div class="aviso azul" style="margin-bottom:0">' + esc(t.resumo) + '</div>' : '') +
    '</div>' +
    '<div class="card">' + blocosParaHtml(t.blocos) + '</div>' +
    htmlMateriaisTreinamento(t.materiais) +
    (desatualizado ? '<div class="aviso amarelo">O documento mudou. Leia a versão atual e confirme novamente.</div>' : '') +
    (vencido ? '<div class="aviso amarelo">Sua confirmação venceu em ' + fmtData(venc.toISOString()) + '. Releia e confirme de novo.</div>' : '') +
    '<div class="acoes">' +
    (feito && !vencido && !desatualizado
      ? '<div class="aviso verde" style="flex:1">✓ ' + (t.exigeAceite ? 'Aceito' : 'Concluído') + ' em ' + fmtDataHora(feito.em) +
        (venc ? ' · vale até ' + fmtData(venc.toISOString()) : '') + '</div>'
      : '<button class="botao verde largo" id="bt-ok">' +
        (t.exigeAceite ? '✔ Li, entendi e me comprometo' : '✔ Concluí este treinamento') + '</button>') +
    '</div>' +
    '<div class="acoes"><button class="botao suave" id="bt-whats">💬 Enviar por WhatsApp</button></div>' +
    '</div>';
  ligarTopo();
  $('#bt-whats').onclick = () => abrirEnviarWhats(t, 'treinamento');
  if ($('#treino-atribuir')) $('#treino-atribuir').onclick=()=>atribuirTreinamento(t);
  const bt = $('#bt-ok');
  if (bt) bt.onclick = () => {
    if (t.exigeAceite && !confirm('Confirmar o aceite de "' + t.titulo + '"?\n\nFica registrado com o seu nome, a data e a versão do documento.')) return;
    if (!salvarLocal('leituras', {
      id: 't-' + u + '-' + t.id, usuario: u, nome: SESSAO.nome, treinamentoId: t.id,
      versaoLida: t.versao || '1.0', aceite: !!t.exigeAceite, em: new Date().toISOString(),
    })) return;
    toast(mensagemSalvo());
    renderApp();
  };
}

/* ══════════ meus treinamentos ══════════ */
function renderMeus(app) {
  const p = minhaPessoa();
  const ts = STORE.col('treinamentos').sort((a, b) => (a.ordem || 99) - (b.ordem || 99));
  const atrib = p ? atribuicoesDe(p.id) : [];
  const linha = (item, tipo, refId, obrigatorio) => {
    const c = conclusaoDe({ tipo, refId }, SESSAO.usuario);
    const t = TIPOS_CONTEUDO[tipo];
    const ok = c && !c.vencido && !c.desatualizado;
    return '<a class="item-lista" href="' + t.rota + refId + '">' +
      '<div class="cod">' + t.rot + (obrigatorio ? ' · ATRIBUÍDO A VOCÊ' : '') + '</div>' +
      '<h3>' + esc(item.titulo) + '</h3>' +
      '<div class="meta">' +
      (ok ? '<span class="selo lido">✓ feito</span>'
          : c && c.vencido ? '<span class="selo pendente">venceu: refazer</span>'
          : c && c.desatualizado ? '<span class="selo pendente">mudou: releia</span>'
          : '<span class="selo pendente">pendente</span>') +
      (item.setor ? '<span class="selo setor">' + esc(item.setor) + '</span>' : '') +
      '</div></a>';
  };
  const pend = minhasPendencias();
  app.innerHTML = htmlTopo('meus') +
    '<div class="miolo">' +
    (!p ? '<div class="aviso amarelo">Sua conta ainda não está ligada a uma ficha de colaborador. ' +
      'A gestão confere o ID do colaborador na <b>Central de Acessos</b>. Depois, suas atribuições aparecem aqui.</div>' : '') +
    (p ? '<div class="card"><div class="sub">Você</div>' +
      '<p class="bloco-par" style="margin:0"><b>' + esc(p.nome) + '</b>' +
      (p.funcao ? ' · ' + esc(p.funcao) : '') + (p.area ? ' · ' + esc(p.area) : '') + '</p>' +
      (pend.length
        ? '<div class="aviso amarelo" style="margin-bottom:0">Você tem <b>' + pend.length + '</b> pendência(s) de treinamento.</div>'
        : (atrib.length ? '<div class="aviso verde" style="margin-bottom:0">Tudo em dia ✓</div>' : '')) +
      '</div>' : '') +
    (atrib.length ? '<div class="card"><div class="sub">Atribuído a você</div>' +
      atrib.map(a => { const it = conteudoDe(a); return it ? linha(it, a.tipo, a.refId, true) : ''; }).join('') +
      '</div>' : '') +
    '<div class="card"><div class="sub">Treinamentos da empresa</div>' +
    (ts.length ? ts.map(t => linha(t, 'treinamento', t.id, false)).join('')
      : '<p class="bloco-par">Nenhum treinamento publicado.</p>') +
    '</div></div>';
  ligarTopo();
}

/* ══════════ pessoas: vincular conta e atribuir treinamento ══════════ */
function renderPessoas(app) {
  if (!souAdmin() && !meusSetores().length) { location.hash = '#/'; return; }
  const ps = pessoas();
  const semConta = ps.filter(p => !p.usuario).length;
  const conteudos = []
    .concat(STORE.col('treinamentos').map(t => ({ tipo: 'treinamento', id: t.id, titulo: t.titulo, grupo: 'Treinamentos' })))
    .concat(STORE.col('jornadas').map(j => ({ tipo: 'jornada', id: j.id, titulo: j.titulo, grupo: 'Jornadas' })))
    .concat(STORE.col('pops').map(o => ({ tipo: 'pop', id: o.id, titulo: (o.codigo ? o.codigo + ' · ' : '') + o.titulo, grupo: 'POPs' })))
    .filter(c => souAdmin() || (c.tipo === 'pop' && possoEditar(STORE.um('pops', c.id))));
  app.innerHTML = htmlTopo('pessoas') +
    '<div class="miolo">' +
    '<div class="card"><div class="sub">Pessoas</div>' +
    '<p class="bloco-par">Vindas do RH (' + ps.length + ' cadastros). As contas são ligadas pelo ID do colaborador cadastrado no RH e na Central de Acessos.</p>' +
    (semConta ? '<div class="aviso amarelo"><b>' + semConta + ' pessoa(s) sem conta vinculada.</b> Os treinamentos atribuídos só aparecem em Meus depois desse vínculo.</div>' : '') +
    (souAdmin() ? '<button class="botao suave" id="bt-sinc-pessoas">🔄 Atualizar do RH</button> ' +
      '<button class="botao suave" id="bt-lote">📤 Atribuir em lote</button>' : '') + '</div>' +
    (ps.length ? ps.map(p => {
      const at = atribuicoesValidasDe(p.id);
      const orfas = atribuicoesDe(p.id).length - at.length;
      const feitos = p.usuario ? at.filter(a => { const c = conclusaoDe(a, p.usuario); return c && !c.vencido && !c.desatualizado; }).length : 0;
      return '<div class="item-lista" data-pessoa="' + p.id + '">' +
        '<h3>' + esc(p.nome) + '</h3>' +
        '<div class="meta">' +
        (p.funcao ? '<span>' + esc(p.funcao) + '</span>' : '') +
        (p.area ? '<span class="selo setor">' + esc(p.area) + '</span>' : '') +
        (p.usuario ? '<span class="selo lido">conta: ' + esc(p.usuario) + '</span>'
                   : '<span class="selo pendente">sem conta</span>') +
        (at.length ? '<span class="selo ' + (feitos >= at.length ? 'lido' : 'pendente') + '">' +
          feitos + '/' + at.length + ' treinamentos</span>' : '') +
        (orfas ? '<span class="selo pendente">' + orfas + ' sem conteúdo</span>' : '') +
        '</div></div>';
    }).join('') : '<div class="card">Nenhuma pessoa ainda. Toque em “Atualizar do RH”.</div>') +
    '</div>';
  ligarTopo();
  const bs = $('#bt-sinc-pessoas');
  if (bs) bs.onclick = async () => {
    bs.disabled = true; bs.textContent = 'Atualizando…';
    try {
      const r = await STORE.api('sincronizarPessoas');
      await STORE.pull();
      toast(r.ativos + ' pessoa(s) atualizadas do RH'+(r.conflitos ? ' · '+r.conflitos+' vínculo(s) para conferir' : ''), 'sucesso');
      await atualizarIdentidadeRH();
      renderApp();
    } catch { toast('Não consegui falar com o servidor agora.', 'erro'); bs.disabled = false; bs.textContent = '🔄 Atualizar do RH'; }
  };
  const bl = $('#bt-lote');
  if (bl) bl.onclick = () => abrirLote(conteudos);
  $$('[data-pessoa]').forEach(el => el.onclick = () => abrirPessoa(el.dataset.pessoa, conteudos));
}

/* ══════════ atribuir em lote ══════════ */
// O Código de Ética vale para as 38 pessoas da casa. Uma a uma são 38 vezes
// abrir ficha, escolher no select, tocar em Atribuir — e no meio disso alguém
// fica de fora sem ninguém notar. Aqui é uma escolha e uma confirmação.
//
// Só admin: dar isto ao gestor exigiria casar `p.area` (texto do RH) com os
// setores dos POPs, e os nomes não batem sempre. Um alcance que o gestor não
// consegue conferir na tela é pior que não ter o botão.
//
// Grava pela fila normal (STORE.salvar, um registro por pessoa): é mais lento
// que um pedido único, mas é o caminho que sobrevive a sinal ruim e que repete
// item a item sem duplicar — o id da atribuição é derivado de pessoa+conteúdo.
function abrirLote(conteudos) {
  const grupos = [...new Set(conteudos.map(c => c.grupo))];
  const areas = [...new Set(pessoas().map(p => p.area).filter(Boolean))].sort();
  let escolhido = conteudos[0] ? conteudos[0].tipo + '|' + conteudos[0].id : '';
  let area = '';
  let busca = '';
  const marcados = new Set();

  const alvo = () => {
    const [tipo, refId] = escolhido.split('|');
    return pessoas().filter(p =>
      (!area || p.area === area) &&
      (!busca || norm(p.nome).includes(norm(busca)))
    ).map(p => ({
      p, jaTem: atribuicoesDe(p.id).some(a => a.tipo === tipo && a.refId === refId),
    }));
  };

  const m = abrirModal(
    '<h3>Atribuir em lote</h3>' +
    '<div class="campo"><label>O que atribuir</label>' +
    '<select id="lo-conteudo">' + grupos.map(g =>
      '<optgroup label="' + esc(g) + '">' + conteudos.filter(c => c.grupo === g)
        .map(c => '<option value="' + c.tipo + '|' + c.id + '">' + esc(c.titulo) + '</option>').join('') +
      '</optgroup>').join('') + '</select></div>' +
    '<div class="campo"><label>Filtrar</label>' +
    '<select id="lo-area"><option value="">Todas as áreas</option>' +
    areas.map(a => '<option value="' + esc(a) + '">' + esc(a) + '</option>').join('') + '</select>' +
    '<input type="text" id="lo-busca" placeholder="parte do nome" autocapitalize="none" style="margin-top:8px"></div>' +
    '<div style="display:flex;gap:8px;margin:10px 0">' +
    '<button class="botao mini fantasma" id="lo-todos">Marcar todos</button>' +
    '<button class="botao mini fantasma" id="lo-nenhum">Limpar</button></div>' +
    '<div id="lo-lista" class="lista-lote"></div>' +
    '<div id="lo-aviso"></div>' +
    '<button class="botao mini fantasma" id="lo-tirar" style="margin-top:10px;display:none"></button>' +
    '<div class="acoes-modal" style="display:flex;gap:10px;margin-top:14px">' +
    '<button class="botao fantasma btn-fechar">Fechar</button>' +
    '<button class="botao btn-ok" id="lo-ok">Atribuir</button></div>'
  );

  // Só a lista e o rodapé se redesenham. Redesenhar o modal inteiro apagaria o
  // que está sendo digitado na busca a cada tecla.
  function pintar() {
    const itens = alvo();
    $('#lo-lista', m).innerHTML = itens.length
      ? itens.map(({ p, jaTem }) =>
        '<label class="linha-lote' + (jaTem ? ' ja' : '') + '">' +
        '<input type="checkbox" data-lote="' + esc(p.id) + '"' +
        (jaTem ? ' checked disabled' : (marcados.has(p.id) ? ' checked' : '')) + '>' +
        '<span class="nome">' + esc(p.nome) + '</span>' +
        (p.usuario ? '' : '<span class="selo pendente">sem conta</span>') +
        (jaTem ? '<span class="selo lido">já tem</span>' : '') +
        '</label>').join('')
      : '<p class="dica">Ninguém neste filtro.</p>';
    const novos = itens.filter(x => !x.jaTem && marcados.has(x.p.id));
    const semConta = novos.filter(x => !x.p.usuario).length;
    $('#lo-aviso', m).innerHTML = semConta
      ? '<div class="aviso amarelo">' + semConta + ' pessoa(s) sem conta ligada. A atribuição fica registrada, ' +
        'mas só aparece pra pessoa depois que a conta dela for ligada na ficha.</div>'
      : '';
    const ok = $('#lo-ok', m);
    ok.textContent = novos.length ? 'Atribuir a ' + novos.length + ' pessoa(s)' : 'Atribuir';
    ok.disabled = !novos.length;
    // Volta atrás. Sem isto, atribuir o conteúdo errado a 38 pessoas custava 38
    // idas à ficha pra desfazer — e ninguém desfaz, fica todo mundo com uma
    // pendência falsa no mapa pra sempre.
    const tirar = $('#lo-tirar', m);
    const quemTem = itens.filter(x => x.jaTem).length;
    tirar.style.display = quemTem ? '' : 'none';
    tirar.textContent = 'Tirar de ' + quemTem + ' que já tem';
    $$('[data-lote]', m).forEach(cb => cb.onchange = () => {
      if (cb.checked) marcados.add(cb.dataset.lote); else marcados.delete(cb.dataset.lote);
      pintar();
    });
  }

  $('#lo-conteudo', m).onchange = e => { escolhido = e.target.value; pintar(); };
  $('#lo-area', m).onchange = e => { area = e.target.value; pintar(); };
  $('#lo-busca', m).oninput = e => { busca = e.target.value; pintar(); };
  $('#lo-todos', m).onclick = () => { alvo().forEach(x => { if (!x.jaTem) marcados.add(x.p.id); }); pintar(); };
  $('#lo-nenhum', m).onclick = () => { marcados.clear(); pintar(); };
  $('.btn-fechar', m).onclick = () => m.remove();

  $('#lo-tirar', m).onclick = () => {
    const [tipo, refId] = escolhido.split('|');
    const item = conteudos.find(c => c.tipo === tipo && c.id === refId);
    const tem = alvo().filter(x => x.jaTem);
    if (!tem.length) return;
    // Quem já CONCLUIU não entra: tirar a atribuição apagaria a pendência, mas o
    // registro de conclusão continua no banco — e a pessoa sumiria do mapa como
    // se nunca tivesse feito. Prova que existe não se esconde.
    const feitos = tem.filter(({ p }) => p.usuario &&
      conclusaoDe({ tipo, refId }, p.usuario));
    const podem = tem.filter(x => !feitos.includes(x));
    if (!podem.length) {
      toast('Todos já concluíram. Não dá para tirar sem esconder a prova.', 'erro');
      return;
    }
    if (!confirm('Tirar “' + (item ? item.titulo : '') + '” de ' + podem.length + ' pessoa(s)?' +
      (feitos.length ? '\n\n' + feitos.length + ' já concluíram e ficam como estão.' : ''))) return;
    const salvos = podem.filter(({ p }) => arquivarLocal('atribuicoes', 'a-' + p.id + '-' + tipo + '-' + refId));
    toast(salvos.length + ' de ' + podem.length + ' alterações guardadas · aguardando sincronização');
    m.remove(); renderApp();
  };

  $('#lo-ok', m).onclick = () => {
    const [tipo, refId] = escolhido.split('|');
    const item = conteudos.find(c => c.tipo === tipo && c.id === refId);
    const novos = alvo().filter(x => !x.jaTem && marcados.has(x.p.id));
    if (!novos.length) return;
    if (!confirm('“' + (item ? item.titulo : '') + '” vai para ' + novos.length + ' pessoa(s).\n\n' +
      'Dá pra tirar de cada uma depois, na ficha dela.')) return;
    const agora = new Date().toISOString();
    const salvos = novos.filter(({ p }) => salvarLocal('atribuicoes', {
      id: 'a-' + p.id + '-' + tipo + '-' + refId,
      pessoaId: p.id, tipo, refId, atribuidoPor: SESSAO.nome, em: agora,
    }));
    toast(salvos.length + ' de ' + novos.length + ' atribuições guardadas · aguardando sincronização');
    m.remove(); renderApp();
  };

  pintar();
}

function abrirPessoa(pessoaId, conteudos) {
  const p = STORE.um('pessoas', pessoaId);
  if (!p) return;
  const at = atribuicoesDe(p.id);
  const grupos = [...new Set(conteudos.map(c => c.grupo))];
  const m = abrirModal(
    '<h3>' + esc(p.nome) + '</h3>' +
    '<p class="dica">' + esc([p.funcao, p.area].filter(Boolean).join(' · ')) + '</p>' +
    '<div class="aviso azul"><b>Cadastro do RH</b><p>'+esc(p.usuario?'Conta da equipe: '+p.usuario:'Sem conta vinculada na Central de Acessos.')+'</p><p class="dica">A ficha profissional vem do RH. A conta é ligada pelo identificador do colaborador na Central de Acessos; nomes parecidos não criam vínculos.</p></div>' +
    '<div class="sub" style="margin-top:16px">Treinamentos atribuídos</div>' +
    '<div id="pe-lista">' +
    (at.length ? at.map(a => {
      const it = conteudoDe(a);
      const c = p.usuario ? conclusaoDe(a, p.usuario) : null;
      const ok = c && !c.vencido && !c.desatualizado;
      return '<div style="display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px dashed var(--borda)">' +
        '<span style="flex:1;font-size:14.5px">' + esc(it ? it.titulo : '(removido)') + '</span>' +
        '<span class="selo ' + (ok ? 'lido' : 'pendente') + '">' + (ok ? '✓' : 'pendente') + '</span>' +
        (souAdmin() ? '<button class="botao mini fantasma" data-tirar="' + esc(a.id) + '">tirar</button>' : '') + '</div>';
    }).join('') : '<p class="dica">Nada atribuído ainda.</p>') +
    '</div>' +
    '<div class="campo" style="margin-top:14px"><label>Adicionar</label>' +
    '<select id="pe-novo">' + grupos.map(g =>
      '<optgroup label="' + esc(g) + '">' + conteudos.filter(c => c.grupo === g)
        .map(c => '<option value="' + c.tipo + '|' + c.id + '">' + esc(c.titulo) + '</option>').join('') +
      '</optgroup>').join('') + '</select></div>' +
    '<div class="acoes-modal" style="display:flex;gap:10px;margin-top:14px">' +
    '<button class="botao fantasma btn-fechar">Fechar</button>' +
    '<button class="botao suave btn-add">➕ Atribuir</button>' +
    '</div>'
  );
  $('.btn-fechar', m).onclick = () => m.remove();
  $('.btn-add', m).onclick = () => {
    const [tipo, refId] = $('#pe-novo', m).value.split('|');
    if (!tipo || !refId) { toast('Não há conteúdo disponível para atribuir neste setor.', 'erro'); return; }
    if (atribuicoesDe(p.id).some(a => a.tipo === tipo && a.refId === refId)) {
      toast('Já está atribuído.', 'erro'); return;
    }
    if (!salvarLocal('atribuicoes', {
      id: 'a-' + p.id + '-' + tipo + '-' + refId,
      pessoaId: p.id, tipo, refId,
      atribuidoPor: SESSAO.nome, em: new Date().toISOString(),
    })) return;
    toast(mensagemSalvo());
    m.remove(); abrirPessoa(pessoaId, conteudos);
  };
  $$('[data-tirar]', m).forEach(b => b.onclick = () => {
    if (!arquivarLocal('atribuicoes', b.dataset.tirar)) return;
    m.remove(); abrirPessoa(pessoaId, conteudos);
  });
}

/* ══════════ mapa de treinamento (admin/gestor) ══════════ */
function renderMapa(app) {
  if (!souAdmin() && !meusSetores().length) { location.hash = '#/'; return; }
  const meus = meusSetores();
  const pops = STORE.col('pops').filter(p => souAdmin() || meus.some(s => norm(s) === norm(p.setor)))
    .sort((a, b) => String(a.codigo || '').localeCompare(String(b.codigo || '')));
  const jornadas = STORE.col('jornadas');
  const leituras = STORE.col('leituras');
  const progresso = STORE.col('progresso');
  const pessoas = new Map();
  STORE.col('pessoas').forEach(p => { if (p.usuario) pessoas.set(norm(p.usuario), p.nome); });
  const contaAtual=r=>STORE.col('pessoas').find(p=>r.colaboradorId && p.colaboradorId===r.colaboradorId && p.usuario);
  leituras.forEach(l => { if (!contaAtual(l) && !pessoas.has(l.usuario)) pessoas.set(l.usuario, l.nome || l.usuario); });
  progresso.forEach(p => { if(!contaAtual(p)) pessoas.set(p.usuario, p.nome || p.usuario); });
  const nomes = [...pessoas.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  app.innerHTML = htmlTopo('mapa') +
    '<div class="miolo">' +
    '<div class="card"><div class="sub">Mapa de treinamento</div>' +
    '<p class="bloco-par">Quem leu cada POP e quem concluiu cada jornada. Inclui as pessoas com conta vinculada, mesmo sem nenhuma leitura. Pessoas sem conta aparecem em Pessoas para a gestão vincular.</p></div>' +
    '<div class="card rolagem-x"><div class="sub">POPs</div>' +
    '<table class="tab-mapa"><tr><th>Pessoa</th>' +
    pops.map(p => '<th title="' + esc(p.titulo) + '">' + esc(p.codigo || p.titulo.slice(0, 10)) + '</th>').join('') + '</tr>' +
    (nomes.length ? nomes.map(([u, nome]) => '<tr><td>' + esc(nome) + '</td>' +
      pops.map(p => {
        const l = registroDaPessoa('leituras','l','popId',p.id,u);
        const ok = l && l.versaoLida === (p.versao || '1.0');
        return '<td class="' + (ok ? 'ok' : 'nao') + '">' + (ok ? '✓' : (l ? 'v.antiga' : '—')) + '</td>';
      }).join('') + '</tr>').join('') : '<tr><td colspan="' + (pops.length + 1) + '">Ninguém registrou leitura ainda.</td></tr>') +
    '</table></div>' +
    '<div class="card rolagem-x"><div class="sub">Jornadas</div>' +
    '<table class="tab-mapa"><tr><th>Pessoa</th>' +
    jornadas.map(j => '<th>' + esc(j.titulo.slice(0, 18)) + '</th>').join('') + '</tr>' +
    (nomes.length ? nomes.map(([u, nome]) => '<tr><td>' + esc(nome) + '</td>' +
      jornadas.map(j => {
        const pr = registroDaPessoa('progresso','j','jornadaId',j.id,u);
        const total = (j.etapas || []).length;
        const feitas = etapasFeitas(j, pr);
        return '<td class="' + (feitas >= total && total ? 'ok' : 'nao') + '">' +
          (feitas >= total && total ? '🎓' : (feitas ? feitas + '/' + total : '—')) + '</td>';
      }).join('') + '</tr>').join('') : '<tr><td colspan="' + (jornadas.length + 1) + '">Ninguém começou ainda.</td></tr>') +
    '</table></div>' +
    '</div>';
  ligarTopo();
}

/* ══════════ editores ══════════ */
function htmlMateriaisTreinamento(materiais) {
  const links=(Array.isArray(materiais)?materiais:[]).filter(m=>m && window.POPS_TREINAMENTOS.urlSegura(m.url));
  if (!links.length) return '';
  return '<section class="card"><h2>Materiais de apoio</h2><p class="dica">Os links abrem em outra aba. Alguns materiais podem exigir acesso do responsável.</p><div class="treino-materiais">'+links.map(m=>'<a class="treino-material" href="'+esc(m.url)+'" target="_blank" rel="noopener noreferrer"><b>'+esc(m.titulo)+'</b><span>'+esc(new URL(m.url).hostname)+' · Abrir ↗</span></a>').join('')+'</div></section>';
}
function renderEditorTreinamento(app) {
  if (!souAdmin()) { location.hash='#/conhecimento'; return; }
  const novo=ROTA.arg==='novo';
  const t=novo?{id:uuid(),titulo:'',tipo:'treinamento',setor:'',resumo:'',blocos:[],materiais:[],versao:'1.0',exigeAceite:false,validadeMeses:0}:STORE.um('treinamentos',ROTA.arg);
  if (!t) { location.hash='#/conhecimento'; return; }
  const textoOriginal=blocosParaTexto(t.blocos);
  let materiais=(t.materiais || []).map(m=>({...m}));
  const tipos=[...new Set([t.tipo || '', 'treinamento','norma','etica'])];
  const tiposRot={treinamento:'Treinamento',norma:'Norma',etica:'Código de ética','':'Treinamento (cadastro anterior)'};
  const ss=[...new Set(['',...(t.setor?[t.setor]:[]),...setores()])];
  app.innerHTML=htmlTopo('conhecimento')+'<div class="miolo treino-editor"><div class="treino-cab"><div><div class="eyebrow">BASE DE CONHECIMENTO</div><h1>'+(novo?'Novo treinamento':'Editar treinamento')+'</h1><p>Transforme uma orientação em conteúdo que a equipe pode consultar.</p></div><a class="botao fantasma" href="'+(novo?'#/conhecimento':'#/treinamento/'+encodeURIComponent(t.id))+'">Voltar</a></div><form id="treino-form" novalidate>'+
    '<section class="card"><h2>Sobre o treinamento</h2><div class="campo"><label for="tr-titulo">Título *</label><input id="tr-titulo" maxlength="200" required value="'+esc(t.titulo)+'" placeholder="Ex.: Conferência antes de sair para instalação"></div><div class="painel-grid"><div class="campo"><label for="tr-setor">Setor</label><select id="tr-setor">'+ss.map(x=>'<option value="'+esc(x)+'"'+(x===(t.setor || '')?' selected':'')+'>'+esc(x || 'Geral · todos os setores')+'</option>').join('')+'</select></div><div class="campo"><label for="tr-resp">Responsável pelo conteúdo</label><input id="tr-resp" maxlength="200" value="'+esc(t.responsavel || '')+'" placeholder="Nome ou função"></div></div><div class="campo"><label for="tr-resumo">Resumo</label><textarea id="tr-resumo" class="treino-resumo" maxlength="2000" placeholder="O que a pessoa aprenderá e quando usar">'+esc(t.resumo || '')+'</textarea></div></section>'+
    '<section class="card"><h2>O que precisa ser aprendido</h2><div class="campo"><label for="tr-conteudo">Conteúdo e instruções *</label><textarea id="tr-conteudo" class="treino-conteudo" required placeholder="Explique a atividade, os cuidados e como conferir o resultado.">'+esc(textoOriginal)+'</textarea><p class="dica">Use ## para subtítulo, 1. para passo, - para lista, ! para destaque, !! para alerta e [ ] para checklist.</p></div><details id="tr-previa"><summary>Ver como ficará a leitura</summary><div id="tr-previa-corpo" class="treino-previa"></div></details></section>'+
    '<section class="card"><h2>Materiais de apoio</h2><p class="dica">Inclua links HTTPS de vídeos, PDFs, apresentações ou outros documentos. Até 20 materiais.</p><div id="tr-materiais"></div><button type="button" id="tr-add-material" class="botao mini suave">+ Adicionar material</button></section>'+
    '<section class="card"><h2>Versão e confirmação</h2><div class="painel-grid"><div class="campo"><label for="tr-versao">Versão *</label><input id="tr-versao" maxlength="40" required value="'+esc(t.versao || '1.0')+'"><p class="dica">Ao mudar as instruções, use outra versão (ex.: 1.1). Quem já concluiu verá que precisa reler.</p></div><div class="campo"><label for="tr-validade">Reciclagem a cada (meses)</label><input id="tr-validade" type="number" min="0" max="120" step="1" value="'+esc(t.validadeMeses || 0)+'"><p class="dica">0 = sem vencimento programado.</p></div><div class="campo"><label for="tr-tipo">Tipo de conteúdo</label><select id="tr-tipo">'+tipos.map(x=>'<option value="'+esc(x)+'"'+(x===(t.tipo || '')?' selected':'')+'>'+esc(tiposRot[x] || x)+'</option>').join('')+'</select></div></div><label class="linha-lote"><input type="checkbox" id="tr-aceite"'+(t.exigeAceite?' checked':'')+'><span>Pedir confirmação de leitura e compromisso com as orientações.</span></label><p class="dica">O conteúdo fica disponível à equipe. Depois de salvar, use “Atribuir à equipe” para indicar quem precisa fazê-lo.</p></section>'+
    '<div id="tr-erro" class="aviso amarelo" role="alert" tabindex="-1" hidden></div><div class="acoes treino-salvar"><button class="botao" type="submit" id="tr-salvar">Salvar treinamento</button>'+(!novo?'<button class="botao fantasma" type="button" id="tr-arquivar">Arquivar treinamento</button>':'')+'</div></form></div>';
  function lerMateriais() {
    $$('[data-material]').forEach((el,i)=>{materiais[i]={...materiais[i],titulo:$('[data-material-titulo]',el).value.trim(),url:$('[data-material-url]',el).value.trim()};});
  }
  function pintarMateriais() {
    $('#tr-materiais').innerHTML=materiais.map((m,i)=>'<div class="treino-material-editor" data-material="'+i+'"><div class="campo"><label for="tr-mtitulo-'+i+'">Nome do material '+(i+1)+'</label><input id="tr-mtitulo-'+i+'" data-material-titulo maxlength="200" value="'+esc(m.titulo)+'" placeholder="Ex.: Vídeo de demonstração"></div><div class="campo"><label for="tr-murl-'+i+'">Link HTTPS</label><input id="tr-murl-'+i+'" data-material-url type="url" maxlength="2000" value="'+esc(m.url)+'" placeholder="https://…"></div><button type="button" class="botao mini fantasma" data-remover-material="'+i+'" aria-label="Remover material '+(i+1)+'">Remover</button></div>').join('');
    $('#tr-add-material').disabled=materiais.length>=20;
    $$('[data-remover-material]').forEach(bt=>bt.onclick=()=>{lerMateriais();materiais.splice(Number(bt.dataset.removerMaterial),1);pintarMateriais();$('#tr-add-material').focus();});
  }
  $('#tr-add-material').onclick=()=>{lerMateriais();if(materiais.length>=20)return;materiais.push({titulo:'',url:''});pintarMateriais();$('#tr-mtitulo-'+(materiais.length-1)).focus();};
  $('#tr-previa').ontoggle=()=>{if($('#tr-previa').open)$('#tr-previa-corpo').innerHTML=blocosParaHtml(textoParaBlocos($('#tr-conteudo').value)) || '<p class="dica">Escreva as instruções para visualizar.</p>';};
  $('#tr-conteudo').oninput=()=>{if($('#tr-previa').open)$('#tr-previa').ontoggle();};
  function erro(msg) {const el=$('#tr-erro');el.hidden=false;el.textContent=msg;el.focus();}
  $('#treino-form').onsubmit=e=>{
    e.preventDefault();lerMateriais();
    const textoAtual=$('#tr-conteudo').value;
    const salvo={...t,titulo:$('#tr-titulo').value.trim(),tipo:$('#tr-tipo').value,setor:$('#tr-setor').value,responsavel:$('#tr-resp').value.trim(),resumo:$('#tr-resumo').value.trim(),versao:$('#tr-versao').value.trim(),validadeMeses:Number($('#tr-validade').value),exigeAceite:$('#tr-aceite').checked,materiais,
      blocos:(!novo && textoAtual===textoOriginal)?t.blocos:textoParaBlocos(textoAtual)};
    const problema=window.POPS_TREINAMENTOS.validar(novo?null:t,salvo);
    if(problema){erro(problema);return;}
    // Autoria provisória local; o servidor confirma estes carimbos no envio.
    salvo.revisadoEm=new Date().toISOString();salvo.revisadoPor=SESSAO.nome;
    if(novo){salvo.criadoEm=salvo.revisadoEm;salvo.criadoPor=SESSAO.nome;}
    if(!salvarLocal('treinamentos',salvo)){erro('Não foi possível guardar. Seu formulário continua aqui para tentar novamente.');return;}
    toast(mensagemSalvo());location.hash='#/treinamento/'+encodeURIComponent(salvo.id);
  };
  if($('#tr-arquivar'))$('#tr-arquivar').onclick=()=>{
    if(!confirm('Arquivar “'+t.titulo+'”? Ele sairá do catálogo. O conteúdo e os registros de leitura serão preservados; você poderá restaurá-lo em Minha conta.'))return;
    if(!arquivarLocal('treinamentos',t.id))return;
    toast('Arquivamento salvo neste aparelho · aguardando sincronização');location.hash='#/conhecimento';
  };
  pintarMateriais();ligarTopo();
}

function renderEditorPop(app) {
  const novo = ROTA.arg === 'novo';
  const p = novo
    ? { id: uuid(), titulo: '', codigo: '', setor: meusSetores()[0] || setores()[0], objetivo: '', epis: [], blocos: [], versao: '1.0' }
    : STORE.um('pops', ROTA.arg);
  if (!p || !possoEditar(p)) { location.hash = '#/pops'; return; }
  const meusS = meusSetores();
  const candidatos=window.POPS_ORGANIZACAO.catalogo(catalogoLocal()).filter(x=>!(x.tipo==='pop' && x.id===p.id));
  app.innerHTML = htmlTopo('pops') +
    '<div class="miolo">' +
    '<div class="card"><div class="sub">' + (novo ? 'Novo POP' : 'Editar POP') + '</div>' +
    '<div class="campo"><label>Título</label><input type="text" id="e-titulo" value="' + esc(p.titulo) + '" placeholder="Ex: Instalação de letra caixa cega"></div>' +
    '<div class="campo"><label>Código</label><input type="text" id="e-codigo" value="' + esc(p.codigo) + '" placeholder="Ex: POP-MONT-03"></div>' +
    '<div class="campo"><label>Setor</label><select id="e-setor">' +
    meusS.map(s => '<option' + (norm(s) === norm(p.setor) ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select></div>' +
    '<div class="campo"><label>Objetivo (uma frase: o que este procedimento garante)</label><input type="text" id="e-objetivo" value="' + esc(p.objetivo) + '"></div>' +
    '<div class="campo"><label>Quem executa</label><input type="text" id="e-resp" value="' + esc(p.responsavel || '') + '" placeholder="Ex: Líder de Instalações"></div>' +
    '<div class="campo"><label>EPIs (separados por vírgula)</label><input type="text" id="e-epis" value="' + esc((p.epis || []).join(', ')) + '" placeholder="Luva, Óculos de proteção"></div>' +
    '<div class="campo"><label>Versão</label><input type="text" id="e-versao" value="' + esc(p.versao || '1.0') + '"><div class="dica">Suba a versão quando o conteúdo mudar de verdade: quem já leu verá "mudou: releia".</div></div>' +
    '<div class="campo"><label>Conteúdo</label><textarea id="e-conteudo">' + esc(blocosParaTexto(p.blocos)) + '</textarea>' +
    '<div class="dica">## Subtítulo &nbsp;·&nbsp; 1. passo numerado &nbsp;·&nbsp; - item de lista &nbsp;·&nbsp; ! destaque &nbsp;·&nbsp; !! alerta &nbsp;·&nbsp; [ ] item de checklist &nbsp;·&nbsp; linha solta = parágrafo</div></div>' +
    '<div class="campo"><label for="e-fontes">Fontes e documentos usados (um por linha)</label><textarea id="e-fontes" style="min-height:90px">'+esc((p.fontes || []).join('\n'))+'</textarea></div>'+
    '<details class="card"><summary>Vincular procedimentos, jornadas e treinamentos</summary>'+candidatos.map(c=>'<label class="linha-lote"><input type="checkbox" data-vinculo="'+esc(c.tipo+'|'+c.id)+'"'+((p.relacionados || []).some(r=>r.tipo===c.tipo && r.refId===c.id)?' checked':'')+'><span>'+esc((c.codigo || TIPOS_CONTEUDO[c.tipo].rot)+' · '+c.titulo)+'</span></label>').join('')+'</details>'+
    '<label class="linha-lote"><input type="checkbox" id="e-validar"><span>Conferi as instruções e quero validar esta revisão como responsável.</span></label><p class="dica">Sem esta confirmação, mudanças nas instruções ficam marcadas para revisão. A validação registra responsável e data no servidor.</p>'+
    '<div class="acoes">' +
    '<button class="botao largo" id="e-salvar">💾 Salvar POP</button>' +
    (!novo && souAdmin() ? '<button class="botao fantasma" id="e-apagar">🗃 Arquivar</button>' : '') +
    '</div></div></div>';
  ligarTopo();
  $('#e-salvar').onclick = () => {
    const titulo = $('#e-titulo').value.trim();
    if (!titulo) { toast('Dê um título ao POP.', 'erro'); return; }
    const salvo = Object.assign({}, p, {
      titulo,
      codigo: $('#e-codigo').value.trim(),
      setor: $('#e-setor').value,
      objetivo: $('#e-objetivo').value.trim(),
      responsavel: $('#e-resp').value.trim(),
      epis: $('#e-epis').value.split(',').map(s => s.trim()).filter(Boolean),
      versao: $('#e-versao').value.trim() || '1.0',
      blocos: textoParaBlocos($('#e-conteudo').value),
      revisadoEm: new Date().toISOString(),
      revisadoPor: SESSAO.nome,
      fontes:$('#e-fontes').value.split('\n').map(x=>x.trim()).filter(Boolean),
      relacionados:$$('[data-vinculo]:checked').map(x=>{const [tipo,refId]=x.dataset.vinculo.split('|');return {tipo,refId};}),
    });
    const problema=window.POPS_ORGANIZACAO.validarEdicao(novo?null:p,salvo);
    if(problema){toast(problema,'erro');return;}
    if(novo || window.POPS_ORGANIZACAO.mudouInstrucao(p,salvo)) salvo.revisao={status:'revisar'};
    const confirmarRevisao=$('#e-validar').checked;
    if(confirmarRevisao) salvo.revisao={status:'validado'};
    if (!STORE.salvar('pops', salvo, {confirmarRevisao})) { toast('Não consegui salvar (memória cheia?)', 'erro'); return; }
    toast(mensagemSalvo());
    location.hash = '#/pop/' + salvo.id;
  };
  const ap = $('#e-apagar');
  if (ap) ap.onclick = () => {
    if (!confirm('Arquivar este POP? O conteúdo será preservado. Quem já registrou leitura mantém o registro.')) return;
    if (!arquivarLocal('pops', p.id)) return;
    toast('POP apagado');
    location.hash = '#/pops';
  };
}

function renderEditorJornada(app) {
  if (!souAdmin()) { location.hash = '#/fab'; return; }
  const novo = ROTA.arg === 'novo';
  const j = novo ? { id: uuid(), titulo: '', descricao: '', nivel: 'Técnico', versao: '1.0', etapas: [] } : STORE.um('jornadas', ROTA.arg);
  if (!j) { location.hash = '#/fab'; return; }
  // Cada cartão conserva o identificador ao renomear/reordenar a etapa.
  let etapas = (j.etapas || []).map(e => ({ ...e, texto: blocosParaTexto(e.blocos) }));
  app.innerHTML = htmlTopo('fab') + '<div class="miolo"><div class="card"><h1>' + (novo ? 'Nova jornada' : 'Editar jornada') + '</h1>' +
    '<div class="campo"><label>Título</label><input type="text" id="e-titulo" value="' + esc(j.titulo) + '"></div>' +
    '<div class="campo"><label>Descrição</label><input type="text" id="e-desc" value="' + esc(j.descricao) + '"></div>' +
    '<div class="campo"><label>Nível</label><select id="e-nivel">' + ['Introdutório','Técnico','Avançado'].map(n => '<option' + (j.nivel === n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
    '<div class="campo"><label>Versão</label><input type="text" id="e-versao" value="' + esc(j.versao || '1.0') + '"></div></div>' +
    '<div id="editor-etapas"></div><button class="botao suave" id="e-nova-etapa">➕ Adicionar etapa</button>' +
    '<div class="acoes"><button class="botao" id="e-salvar">💾 Salvar jornada</button>' + (!novo && souAdmin() ? '<button class="botao fantasma" id="e-apagar">🗃 Arquivar</button>' : '') + '</div></div>';
  function lerEtapas() { $$('[data-etapa-editor]').forEach((el,i) => { etapas[i].titulo = $('input',el).value.trim(); etapas[i].texto = $('textarea',el).value; }); }
  function pintarEtapas() {
    $('#editor-etapas').innerHTML = etapas.map((e,i) => '<details class="card editor-etapa" data-etapa-editor="' + esc(e.id) + '" open><summary>Etapa ' + (i+1) + ' · ' + esc(e.titulo || 'Sem título') + '</summary>' +
      '<div class="campo"><label>Título da etapa</label><input type="text" value="' + esc(e.titulo) + '"></div>' +
      '<div class="campo"><label>Instruções</label><textarea>' + esc(e.texto) + '</textarea><p class="dica">## título · 1. passo · - item · ! destaque · !! alerta · [ ] checklist</p></div>' +
      '<div class="acoes"><button class="botao mini fantasma" data-mover="-1"' + (!i ? ' disabled' : '') + '>↑ Subir</button><button class="botao mini fantasma" data-mover="1"' + (i === etapas.length-1 ? ' disabled' : '') + '>↓ Descer</button><button class="botao mini fantasma" data-remover>Remover etapa</button></div></details>').join('');
    associarRotulos($('#editor-etapas'));
    $$('[data-etapa-editor]').forEach((el,i) => {
      $$('[data-mover]',el).forEach(bt => bt.onclick = () => { lerEtapas(); const para=i+Number(bt.dataset.mover); [etapas[i],etapas[para]]=[etapas[para],etapas[i]]; pintarEtapas(); });
      $('[data-remover]',el).onclick = () => { if (!confirm('Remover esta etapa da jornada? Ela deixará de contar no progresso.')) return; lerEtapas(); etapas.splice(i,1); pintarEtapas(); };
    });
  }
  $('#e-nova-etapa').onclick = () => { lerEtapas(); etapas.push({ id:uuid(),titulo:'',texto:'' }); pintarEtapas(); $$('[data-etapa-editor] input').at(-1).focus(); };
  $('#e-salvar').onclick = () => {
    lerEtapas(); const titulo=$('#e-titulo').value.trim();
    if (!titulo || !etapas.length || etapas.some(e => !e.titulo)) { toast('Preencha o título da jornada e de cada etapa.', 'erro'); return; }
    const salvo={ ...j,titulo,descricao:$('#e-desc').value.trim(),nivel:$('#e-nivel').value,versao:$('#e-versao').value.trim() || '1.0',
      etapas:etapas.map(({texto,...e}) => ({ ...e,blocos:textoParaBlocos(texto) })),revisadoEm:new Date().toISOString(),revisadoPor:SESSAO.nome };
    if (!salvarLocal('jornadas',salvo)) return;
    toast(mensagemSalvo()); location.hash='#/jornada/'+salvo.id;
  };
  const ap=$('#e-apagar'); if (ap) ap.onclick=() => { if (confirm('Arquivar esta jornada? O conteúdo será preservado.') && arquivarLocal('jornadas',j.id)) location.hash='#/fab'; };
  pintarEtapas(); ligarTopo();
}

/* ══════════ trocar a senha ══════════ */
// Senha criada por outra pessoa (a Central) nasce TEMPORÁRIA: a pessoa é
// obrigada a trocar antes de usar. Assim ninguém trabalha com uma senha que
// um terceiro conhece.
function renderTrocarSenha(app) {
  const obrigado = !!(SESSAO && SESSAO.trocarSenha);
  document.title = 'Trocar a senha';
  app.innerHTML =
    '<div class="tela-login"><div class="cartao-login">' +
    '<img src="./logo-impresilk.png" alt="Impresilk">' +
    '<h1>' + (obrigado ? 'Crie a sua senha' : 'Trocar a senha') + '</h1>' +
    '<div class="sub2">' + (obrigado
      ? 'A senha atual foi criada por outra pessoa. Escolha a sua para continuar.'
      : esc((SESSAO && SESSAO.nome) || '')) + '</div>' +
    (obrigado ? '' : '<div class="campo"><label>Senha atual</label><input id="sn-atual" type="password" autocomplete="current-password"></div>') +
    '<div class="campo"><label>Senha nova (mínimo 6)</label><input id="sn-nova" type="password" autocomplete="new-password"></div>' +
    '<div class="campo"><label>Repita a senha nova</label><input id="sn-rep" type="password" autocomplete="new-password"></div>' +
    '<div id="sn-erro"></div>' +
    '<button class="botao largo" id="sn-salvar">Salvar</button>' +
    (obrigado
      // Sem esta saída, quem cai aqui sem saber a senha fica preso na tela.
      ? '<button class="botao fantasma largo" id="sn-outro" style="margin-top:10px">Entrar com outro usuário</button>'
      : '<a href="#/menu" class="botao fantasma largo" style="margin-top:10px">← voltar</a>') +
    '</div></div>';
  associarRotulos(app);
  const outro = $('#sn-outro');
  if (outro) outro.onclick = () => {
    try { if (typeof window !== 'undefined' && window.EntradaGoogle) window.EntradaGoogle.aoSair(); } catch { /* segue a troca de conta */ }
    AUTH.esquecer(); STORE.setUser(null); SESSAO = null; location.hash = '#/'; renderApp();
  };
  const erro = html => { $('#sn-erro').innerHTML = '<div class="aviso vermelho">' + html + '</div>'; };
  $('#sn-salvar').onclick = async () => {
    const atual = obrigado ? '' : ($('#sn-atual').value || '');
    const nova = $('#sn-nova').value || '';
    if (nova.length < 6) { erro('A senha nova precisa de ao menos 6 caracteres.'); return; }
    if (nova !== ($('#sn-rep').value || '')) { erro('As duas senhas novas não são iguais.'); return; }
    const bt = $('#sn-salvar'); bt.disabled = true; bt.textContent = 'Salvando…';
    try {
      await AUTH.trocarMinhaSenha(atual, nova);
    } catch (e) {
      bt.disabled = false; bt.textContent = 'Salvar';
      erro(esc(e.erro || 'Não consegui trocar a senha agora. Tente de novo com internet.'));
      return;
    }
    STORE.setUser(Object.assign({}, SESSAO, { trocarSenha: false }));
    SESSAO = STORE.getUser();
    toast('Senha trocada ✓', 'sucesso');
    location.hash = rotaDepoisDeEntrar();
  };
}

/* ══════════ menu ══════════ */
function baixarRascunhos() {
  const dados = STORE.exportarRecuperacao();
  const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'pops-meus-rascunhos.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function abrirPendencias() {
  const fila = STORE.getFila(), estado=STORE.resumoSync();
  const m = abrirModal('<h3>Conferir gravação e sincronização</h3><p class="dica">Cada envio aguarda a confirmação do servidor.</p>'+ (estado.erro?'<p class="aviso amarelo">'+esc(estado.erro)+'</p>':'')+(estado.naoGravados?'<p class="aviso amarelo">'+estado.naoGravados+' alteração(ões) ainda não gravada(s), disponível(is) somente nesta sessão. Não feche antes de baixar uma cópia ou tentar novamente.</p>':'') +
    (fila.length ? fila.map(it => '<div class="card"><b>' + esc(it.registro?.titulo || it.colecao) + '</b><p>' + esc(it.erro || 'Aguardando envio') + '</p>' +
      (it.bloqueado ? '<button class="botao suave" data-recuperar="' + esc(it.mutationId) + '">Usar versão do servidor</button><p class="dica">Seu rascunho será preservado e poderá ser baixado em Minha conta.</p>' : '') + '</div>').join('') : estado.pendentes?'<p>Há '+estado.pendentes+' envio(s) preservado(s). Atualize seu acesso para conferir os registros autorizados; você também pode baixar uma cópia.</p>':'<p>Nenhum envio pendente.</p>') +
    '<div class="acoes"><button class="botao" id="p-enviar">Tentar sincronizar</button><button class="botao fantasma" id="p-baixar">Baixar cópia</button><button class="botao fantasma" id="p-fechar">Fechar</button></div>');
  $('#p-fechar', m).onclick = () => m.remove(); $('#p-baixar', m).onclick = baixarRascunhos;
  $('#p-enviar', m).onclick = async () => { await STORE.tentarNovamente(); if (m.isConnected) { m.remove(); abrirPendencias(); } };
  $$('[data-recuperar]', m).forEach(bt => bt.onclick = async () => {
    bt.disabled = true;
    try { await STORE.recuperarServidor(bt.dataset.recuperar); m.remove(); renderApp(); abrirPendencias(); }
    catch (e) { toast(e.message, 'erro'); bt.disabled = false; }
  });
}
function abrirArquivados() {
  if (!souAdmin()) return;
  const m = abrirModal('<h3>Itens arquivados</h3><div class="campo"><label>Tipo de item</label><select id="arq-col"><option value="pops">POPs</option><option value="jornadas">Jornadas</option><option value="atribuicoes">Atribuições</option><option value="treinamentos">Treinamentos</option></select></div><div id="arq-lista">Carregando…</div><div class="acoes"><button class="botao fantasma" id="arq-fechar">Fechar</button></div>');
  $('#arq-fechar', m).onclick = () => m.remove();
  let carga = 0;
  async function carregar() {
    const ordem = ++carga, colecao = $('#arq-col', m).value; $('#arq-lista', m).textContent = 'Carregando…';
    try {
      let desde = null, itens = [], vistos = new Set();
      do {
        const r = await STORE.api('list', { colecao, protocolo: 2, limite: 500, desde: desde || undefined });
        if (!m.isConnected || ordem !== carga) return;
        itens = itens.concat((r.itens || []).filter(x => x.apagado)); desde = r.proximo;
        if (desde) { const k = JSON.stringify(desde); if (vistos.has(k)) throw new Error('Lista incompleta. Tente novamente.'); vistos.add(k); }
      } while (desde);
      $('#arq-lista', m).innerHTML = itens.length ? itens.map((it, i) => '<div class="card"><b>' + esc(it.registro?.titulo || it.registro?.nome || 'Item arquivado') + '</b><div class="acoes"><button class="botao suave" data-restaurar="' + i + '">Restaurar</button></div></div>').join('') : '<p>Nenhum item arquivado deste tipo.</p>';
      $$('[data-restaurar]', m).forEach(bt => bt.onclick = async () => {
        bt.disabled = true; const it = itens[Number(bt.dataset.restaurar)];
        try { await STORE.api('restore', { colecao, id: it.id, expectedRevision: it.revision, mutationId: uuid() }); await STORE.pull(); toast('Item restaurado.', 'sucesso'); if (m.isConnected) await carregar(); }
        catch (e) { toast(e.message, 'erro'); bt.disabled = false; }
      });
    } catch (e) { if (m.isConnected && ordem === carga) $('#arq-lista', m).textContent = e.message; }
  }
  $('#arq-col', m).onchange = carregar; carregar();
}

function renderMenuAluno(app) {
  const ate = SESSAO.validoAte ? fmtDataHora(SESSAO.validoAte) : '';
  app.innerHTML = htmlTopo('menu') + '<div class="miolo">' +
    '<div class="card"><div class="sub">Sua conta</div><p class="bloco-par"><b>' + esc(SESSAO.pessoaRH?.nome || SESSAO.nome) + '</b> · aluno</p>' +
    '<p class="dica">Você entrou com o ID do RH e o primeiro nome.' + (ate ? ' Esta entrada vale até ' + esc(ate) + '; depois é só entrar de novo.' : '') + '</p>' +
    '<p class="dica">Última sincronização: ' + (STORE.lastSync() ? fmtDataHora(STORE.lastSync()) : 'ainda não sincronizou') + '</p>' +
    '<p class="dica">Versão da tela: ' + esc(window.ESCOLA_TELA_VERSAO || 'não informada') + '</p>' +
    '<div class="acoes"><button class="botao fantasma" id="bt-sair">Sair</button></div>' +
    '<p class="dica">Aparelho dividido? Saia ao terminar: seus cursos e registros saem deste aparelho junto.</p></div>' +
    '<div class="card"><h2>Sincronização</h2><p class="dica">Confira se seus registros chegaram ao servidor.</p><div class="acoes"><button class="botao suave" id="bt-pendencias">Ver pendências</button></div></div>' +
    '</div>';
  ligarTopo();
  $('#bt-pendencias').onclick = abrirPendencias;
  $('#bt-sair').onclick = sairDaConta;
}
function renderMenu(app) {
  if (souAluno()) { renderMenuAluno(app); return; }
  const cfgInicial = STORE.getCFG();
  app.innerHTML = htmlTopo('menu') +
    '<div class="miolo">' +
    '<div class="card"><div class="sub">Sua conta</div>' +
    '<p class="bloco-par"><b>' + esc(SESSAO.nome) + '</b> · ' + esc(SESSAO.papel) + '</p>' +
    '<p class="dica">Última sincronização: ' + (STORE.lastSync() ? fmtDataHora(STORE.lastSync()) : 'ainda não sincronizou') + '</p>' +
    '<p class="dica">Versão da tela: ' + esc(window.ESCOLA_TELA_VERSAO || 'não informada') + '</p>' +
    '<div class="acoes">'+(SESSAO.origemLogin==='rh'||SESSAO.origemLogin==='google'?'<a class="botao suave" href="https://leogpereira-afk.github.io/painel-impresilk/">Gerenciar minha conta na Entrada Única</a>':'<a class="botao suave" href="#/senha">Trocar a minha senha dos POPs</a>') +
    '<button class="botao fantasma" id="bt-sair">Sair</button></div></div>' +
    '<div class="card"><h2>Sincronização e recuperação</h2><p class="dica">Revise envios pendentes e recupere rascunhos deste aparelho.</p><div class="acoes"><button class="botao suave" id="bt-pendencias">Ver pendências</button><button class="botao fantasma" id="bt-rascunhos">Baixar rascunhos</button>' + (souAdmin() ? '<button class="botao fantasma" id="bt-arquivados">Itens arquivados</button>' : '') + '</div></div>' +
    (souAdmin() ? '<div class="card"><div class="sub">Gestores por setor</div>' +
      '<p class="dica">Formato: um por linha, <b>usuario: Setor A, Setor B</b>. Gestor edita os POPs dos setores dele.</p>' +
      '<div class="campo"><textarea id="cfg-gestores" style="min-height:120px">' +
      esc(Object.entries(STORE.getCFG().gestores || {}).map(([u, ss]) => u + ': ' + ss.join(', ')).join('\n')) +
      '</textarea></div>' +
      '<div class="campo"><label>Setores (um por linha)</label><textarea id="cfg-setores" style="min-height:120px">' +
      esc(setores().join('\n')) + '</textarea></div>' +
      '<button class="botao" id="bt-salvar-cfg">💾 Salvar configuração</button></div>' : '') +
    '</div>';
  ligarTopo();
  $('#bt-pendencias').onclick = abrirPendencias;
  $('#bt-rascunhos').onclick = baixarRascunhos;
  if ($('#bt-arquivados')) $('#bt-arquivados').onclick = abrirArquivados;
  $('#bt-sair').onclick = sairDaConta;
  const sc = $('#bt-salvar-cfg');
  if (sc) sc.onclick = async () => {
    const gestores = {};
    $('#cfg-gestores').value.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => {
      const [u, ss] = l.split(':');
      if (u && ss) gestores[norm(u)] = ss.split(',').map(s => s.trim()).filter(Boolean);
    });
    const lista = $('#cfg-setores').value.split('\n').map(s => s.trim()).filter(Boolean);
    try {
      await STORE.salvarCFG({ gestores, setores: lista }, cfgInicial);
      toast('Configuração salva ✓', 'sucesso');
    } catch (e) { toast(e.message || 'Não consegui salvar a configuração.', 'erro'); }
  };
}

/* ══════════ rotas ══════════ */
let ROTA = { nome: 'inicio', arg: '' };
const ROTAS_ALUNO = ['inicio','','formacao','conquistas','avaliacoes','perfil','perfil-teste','meus','catalogo','pops','pop','letras-caixa','fichas','fab','jornada','etapa','conhecimento','treinamento','biblioteca','videos','material','nrs','menu'];
function lerRota() {
  const h = location.hash.replace(/^#\/?/, '');
  const [nome, ...resto] = h.split('/');
  try { ROTA = { nome: nome || 'inicio', arg: decodeURIComponent(resto.join('~') || '') }; }
  catch { ROTA = { nome: 'inicio', arg: '' }; }
}
function renderApp() {
  const app = $('#app');
  const estavaNasFichas = ROTA.nome === 'fichas';
  if (!SESSAO) {
    if (estavaNasFichas) {
      window.FICHAS?.fechar();
      ROTA = { nome:'inicio', arg:'' };
    }
    renderLogin(app);
    return;
  }
  _houveSessao = true;
  lerRota();
  if (estavaNasFichas && ROTA.nome !== 'fichas') window.FICHAS?.fechar();
  document.title = 'Escola Impresilk · ' + (({fichas:'Fichas visuais','letras-caixa':'Fabricação de letras-caixa',biblioteca:'Biblioteca',videos:'Vídeos',material:'Material de estudo','material-editor':'Preparar material',nrs:'Normas Regulamentadoras',perfil:'Perfil e Desenvolvimento','perfil-editor':'Preparar instrumento','perfil-teste':'Autoconhecimento',alunos:'Acompanhamento',aluno:'Cursos do aluno','jornada-editor':'Jornada pessoal','maquinas-escola':'Treinamentos por máquina',avaliacoes:'Avaliações',escola:'Gestão de cursos',formacao:'Curso','formacao-editor':'Preparar curso',conquistas:'Meu histórico',conhecimento:'Conhecimento',catalogo:'Catálogo',matriz:'Matriz de cargos',importar:'Importar pacote',inicio:'Início',pops:'POPs',pop:'POP',fab:'Fabricação',jornada:'Jornada de fabricação',etapa:'Etapa de fabricação',treinamento:'Treinamento',editor:'Editor',senha:'Trocar senha',pessoas:'Equipe',mapa:'Histórico anterior',meus:'Atribuições anteriores',menu:'Minha conta'})[ROTA.nome] || 'Início');
  // Enquanto a senha for a temporária, o app inteiro fica atrás desta tela.
  if (SESSAO.trocarSenha && ROTA.nome !== 'senha') { location.hash = '#/senha'; return; }
  // Aluno: Início, Catálogo, POPs e Fabricação e Conhecimento (e o que mora neles).
  // Telas de gestão nem desenham; o servidor recusa as operações de qualquer jeito.
  if (souAluno() && (!ROTAS_ALUNO.includes(ROTA.nome) || (ROTA.nome === 'avaliacoes' && ROTA.arg === 'equipe'))) { location.hash = '#/'; return; }
  const R = {
    'inicio': renderInicio, '': renderInicio,
    'formacao': a => window.EDUCACAO.render(a),
    'formacao-editor': a => window.EDUCACAO.render(a),
    'escola': a => window.EDUCACAO.render(a),
    'conquistas': a => window.EDUCACAO.render(a),
    'conhecimento': renderConhecimento,
    ...Object.fromEntries(['catalogo','matriz','importar'].map(r=>[r,a=>ESCOLA_CATALOGO.render(a)])),
    'biblioteca': a => ACADEMIA.render(a),
    ...Object.fromEntries(['nrs','perfil','perfil-editor','perfil-teste','alunos','aluno','avaliacoes'].map(r=>[r,a=>ESCOLA_GESTAO.render(a)])),
    'videos': a => ACADEMIA.render(a),
    'material': a => ACADEMIA.render(a),
    'material-editor': a => ACADEMIA.render(a),
    'jornada-editor': a => ESCOLA_JORNADAS.render(a),
    'maquinas-escola': a => ESCOLA_MAQUINAS.render(a),
    'pops': (a) => renderPops(a),
    'letras-caixa': a => window.ESCOLA_LETRAS.render(a),
    fichas: a => {
      if (ROTA.arg && !numeroDeFicha(ROTA.arg)) { location.hash = '#/fichas'; return; }
      window.FICHAS.abrir(a, ROTA.arg);
    },
    'pop': renderPop,
    'fab': renderFab,
    'jornada': renderJornada,
    'etapa': renderEtapa,
    'mapa': renderMapa,
    'meus': renderMeus,
    'treinamento': renderTreinamento,
    'pessoas': renderPessoas,
    'menu': renderMenu,
    'senha': renderTrocarSenha,
    'editor': (a) => {
      const [tipo] = (ROTA.arg || '').split('~');
      ROTA.tipoEditor = tipo;
      ROTA.arg = (ROTA.arg || '').split('~').slice(1).join('~');
      if (tipo === 'pop') renderEditorPop(a); else if (tipo === 'treinamento') renderEditorTreinamento(a); else if (tipo === 'jornada') renderEditorJornada(a); else location.hash='#/conhecimento';
    },
  };
  (R[ROTA.nome] || renderInicio)(app);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', renderApp);

(function boot() {
  if ('serviceWorker' in navigator) { try { navigator.serviceWorker.register('./sw.js'); } catch {} }
  // Confira a sessão antiga antes de iniciar qualquer consulta privada.
  // Se o crachá venceu no aparelho, o login conserva o link recém-aberto.
  const alunoInicial = SESSAO?.papel === 'aluno';
  const alunoVencido = alunoInicial && (!AUTH.crachaDe(SESSAO) ||
    (SESSAO.validoAte && Date.parse(SESSAO.validoAte) <= Date.now()));
  if (!alunoVencido) renderApp();
  // O Painel guarda o crachá, mas não cria pops_user neste aparelho.
  // Só o servidor pode transformar esse crachá em uma sessão dos POPs.
  // O Google não entra sozinho aqui: aluno e equipe dividem o navegador na fábrica.
  // A equipe usa o botão em Administração. Quem já tem crachá plantado segue como antes.
  if (alunoInicial) {
    // Sessão de aluno só segue com o crachá DELE ('pops_cracha_aluno', com sis,
    // sub e ficha da sessão), nunca com o da Central que a Entrada Única do Painel
    // guarda em 'pops_cracha'. Sem o dele, ou vencida no relógio deste aparelho:
    // termina sem abrir dados, levando o cache do aluno.
    if (alunoVencido) {
      encerrarSessaoAluno(FIM_ALUNO);
    } else {
      // identidadeRH com o crachá do aluno: 401 encerra a sessão pelo aviso do STORE.
      const usuario = SESSAO.usuario;
      atualizarIdentidadeRH().then(() => { if (SESSAO?.usuario !== usuario) return; STORE.trySync(); STORE.pull().then(() => { if (!ROTAS_DE_EDICAO.includes(ROTA.nome)) renderApp(); }); });
    }
  } else if (SESSAO || AUTH.temCracha()) {
    // Crachá de aluno sem sessão de aluno não serve a ninguém.
    AUTH.esquecerAluno?.();
    const usuario = SESSAO?.usuario, cracha = AUTH.cracha();
    AUTH.eu().then(async r => {
      if (AUTH.cracha() !== cracha || SESSAO?.usuario !== usuario) return;
      if (r === false) { try { if (typeof window !== 'undefined') window.EDUCACAO?.limparCacheAparelho?.(); } catch { /* sem cache */ } AUTH.esquecer(); STORE.setUser(null); SESSAO = null; renderApp(); return; }
      if (r && r.usuario && r.papel) {
        const trocarSenha = r.trocarSenha === undefined
          ? (SESSAO?.usuario === r.usuario && !!SESSAO.trocarSenha) : !!r.trocarSenha;
        // Troca de conta ou de papel exige um novo vínculo. Enquanto o RH
        // responde, a tela não pode assumir a ficha do acesso anterior.
        const mesmoPerfil = SESSAO?.usuario === r.usuario && SESSAO?.papel === r.papel;
        const mudouAcesso = !mesmoPerfil || !!SESSAO?.trocarSenha !== trocarSenha;
        const base = mesmoPerfil ? SESSAO : {};
        if (!STORE.setUser({ ...base, usuario: r.usuario, nome: r.nome, papel: r.papel, trocarSenha })) return;
        SESSAO = STORE.getUser();
        if (mudouAcesso || !ROTAS_DE_EDICAO.includes(ROTA.nome)) renderApp();
      }
      if (!SESSAO) return;
      await atualizarIdentidadeRH();
      STORE.trySync(); STORE.pull().then(() => { if (!ROTAS_DE_EDICAO.includes(ROTA.nome)) renderApp(); });
    });
  }
  setInterval(() => { if (SESSAO && document.visibilityState === 'visible') { sincronizarAgora(); } }, 90000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && SESSAO) { sincronizarAgora(); }
  });
})();
