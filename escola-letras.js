// A oficina consulta apenas URLs temporárias emitidas para a sessão da Escola.
// A lista de aulas, as perguntas e as mídias ficam no pacote privado.
window.ESCOLA_LETRAS = (() => {
  const rota = id => '#/letras-caixa' + (id ? '/' + encodeURIComponent(id) : '');
  const minutos = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const api = (operacao, dados = {}) => STORE.api('escola', {operacao: 'letras.' + operacao, ...dados});
  const respostas = new Map();
  const contaAtual = () => [SESSAO?.papel, SESSAO?.usuario, SESSAO?.colaboradorId].join('|');
  let ultimaConta = '', ultimaEdicao = '', pausasAtivas = true;
  const linkPDF = (url, texto) => '<a class="lc-doc" target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + texto + ' <span aria-hidden="true">↗</span><span class="lc-sr"> (PDF, abre em outra aba)</span></a>';
  const nomeManual = 'Manual-de-Fabricacao-de-Letras-Caixa-Impresilk.pdf';
  let downloadAtual;

  function ligarDownload(alvo, edicaoDaAula) {
    alvo.innerHTML = '<button class="lc-baixar" type="button"><span aria-hidden="true">↓</span> Baixar manual completo (PDF)</button><span class="lc-baixar-status" role="status" aria-live="polite"></span>';
    const botao = alvo.querySelector('button'), aviso = alvo.querySelector('[role="status"]');
    const conta = contaAtual(), hash = location.hash;
    if (downloadAtual?.conta !== conta || downloadAtual.hash !== hash || downloadAtual.edicao !== edicaoDaAula)
      downloadAtual = {conta, hash, edicao:edicaoDaAula, ocupado:false, mensagem:''};
    // A sincronização da biblioteca redesenha a mesma rota durante a transferência.
    const estado = downloadAtual;
    estado.pintar = () => {
      if (estado.ocupado) botao.setAttribute('aria-busy', 'true');
      else botao.removeAttribute('aria-busy');
      aviso.textContent = estado.mensagem;
    };
    estado.pintar();
    botao.onclick = async () => {
      if (estado.ocupado) return;
      const vigente = () => downloadAtual === estado && conta === contaAtual() && hash === location.hash;
      estado.ocupado = true;
      estado.mensagem = 'Preparando o PDF…';
      estado.pintar();
      try {
        const docs = await api('catalogo', {protocolo:2});
        if (!vigente()) return;
        if (edicaoDaAula && (docs.edicao || 'original') !== edicaoDaAula) throw Error('A edição mudou. Reabra a oficina para baixar o manual atualizado.');
        const url = new URL(docs.manual);
        url.searchParams.set('download', nomeManual);
        const resposta = await fetch(url, {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer'});
        if (!resposta.ok) throw Error('O armazenamento não entregou o manual. Tente baixar novamente.');
        const pdf = await resposta.blob();
        if (await pdf.slice(0,5).text() !== '%PDF-') throw Error('O arquivo recebido é inválido. Tente baixar novamente.');
        if (!vigente()) return;
        const href = URL.createObjectURL(pdf), link = document.createElement('a');
        link.href = href;
        link.download = nomeManual;
        link.hidden = true;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(href), 60000);
        estado.mensagem = 'PDF enviado aos downloads do navegador.';
      } catch (e) {
        estado.mensagem = e instanceof TypeError ? 'Falha de conexão. Tente baixar novamente.' : (e.message || 'Não foi possível baixar o PDF. Tente novamente.');
      } finally {
        estado.ocupado = false;
        if (vigente()) estado.pintar();
        else estado.mensagem = '';
      }
    };
  }

  function limpar() {
    downloadAtual = null;
    ultimaConta = '';
    ultimaEdicao = '';
    pausasAtivas = true;
    respostas.clear();
  }

  function validar(pacote) {
    if (pacote?.version !== 1 || !Array.isArray(pacote.lessons) || !pacote.lessons.length) throw Error('O catálogo de aulas está indisponível.');
    const ids = new Set();
    for (const a of pacote.lessons) {
      if (!a || !/^[a-zA-Z0-9_-]{1,96}$/.test(a.id) || ids.has(a.id) || !a.title || !Number.isFinite(a.duration) || a.duration <= 0 ||
          !Array.isArray(a.chapters) || !a.chapters.length || !Array.isArray(a.quiz) || !a.quiz.length) throw Error('O catálogo contém uma aula incompleta.');
      ids.add(a.id);
      for (const [i, c] of a.chapters.entries()) {
        if (!c?.title || !Number.isFinite(c.start) || c.start < 0 || c.start >= a.duration || (i && c.start <= a.chapters[i - 1].start)) throw Error('Os capítulos desta edição precisam de revisão.');
      }
      for (const q of a.quiz) {
        if (!q?.question || !Array.isArray(q.options) || q.options.length < 2 || !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length ||
            !Array.isArray(q.feedback) || q.feedback.length !== q.options.length) throw Error('As decisões desta edição precisam de revisão.');
      }
    }
    return pacote.lessons;
  }

  function urlTecnica(valor) {
    if (typeof valor !== 'string') return '';
    try {
      const url = new URL(valor);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }

  function ligarMistura(alvo, exemplo) {
    const fonte = urlTecnica(exemplo?.source);
    if (!fonte || exemplo.basis !== 'volume' || exemplo.unit !== 'mL' || !exemplo.product ||
        !Array.isArray(exemplo.parts) || exemplo.parts.length < 2 ||
        exemplo.parts.some(p => typeof p?.label !== 'string' || !p.label.trim() || !Number.isFinite(p.ratio) || p.ratio <= 0)) return;
    const partes = exemplo.parts, soma = partes.reduce((n, p) => n + p.ratio, 0);
    if (!Number.isFinite(soma)) return;
    const volumes = [60, 120, 240], inicial = volumes.includes(exemplo.defaultTotal) ? exemplo.defaultTotal : 120;
    const numero = n => n.toLocaleString('pt-BR', {maximumFractionDigits:2});
    const quantidade = n => (Math.abs(n - Math.round(n * 100) / 100) > 1e-8 ? '≈ ' : '') + numero(n);
    const identificar = exemplo.manufacturer ? esc(exemplo.manufacturer) + ' · ' : '';
    alvo.innerHTML = '<section class="lc-mistura" aria-labelledby="lc-mistura-titulo"><h3 id="lc-mistura-titulo">Treine a mistura</h3>' +
      '<p class="lc-produto">' + identificar + esc(exemplo.product) + '</p>' +
      '<fieldset><legend>Escolha o volume final</legend><div class="lc-volumes">' + volumes.map(v =>
        '<label><input type="radio" name="lc-volume" value="' + v + '"' + (v === inicial ? ' checked' : '') + '><span>' + v + ' mL</span></label>').join('') +
      '</div></fieldset><table><caption class="lc-sr">Componentes para o volume final selecionado</caption>' +
      '<thead><tr><th scope="col">Componente</th><th scope="col">Partes</th><th scope="col">Volume (mL)</th></tr></thead>' +
      '<tbody></tbody><tfoot></tfoot></table><p class="lc-conta" role="status" aria-live="polite" aria-atomic="true"></p>' +
      '<a href="' + esc(fonte) + '" target="_blank" rel="noopener noreferrer">Ficha técnica do fabricante <span aria-hidden="true">↗</span><span class="lc-sr"> (abre em outra aba)</span></a></section>';
    const calcular = total => {
      alvo.querySelector('tbody').innerHTML = partes.map(p => '<tr><th scope="row">' + esc(p.label) + '</th><td>' +
        numero(p.ratio) + '</td><td>' + quantidade(total * p.ratio / soma) + '</td></tr>').join('');
      alvo.querySelector('tfoot').innerHTML = '<tr><th scope="row">Total</th><td>' + numero(soma) + '</td><td>' + numero(total) + '</td></tr>';
      alvo.querySelector('.lc-conta').textContent = 'Para ' + numero(total) + ' mL de mistura, uma parte equivale a ' + quantidade(total / soma) + ' mL.';
    };
    alvo.querySelector('fieldset').onchange = e => calcular(Number(e.target.value));
    calcular(inicial);
  }

  function fichaDeBancada(bench) {
    if (!bench || typeof bench !== 'object') return '';
    const temTexto = valor => typeof valor === 'string' && valor.trim();
    const itens = lista => Array.isArray(lista) ? lista : [];
    const bloco = (titulo, conteudo) => conteudo ? '<section><h4>' + titulo + '</h4>' + conteudo + '</section>' : '';
    const lista = (titulo, valores, ordenada = false) => {
      const linhas = itens(valores).filter(temTexto).map(s => '<li>' + esc(s) + '</li>').join('');
      const tag = ordenada ? 'ol' : 'ul';
      return bloco(titulo, linhas && '<' + tag + '>' + linhas + '</' + tag + '>');
    };
    const desvios = itens(bench.deviations).filter(d => temTexto(d?.when) && temTexto(d?.action)).map(d =>
      '<dt>' + esc(d.when) + '</dt><dd>' + esc(d.action) + '</dd>').join('');
    const cores = itens(bench.palette).filter(c => temTexto(c?.label) && /^#[a-f0-9]{6}$/i.test(c?.hex)).map(c =>
      '<li><span aria-hidden="true" style="background-color:' + c.hex + '"></span>' + esc(c.label) + '</li>').join('');
    const fontes = itens(bench.sources).map(f => {
      if (!temTexto(f?.title) || !temTexto(f?.url)) return '';
      const url = urlTecnica(f.url);
      if (!url) return '';
      return '<li><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(f.title) +
        ' <span aria-hidden="true">↗</span><span class="lc-sr"> (abre em outra aba)</span></a></li>';
    }).join('');
    const conteudo = lista('Materiais', bench.materials) + lista('Preparação', bench.preparation, true) +
      lista('O que conferir para liberar', bench.release) + bloco('Se houver desvio', desvios && '<dl>' + desvios + '</dl>') +
      bloco('Cores de referência', cores && '<ul class="lc-amostras">' + cores + '</ul>') +
      bloco('Documentação técnica', fontes && '<ul>' + fontes + '</ul>');
    return conteudo && '<details class="lc-ficha"><summary>Ficha de bancada</summary><div class="lc-ficha-grid">' + conteudo + '</div></details>';
  }

  function desenharDecisao(painel, aula, novaAula) {
    const salvas = respostas.get(aula.id) || new Map();
    respostas.set(aula.id, salvas);
    painel.innerHTML = '<h3>Decisões de bancada</h3>' + aula.quiz.map((q, n) => {
      const op = salvas.get(n), correta = op === q.answer;
      const alternativas = q.options.map((item, i) => '<label class="lc-alternativa"><input type="radio" name="decisao-' + n + '" value="' + i + '"' +
        (op === i ? ' checked' : '') + (op !== undefined ? ' disabled' : '') + '> <span>' + esc(item) + '</span></label>').join('');
      const feedback = op === undefined ? '' : '<p class="lc-feedback ' + (correta ? 'certa' : 'rever') + '" tabindex="-1" data-retorno="' + n + '"><strong>' +
        (correta ? 'Resposta correta. ' : 'Reveja a decisão. ') + '</strong>' + esc(q.feedback[op]) + '</p>';
      return '<form data-questao="' + n + '"><fieldset><legend><span>' + (n + 1) + '.</span> ' + esc(q.question) + '</legend>' + alternativas + '</fieldset>' +
        feedback + (correta ? '' : op === undefined ? '<button class="botao mini" type="submit">Conferir resposta</button>' :
        '<button class="botao mini suave" data-repetir type="button">Tentar novamente</button>') + '</form>';
    }).join('');
    for (const form of painel.querySelectorAll('form')) {
      const n = Number(form.dataset.questao);
      form.onsubmit = e => {
        e.preventDefault();
        const selected = form.querySelector('input:checked');
        if (!selected) { const first = form.querySelector('input'); first.required = true; first.reportValidity(); first.focus(); return; }
        salvas.set(n, Number(selected.value));
        desenharDecisao(painel, aula, novaAula);
        painel.querySelector('[data-retorno="' + n + '"]').focus();
      };
      const repetir = form.querySelector('[data-repetir]');
      if (repetir) repetir.onclick = () => {
        salvas.delete(n);
        desenharDecisao(painel, aula, novaAula);
        painel.querySelector('input[name="decisao-' + n + '"]').focus();
      };
    }
    if (aula.quiz.every((q, i) => salvas.get(i) === q.answer)) {
      const fim = document.createElement('p');
      fim.className = 'lc-concluida';
      fim.textContent = 'Você acertou as decisões desta aula.';
      painel.append(fim);
    }
    novaAula();
  }

  function ligarPausa(video, area, aula) {
    const interruptor = area.querySelector('[data-pausa]');
    const aviso = area.querySelector('.lc-pausa-aviso');
    interruptor.checked = pausasAtivas;
    interruptor.onchange = () => { pausasAtivas = interruptor.checked; };
    const fim = aula.chapters.at(-1).start;
    let oferecida = false, anterior = video.currentTime;
    const apresentar = () => {
      if (oferecida || !interruptor.checked || aula.quiz.every((q, i) => respostas.get(aula.id)?.get(i) === q.answer)) return;
      oferecida = true;
      video.pause();
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
      aviso.hidden = false;
      if (video.ended) aviso.querySelector('[data-continuar]').textContent = 'Reproduzir vídeo novamente';
      aviso.querySelector('h3').focus();
    };
    video.addEventListener('seeking', () => { anterior = video.currentTime; });
    video.addEventListener('timeupdate', () => {
      const agora = video.currentTime;
      if (!video.paused && !video.seeking && fim > 0 && anterior < fim && agora >= fim && agora - anterior <= 2) apresentar();
      anterior = agora;
    });
    video.addEventListener('ended', apresentar);
    const voltar = rever => {
      aviso.hidden = true;
      if (rever) video.currentTime = (aula.chapters.at(-2) || aula.chapters[0]).start;
      else if (video.ended) video.currentTime = 0;
      video.focus();
      video.play().catch(() => {});
    };
    aviso.querySelector('[data-rever]').onclick = () => voltar(true);
    aviso.querySelector('[data-continuar]').onclick = () => voltar(false);
    aviso.querySelector('[data-responder]').onclick = () => {
      const pergunta = area.querySelector('.lc-decisoes input:not(:disabled)') || area.querySelector('.lc-decisoes h3');
      pergunta.tabIndex = pergunta.tagName === 'H3' ? -1 : 0;
      pergunta.focus();
    };
  }

  function ligarCapitulos(video, alvo, aula) {
    const botoes = [...alvo.querySelectorAll('[data-tempo]')];
    function destacar() {
      let atual = -1;
      aula.chapters.forEach((c, i) => { if (video.currentTime >= c.start) atual = i; });
      botoes.forEach((b, i) => i === atual ? b.setAttribute('aria-current', 'time') : b.removeAttribute('aria-current'));
    }
    botoes.forEach(b => {
      b.onclick = () => {
        const ir = () => {
          video.currentTime = Number(b.dataset.tempo);
          video.play().catch(() => { video.focus(); });
          destacar();
        };
        if (video.readyState >= 1) ir();
        else video.addEventListener('loadedmetadata', ir, {once:true});
      };
    });
    video.ontimeupdate = destacar;
    destacar();
  }

  async function render(app, retomarEm = 0) {
    const conta = contaAtual(), hash = location.hash, arg = ROTA.arg;
    if (conta !== ultimaConta) { limpar(); ultimaConta = conta; }
    app.innerHTML = htmlTopo('pops') + '<div class="miolo lc-oficina"><header class="lc-cab"><a href="#/pops">← POPs e Fabricação</a><h1>Fabricação de letras-caixa</h1></header><div class="lc-corpo"><p role="status">Carregando as aulas…</p></div></div>';
    ligarTopo();
    const area = app.querySelector('.lc-corpo');
    const vigente = () => area.isConnected && location.hash === hash && conta === contaAtual();
    try {
      const docs = await api('catalogo', {protocolo:2});
      if (!vigente()) return;
      const manifest = await fetch(docs.catalogo, {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer'});
      if (!manifest.ok) throw Error('Não foi possível baixar a lista de aulas.');
      const aulas = validar(await manifest.json());
      if (!vigente()) return;
      const n = arg ? aulas.findIndex(a => a.id === arg) : 0;
      if (n < 0) { area.innerHTML = '<p role="alert">Esta aula não faz parte da oficina.</p><a class="botao suave" href="#/letras-caixa">Ver primeira aula</a>'; return; }
      const a = aulas[n], edicao = docs.edicao || 'original';
      if (ultimaEdicao !== edicao) { respostas.clear(); ultimaEdicao = edicao; }
      const media = await api('midias', {edicao, video:a.video, poster:a.poster, captions:a.captions});
      if (!vigente()) return;
      app.querySelector('.lc-cab').innerHTML = '<a href="#/pops">← POPs e Fabricação</a>' +
        '<div class="lc-titulo-aula"><div class="lc-contexto">Fabricação de letras-caixa <span aria-hidden="true">/</span> Aula ' +
        (n+1) + ' de ' + aulas.length + ' · ' + minutos(a.duration) + '</div><h1 id="lc-titulo-aula">' + esc(a.title) +
        '</h1><p class="lc-resumo">' + esc(a.summary) + '</p></div>';
      const escolhas = aulas.map((x, i) => '<option value="' + esc(x.id) + '"' + (i === n ? ' selected' : '') + '>' + (i+1) + '. ' + esc(x.title) + '</option>').join('');
      const nav = aulas.map((x, i) => '<a href="' + rota(x.id) + '"' + (i === n ? ' aria-current="page"' : '') + '><span class="lc-num">' + String(i+1).padStart(2,'0') + '</span><span>' + esc(x.title) + '</span><small>' + minutos(x.duration) + '</small></a>').join('');
      const pagina = Number.isSafeInteger(a.pdfPage) && a.pdfPage > 0 ? a.pdfPage : null;
      const manual = pagina ? docs.manual.split('#')[0] + '#page=' + pagina : docs.manual;
      area.innerHTML = '<div class="lc-recursos"><span class="lc-download"></span>' + linkPDF(manual, pagina ? 'Manual da aula · p. ' + pagina : 'Abrir manual de oficina') + linkPDF(docs.moldes,'Moldes A4 · A, B e R') + '</div>' +
        '<div class="lc-layout"><aside class="lc-indice"><h2>Aulas da oficina</h2><nav aria-label="Aulas da oficina">' + nav + '</nav></aside>' +
        '<section class="lc-aula" aria-labelledby="lc-titulo-aula"><div class="lc-escolher"><label for="lc-selecao">Escolher aula</label><select id="lc-selecao">' + escolhas + '</select></div>' +
        '<video class="lc-video" aria-label="' + esc(a.title) + '" controls playsinline crossorigin="anonymous" preload="metadata" poster="' + esc(media.poster) + '" src="' + esc(media.video) + '">' +
        '<track kind="captions" srclang="pt-BR" label="Português" default src="' + esc(media.captions) + '"></video><div class="lc-video-erro" role="status"></div>' +
        '<section class="lc-capitulos"><h3>Capítulos do vídeo</h3><nav aria-label="Capítulos do vídeo">' + a.chapters.map(c => '<button type="button" data-tempo="' + c.start + '"><span>' + minutos(c.start) + '</span>' + esc(c.title) + '</button>').join('') + '</nav></section>' +
        '<label class="lc-pausa-opcao"><input type="checkbox" data-pausa checked> Pausar para as decisões da aula</label>' +
        '<section class="lc-pausa-aviso" hidden aria-label="Pausa para decisão"><h3 tabindex="-1">Pausa para decidir</h3><p>' + esc(a.quiz[0].question) + '</p><div class="lc-pausa-acoes"><button class="botao mini" type="button" data-responder>Responder agora</button><button class="botao mini suave" type="button" data-rever>Rever o trecho anterior</button><button class="botao mini suave" type="button" data-continuar>Continuar vídeo</button></div></section>' +
        fichaDeBancada(a.bench) + '<div class="lc-pratica"></div><section class="lc-decisoes"></section><nav class="lc-paginas" aria-label="Navegar entre aulas">' + (n ? '<a class="botao suave" href="' + rota(aulas[n-1].id) + '">← Aula anterior</a>' : '') +
        (n+1 < aulas.length ? '<a class="botao" href="' + rota(aulas[n+1].id) + '">Próxima aula →</a>' : '<a class="botao suave" href="#/pops">Voltar aos POPs</a>') + '</nav></section></div>';
      ligarDownload(area.querySelector('.lc-download'), edicao);
      area.querySelector('select').onchange = e => { location.hash = rota(e.currentTarget.value); };
      const video = area.querySelector('video');
      if (retomarEm > 0) video.addEventListener('loadedmetadata', () => { video.currentTime = Math.min(retomarEm, video.duration || retomarEm); }, {once:true});
      video.onerror = () => {
        const erro = area.querySelector('.lc-video-erro');
        erro.innerHTML = '<p>O vídeo não carregou. Confira sua conexão e reabra a mídia.</p><button class="botao mini suave" type="button">Recarregar vídeo</button>';
        erro.querySelector('button').onclick = () => render(app, video.currentTime);
      };
      ligarCapitulos(video, area.querySelector('.lc-capitulos'), a);
      ligarPausa(video, area, a);
      ligarMistura(area.querySelector('.lc-pratica'), a.mixExample);
      const progresso = () => {
        const lista = area.querySelectorAll('.lc-indice nav a');
        for (const [i, aula] of aulas.entries()) {
          if (aula.quiz.every((q, j) => respostas.get(aula.id)?.get(j) === q.answer))
            lista[i].querySelector('small').textContent = 'Praticada';
        }
      };
      desenharDecisao(area.querySelector('.lc-decisoes'), a, progresso);
    } catch (e) {
      if (!vigente()) return;
      area.innerHTML = '<p role="alert">' + esc(e.message || 'A oficina não carregou. Confira sua conexão.') + '</p><button type="button" class="botao suave">Tentar novamente</button>';
      area.querySelector('button').onclick = () => render(app);
    }
  }
  return {render, limpar, ligarDownload};
})();
