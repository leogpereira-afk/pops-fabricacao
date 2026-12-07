// A oficina consulta apenas URLs temporárias emitidas para a sessão da Escola.
// A lista de aulas, as perguntas e as mídias ficam no pacote privado.
window.ESCOLA_LETRAS = (() => {
  const rota = id => '#/letras-caixa' + (id ? '/' + encodeURIComponent(id) : '');
  const minutos = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const api = (operacao, dados = {}) => STORE.api('escola', {operacao: 'letras.' + operacao, ...dados});
  const respostas = new Map();
  const contaAtual = () => [SESSAO?.papel, SESSAO?.usuario, SESSAO?.colaboradorId].join('|');
  let ultimaConta = '', pausasAtivas = true;
  const linkPDF = (url, texto) => '<a class="lc-doc" target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + texto + ' <span aria-hidden="true">↗</span><span class="lc-sr"> (PDF, abre em outra aba)</span></a>';

  function limpar() {
    ultimaConta = '';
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
      const docs = await api('catalogo');
      if (!vigente()) return;
      const manifest = await fetch(docs.catalogo, {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer'});
      if (!manifest.ok) throw Error('Não foi possível baixar a lista de aulas.');
      const aulas = validar(await manifest.json());
      if (!vigente()) return;
      const n = arg ? aulas.findIndex(a => a.id === arg) : 0;
      if (n < 0) { area.innerHTML = '<p role="alert">Esta aula não faz parte da oficina.</p><a class="botao suave" href="#/letras-caixa">Ver primeira aula</a>'; return; }
      const a = aulas[n];
      const media = await api('midias', {video:a.video, poster:a.poster, captions:a.captions});
      if (!vigente()) return;
      const escolhas = aulas.map((x, i) => '<option value="' + esc(x.id) + '"' + (i === n ? ' selected' : '') + '>' + (i+1) + '. ' + esc(x.title) + '</option>').join('');
      const nav = aulas.map((x, i) => '<a href="' + rota(x.id) + '"' + (i === n ? ' aria-current="page"' : '') + '><span class="lc-num">' + String(i+1).padStart(2,'0') + '</span><span>' + esc(x.title) + '</span><small>' + minutos(x.duration) + '</small></a>').join('');
      area.innerHTML = '<div class="lc-recursos">' + linkPDF(docs.manual,'Manual de oficina') + linkPDF(docs.moldes,'Moldes A4 · A, B e R') + '</div>' +
        '<div class="lc-layout"><aside class="lc-indice"><h2>Aulas da oficina</h2><nav aria-label="Aulas da oficina">' + nav + '</nav></aside>' +
        '<section class="lc-aula"><div class="lc-escolher"><label for="lc-selecao">Escolher aula</label><select id="lc-selecao">' + escolhas + '</select></div>' +
        '<div class="lc-metadado">Aula ' + (n+1) + ' de ' + aulas.length + ' · ' + minutos(a.duration) + '</div><h2 tabindex="-1">' + esc(a.title) + '</h2><p class="lc-resumo">' + esc(a.summary) + '</p>' +
        '<video class="lc-video" aria-label="' + esc(a.title) + '" controls playsinline crossorigin="anonymous" preload="metadata" poster="' + esc(media.poster) + '" src="' + esc(media.video) + '">' +
        '<track kind="captions" srclang="pt-BR" label="Português" default src="' + esc(media.captions) + '"></video><div class="lc-video-erro" role="status"></div>' +
        '<section class="lc-capitulos"><h3>Capítulos do vídeo</h3><nav aria-label="Capítulos do vídeo">' + a.chapters.map(c => '<button type="button" data-tempo="' + c.start + '"><span>' + minutos(c.start) + '</span>' + esc(c.title) + '</button>').join('') + '</nav></section>' +
        '<label class="lc-pausa-opcao"><input type="checkbox" data-pausa checked> Pausar para as decisões da aula</label>' +
        '<section class="lc-pausa-aviso" hidden aria-label="Pausa para decisão"><h3 tabindex="-1">Pausa para decidir</h3><p>' + esc(a.quiz[0].question) + '</p><div class="lc-pausa-acoes"><button class="botao mini" type="button" data-responder>Responder agora</button><button class="botao mini suave" type="button" data-rever>Rever o trecho anterior</button><button class="botao mini suave" type="button" data-continuar>Continuar vídeo</button></div></section>' +
        '<section class="lc-decisoes"></section><nav class="lc-paginas" aria-label="Navegar entre aulas">' + (n ? '<a class="botao suave" href="' + rota(aulas[n-1].id) + '">← Aula anterior</a>' : '') +
        (n+1 < aulas.length ? '<a class="botao" href="' + rota(aulas[n+1].id) + '">Próxima aula →</a>' : '<a class="botao suave" href="#/pops">Voltar aos POPs</a>') + '</nav></section></div>';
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
  return {render, limpar};
})();
