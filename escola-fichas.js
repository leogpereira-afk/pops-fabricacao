// Apenas o índice da conta atual fica em memória ao alternar entre as fichas.
// Os quatro quadros vêm juntos. O navegador só solicita o MP4 ao abrir o vídeo.
window.FICHAS = (() => {
  const rota = id => '#/fichas' + (id ? '/' + id : '');
  const codigo = id => typeof id === 'string' && /^\d{3}$/.test(id) && +id >= 1 && +id <= 240;
  const num = n => String(n).padStart(2, '0');
  const normalizar = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const conta = u => u && JSON.stringify([u.papel, u.usuario, u.colaboradorId, u.pessoaRH?.colaboradorId]);
  const mesmaConta = chave => chave && chave === conta(SESSAO) && (!STORE.getUser || chave === conta(STORE.getUser()));
  const atual = p => p === pagina && p.raiz.isConnected && p.hash === location.hash && mesmaConta(p.conta);
  // As URLs valem uma hora. Renove durante os dez minutos finais.
  const expirando = links => Date.now() - links.quando >= 50 * 60 * 1000;
  let pagina, indice;

  function parar(dialogo) {
    const video = dialogo?.querySelector('video');
    if (video) {
      video.onerror = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    if (dialogo) dialogo.innerHTML = '';
  }

  function sairDaPagina() {
    if (!pagina) return;
    const p = pagina;
    pagina = null;
    p.cancelar.abort();
    parar(p.dialogo);
    if (p.dialogo?.open) p.dialogo.close();
    p.raiz.innerHTML = '';
  }

  function fechar() {
    sairDaPagina();
    indice = null;
  }

  function linkSeguro(valor) {
    if (typeof valor !== 'string') throw Error();
    const url = new URL(valor);
    if (url.protocol !== 'https:' || url.username || url.password) throw Error();
    return url.href;
  }

  async function assinar(p, id) {
    if (!atual(p)) throw Error();
    const dados = await STORE.api('escola', id ? {operacao:'fichas.abrir', id} : {operacao:'fichas.catalogo'});
    if (!atual(p) || !dados?.ok) throw Error();
    const nomes = id ? ['ficha','video','pdf','modulo'] : ['catalogo','manual'];
    const links = {quando:Date.now()};
    for (const nome of nomes) links[nome] = linkSeguro(dados[nome]);
    return links;
  }

  async function ler(p, id) {
    // Uma assinatura pode vencer com a aba suspensa entre a chamada e a leitura.
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const links = await assinar(p, id);
      const abortar = new AbortController();
      const cancelar = () => abortar.abort();
      const prazo = setTimeout(cancelar, 20000);
      p.cancelar.signal.addEventListener('abort', cancelar, {once:true});
      try {
        const r = await fetch(links.ficha || links.catalogo, {
          cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', signal:abortar.signal
        });
        if ([400,401,403,410].includes(r.status) && !tentativa) continue;
        if (!r.ok) throw Error();
        return {links, dados:await r.json()};
      } finally {
        clearTimeout(prazo);
        p.cancelar.signal.removeEventListener('abort', cancelar);
      }
    }
  }

  function validarIndice({modulos,temas}) {
    if (!Array.isArray(modulos) || !modulos.length || !Array.isArray(temas) || !temas.length) throw Error();
    const ids = new Set();
    for (const m of modulos) if (!m || typeof m.name !== 'string' || !m.name.trim()) throw Error();
    return temas.map(t => {
      if (!t || !codigo(t.id) || ids.has(t.id) || !Number.isInteger(t.m) || !modulos[t.m-1] ||
          typeof t.titulo !== 'string' || typeof t.tema !== 'string') throw Error();
      ids.add(t.id);
      return {...t, busca:normalizar([t.id, t.titulo, t.tema, modulos[t.m-1].name].join(' '))};
    });
  }

  function validarFicha(a, item) {
    if (a?.id !== item.id || a.m !== item.m || a.titulo !== item.titulo || !Array.isArray(a.q) || a.q.length !== 4 ||
        typeof a.nota !== 'string' || !a.nota || a.q.some(q => !q || typeof q.h !== 'string' || typeof q.t !== 'string' ||
          typeof q.foto !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/.test(q.foto))) throw Error();
  }

  const doc = (chave, nome) => `<button type="button" class="fichas-bt" data-pdf="${chave}">${nome} <span aria-hidden="true">↗</span></button>`;

  function ligarDocumentos(p) {
    const aviso = p.raiz.querySelector('.fichas-aviso');
    for (const b of p.raiz.querySelectorAll('[data-pdf]')) {
      b.onclick = async () => {
        if (!atual(p) || b.disabled) return;
        const nome = b.dataset.pdf;
        const livro = nome === 'manual';
        let links = livro ? indice.links : p.links;
        let aba;
        aviso.textContent = '';
        b.disabled = true;
        try {
          if (expirando(links)) {
            // Reserve a aba dentro do clique para navegadores que bloqueiam pop-ups.
            aba = window.open('about:blank', '_blank');
            if (aba) aba.opener = null;
            links = await assinar(p, livro ? '' : p.id);
            if (!atual(p)) throw Error();
            if (livro) indice.links = links;
            else p.links = links;
            if (aba && !aba.closed) { aba.location.replace(links[nome]); return; }
          }
          const a = document.createElement('a');
          a.href = links[nome];
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = 'Abrir PDF em outra aba';
          if (aba === null) aviso.append(a);
          else a.click();
        } catch {
          if (aba) aba.close();
          if (atual(p)) aviso.textContent = 'Não foi possível abrir o PDF. Verifique sua conexão e tente novamente.';
        } finally { b.disabled = false; }
      };
    }
  }

  function catalogo(p) {
    const {temas, modulos} = indice;
    p.raiz.innerHTML = `<div class="fichas-volta"><a href="#/pops">← POPs e Fabricação</a>${doc('manual','Livro em PDF')}</div>
      <section class="fichas-capa"><img src="./silk/silk-apontando-p.webp" alt="">
        <div><h1>Fichas visuais</h1><p>${temas.length} temas em ${modulos.length} módulos · Quatro quadrinhos por ficha</p></div>
        <a class="fichas-bt" href="${rota(temas[0].id)}">Começar pela ${temas[0].id} →</a>
      </section><div class="fichas-aviso" role="status"></div>
      <div class="fichas-filtros">
        <label>Buscar ficha<input type="search" autocomplete="off" placeholder="Número, produto ou assunto"></label>
        <label>Módulo<select><option value="">Todos os módulos</option>${modulos.map((m,i)=>
          `<option value="${i+1}">${num(i+1)} · ${esc(m.name)}</option>`).join('')}</select></label>
        <button type="button" class="fichas-bt">Limpar</button>
      </div><p class="fichas-total" role="status"></p><div class="fichas-lista"></div>`;
    const busca = p.raiz.querySelector('input'), modulo = p.raiz.querySelector('select');
    const lista = p.raiz.querySelector('.fichas-lista');
    busca.value = indice.busca;
    modulo.value = indice.modulo;
    function preencher() {
      if (!atual(p)) return;
      indice.busca = busca.value;
      indice.modulo = modulo.value;
      const s = normalizar(busca.value);
      const termos = s.split(' ');
      const filtrados = temas.filter(t => (!modulo.value || t.m === +modulo.value) &&
        (/^\d{1,3}$/.test(s) ? +s === +t.id : termos.every(w => t.busca.includes(w))));
      p.raiz.querySelector('.fichas-total').textContent = filtrados.length + (filtrados.length === 1 ? ' ficha' : ' fichas');
      lista.innerHTML = modulos.map((m,i) => {
        const grupo = filtrados.filter(t=>t.m===i+1);
        if (!grupo.length) return '';
        const aberto = s || modulo.value || indice.aberto === i+1;
        return `<details ${aberto?'open':''} data-grupo="${i+1}">
          <summary><span>${num(i+1)}</span><strong>${esc(m.name)}</strong><small>${grupo.length}</small></summary>
          <div>${grupo.map(t=>`<a href="${rota(t.id)}" data-escolha="${t.m}"><b>${t.id}</b><span>${esc(t.tema)}</span><span aria-hidden="true">→</span></a>`).join('')}</div>
        </details>`;
      }).join('') || '<p>Nenhuma ficha encontrada. Tente outro termo ou limpe os filtros.</p>';
    }
    lista.onclick = ev => {
      const link = ev.target.closest('[data-escolha]');
      if (link && atual(p)) indice.aberto = +link.dataset.escolha;
    };
    busca.oninput = preencher;
    modulo.onchange = preencher;
    p.raiz.querySelector('.fichas-filtros button').onclick = () => {
      busca.value = modulo.value = '';
      indice.aberto = 0;
      preencher();
      busca.focus();
    };
    preencher();
    ligarDocumentos(p);
  }


  function quadro(a, i) {
    const q = a.q[i];
    const eixo = a.id === '021' && (i === 1 || i === 2);
    return `<span class="fichas-foto${a.id === '021' ? ' fichas-projeto' : ''}">
        <img src="${q.foto}" alt="">
        ${eixo ? '<span class="fichas-eixo"></span>' + (i === 2 ? '<span class="fichas-eixo desvio"></span>' : '') : ''}
        ${q.marca ? `<em>${esc(q.marca)}</em>` : ''}
      </span>
      <span class="fichas-legenda"><strong><b>${i+1}</b> ${esc(q.h)}</strong>${esc(q.t)}</span>`;
  }

  function leitor(p, a, pos) {
    const anterior = indice.temas[pos-1], seguinte = indice.temas[pos+1];
    const modulo = indice.modulos[a.m-1];
    const seta = (t, volta) => t ? `<a class="fichas-bt" href="${rota(t.id)}" aria-label="Ficha ${volta?'anterior':'seguinte'} · ${t.id} · ${esc(t.titulo)}">
      ${volta?'← ':''}${t.id}${volta?'':' →'}</a>` : '';
    p.raiz.classList.add('fichas-leitor');
    p.raiz.innerHTML = `<nav class="fichas-volta" aria-label="Navegar nas fichas">
        <a href="${rota()}">← Todas as fichas</a><div>${seta(anterior,true)}${seta(seguinte,false)}</div>
      </nav>
      <article>
        <div class="fichas-titulo">
          <div><a href="${rota()}">Módulo ${num(a.m)} · ${esc(modulo.name)}</a><h1>${esc(a.titulo)}</h1></div>
          <span>Ficha<b>${a.id}</b></span>
        </div>
        <div class="fichas-acoes">
          <button type="button" class="fichas-bt fichas-play"><span aria-hidden="true">▶</span> Ver vídeo</button>
          ${doc('pdf','PDF da ficha')}${doc('modulo','PDF do módulo')}${doc('manual','Livro em PDF')}
        </div>
        <div class="fichas-aviso" role="status"></div>
        <div class="fichas-quadros">${a.q.map((q,i)=>`<button class="fichas-quadro" type="button" aria-haspopup="dialog" title="Ampliar quadro ${i+1}">${quadro(a,i)}</button>`).join('')}</div>
        <div class="fichas-dica"><img src="./silk/silk-apontando-p.webp" alt=""><strong>${esc(a.nota)}</strong></div>
        <p class="fichas-rodape">Toque em um quadro para ampliar. Imagens ilustrativas geradas por IA. Confira o procedimento vigente com a equipe responsável.</p>
      </article>
      <div class="fichas-volta">${anterior ? `<a href="${rota(anterior.id)}">← Anterior</a>` : ''}
        ${seguinte ? `<a class="fichas-bt" href="${rota(seguinte.id)}">Próxima ficha →</a>` : `<a class="fichas-bt" href="${rota()}">Voltar ao índice</a>`}
      </div><dialog class="fichas-modal" aria-labelledby="fichas-modal-nome"></dialog>`;
    p.raiz.querySelector('.fichas-titulo a').onclick = () => {
      if (atual(p)) { indice.busca = ''; indice.modulo = String(a.m); }
    };
    ligarDocumentos(p);
    const dialogo = p.dialogo = p.raiz.querySelector('dialog');
    dialogo.onclose = () => { if (!dialogo.open) parar(dialogo); };
    dialogo.onclick = ev => { if (ev.target === dialogo) dialogo.close(); };
    function abrirModal(nome) {
      parar(dialogo);
      dialogo.innerHTML = `<div class="fichas-janela"><div class="fichas-volta">
        <strong id="fichas-modal-nome">${esc(nome)}</strong>
        <button type="button" class="fichas-bt" autofocus>Fechar ×</button>
      </div><div class="fichas-corpo"></div></div>`;
      dialogo.querySelector('button').onclick = () => dialogo.close();
      dialogo.showModal();
      return dialogo.querySelector('.fichas-corpo');
    }

    let ampliado;
    function ampliar(i) {
      if (!atual(p) || !a.q[i]) return;
      if (!dialogo.open) {
        const corpo = abrirModal('Ficha ' + a.id);
        corpo.innerHTML = `<div class="fichas-grande" aria-live="polite"></div>
          <div class="fichas-volta"><button type="button" class="fichas-bt">← Anterior</button>
          <button type="button" class="fichas-bt">Próximo →</button></div>`;
        corpo.querySelector('button:first-child').onclick = () => ampliar(ampliado-1);
        corpo.querySelector('button:last-child').onclick = () => ampliar(ampliado+1);
      }
      ampliado = i;
      dialogo.querySelector('#fichas-modal-nome').textContent = 'Ficha ' + a.id + ' · Quadro ' + (i+1) + '/4';
      dialogo.querySelector('.fichas-grande').innerHTML = quadro(a,i);
      const [antes,depois] = dialogo.querySelectorAll('.fichas-corpo button');
      antes.disabled = i === 0;
      depois.disabled = i === 3;
    }
    p.raiz.querySelectorAll('.fichas-quadro').forEach((b,i)=> { b.onclick = () => ampliar(i); });
    p.raiz.querySelector('.fichas-play').onclick = () => {
      if (!atual(p)) return;
      const corpo = abrirModal('Vídeo ' + a.id + ' · ' + a.titulo);
      const ativo = () => atual(p) && dialogo.open && corpo.isConnected;
      const erro = () => {
        if (!ativo()) return;
        corpo.innerHTML = '<p role="alert">Não foi possível carregar o vídeo.</p><button class="fichas-bt" type="button">Recarregar vídeo</button>';
        corpo.querySelector('button').onclick = () => carregar(true);
      };
      async function carregar(renovar) {
        corpo.innerHTML = '<p role="status">Abrindo vídeo…</p>';
        try {
          if (renovar) {
            const links = await assinar(p,a.id);
            if (!ativo()) return;
            p.links = links;
          }
          if (!ativo()) return;
          corpo.innerHTML = '<video controls playsinline preload="metadata" aria-label="Vídeo da ficha"></video>';
          const video = corpo.querySelector('video');
          video.onerror = erro;
          video.src = p.links.video;
          // Em celulares com reprodução automática bloqueada, ficam os controles.
          video.play().catch(() => {});
        } catch { erro(); }
      }
      carregar(expirando(p.links));
    };
    window.addEventListener('keydown', ev => {
      if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || !atual(p)) return;
      const delta = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0;
      if (!delta || ev.target.closest?.('input,select,textarea,[contenteditable],video')) return;
      if (dialogo.open) {
        if (dialogo.querySelector('.fichas-grande')) { ev.preventDefault(); ampliar(ampliado+delta); }
      } else if (indice.temas[pos+delta]) {
        ev.preventDefault();
        location.hash = rota(indice.temas[pos+delta].id);
      }
    }, {signal:p.cancelar.signal});
  }

  async function abrir(app, id = '') {
    // A entrada pode renderizar a mesma rota antes de o navegador avisar da troca de hash.
    if (pagina && pagina.id === id && atual(pagina)) return;
    const chave = conta(SESSAO);
    if (indice?.conta !== chave) fechar();
    else sairDaPagina();
    if (!mesmaConta(chave)) return;
    app.innerHTML = htmlTopo('pops') + '<div class="miolo fichas-area"><p role="status">Carregando fichas…</p></div>';
    ligarTopo();
    const p = pagina = {raiz:app.querySelector('.fichas-area'), conta:chave, id, hash:location.hash, cancelar:new AbortController()};
    const conferir = () => { if (pagina === p && !mesmaConta(chave)) fechar(); };
    window.addEventListener('storage', conferir, {signal:p.cancelar.signal});
    window.addEventListener('pageshow', conferir, {signal:p.cancelar.signal});
    document.addEventListener('visibilitychange', conferir, {signal:p.cancelar.signal});
    try {
      if (id !== '' && !codigo(id)) throw Error();
      if (!indice) {
        const {dados,links} = await ler(p,'');
        if (!atual(p)) return;
        indice = {conta:chave, temas:validarIndice(dados), modulos:dados.modulos, links, busca:'', modulo:'', aberto:0};
      }
      if (!id) { catalogo(p); return; }
      const pos = indice.temas.findIndex(t => t.id === id);
      if (pos < 0) throw Error();
      const {dados,links} = await ler(p,id);
      if (!atual(p)) return;
      validarFicha(dados,indice.temas[pos]);
      p.links = links;
      leitor(p,dados,pos);
    } catch {
      if (!atual(p)) return;
      p.raiz.innerHTML = `<div class="card"><h1>Não foi possível abrir ${id?'esta ficha':'as fichas'}</h1>
        <p role="alert">Confira sua conexão e tente novamente. Se o problema continuar, verifique seu acesso com a gestão.</p>
        <div class="fichas-volta"><a href="${id?rota():'#/pops'}">← ${id?'Todas as fichas':'POPs e Fabricação'}</a>
        <button type="button" class="fichas-bt">Tentar novamente</button></div></div>`;
      p.raiz.querySelector('button').onclick = () => { if (atual(p)) { fechar(); abrir(app,id); } };
    }
  }
  return {abrir,fechar};
})();
