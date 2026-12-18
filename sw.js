// Service worker do Pops & Fabricação. Shell cacheado pra abrir sem sinal no
// chão de fábrica; API NUNCA passa pelo cache (bypass por host supabase.co).
const CACHE = 'pops-shell-v34-atalho';
const SHELL = ['./', './index.html', './styles.css', './config.js', './auth.js', './entrada-google.js',
  './store.js', './organizacao.js', './conhecimento.js', './treinamentos.js', './educacao.js', './academia.js', './escola-gestao.js', './escola-jornadas.js', './escola-maquinas.js', './escola-catalogo.js', './escola-letras.js', './escola-fichas.js', './app.js', './logo-impresilk.png', './manifest.webmanifest',
  // Entrada, próximo passo e incentivo confirmado disponíveis no shell local.
  './silk/silk-boas-vindas-g.webp', './silk/silk-boas-vindas-p.webp', './silk/silk-apontando-p.webp', './silk/silk-apontando-g.webp', './silk/silk-celebrando-g.webp', './silk/silk-celebrando-p.webp',
  './areas/cadastros.webp', './areas/pagamentos.webp', './areas/analise.webp', './areas/aprendizagem.webp', './areas/sistemas.webp', './areas/boas-vindas.webp', './areas/comercial.webp', './areas/producao.webp', './areas/administrativo.webp', './areas/desenvolvimento.webp'];
// O build preenche os hashes dos arquivos estáticos. Em desenvolvimento,
// sem hashes, a instalação continua buscando cada arquivo atualizado.
const INTEGRIDADE = {};
async function instalar() {
  const cache = await caches.open(CACHE);
  // O cache HTTP pode poupar a segunda transferência. A integridade é
  // conferida pelo navegador até para respostas locais e para o HTML.
  const verificar = Object.keys(INTEGRIDADE).length && 'integrity' in Request.prototype;
  const pedidos = await Promise.all(SHELL.map(async url => {
    if (!verificar) return new Request(url, {cache:'reload'});
    const integrity = INTEGRIDADE[url];
    if (!integrity) throw Error('Recurso sem integridade: ' + url);
    // Conferir sem rede antes de começar o lote. Um recurso antigo não
    // interrompe transferências já iniciadas dos demais arquivos.
    try {
      const local = await fetch(new Request(url, {integrity, mode:'same-origin', cache:'only-if-cached'}));
      if (local.ok && !local.redirected && local.status !== 206) {
        return new Request(url, {integrity, cache:'force-cache'});
      }
    } catch { /* Ausente ou divergente. Buscar da origem. */ }
    return new Request(url, {integrity, cache:'reload'});
  }));
  // addAll revalida os bytes e grava tudo ou nada. Mesmo sem espaço em
  // disco a versão ativa continua com os arquivos de um único pacote.
  await cache.addAll(pedidos);
  await self.skipWaiting();
}
self.addEventListener('install', e=>e.waitUntil(instalar()));


/* Apaga versoes velhas DESTE sistema -- e so delas. `caches` e por ORIGEM,
   nao por escopo: POPs, Painel (painel-v1) e RH (impresilk-rh-v8) moram todos
   em leogpereira-afk.github.io, e "apagar tudo o que nao e meu" zerava o disco
   dos vizinhos a cada visita (os tres faziam isso, um contra o outro).
   Achado na conferencia do Painel, 24/08/2026. */
const MEU_PREFIXO = 'pops-';
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(
    ks.filter(k => k !== CACHE && k.startsWith(MEU_PREFIXO)).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.hostname.endsWith('supabase.co')) return;   // API sempre fresca
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL('./', self.location.href).pathname)) return;
  e.respondWith(caches.match(e.request, { cacheName:CACHE, ignoreSearch: true })
    .then(hit => hit || fetch(e.request)));
});
