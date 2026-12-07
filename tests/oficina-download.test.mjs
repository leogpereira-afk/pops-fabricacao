import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const fonte = await readFile(new URL('../escola-letras.js', import.meta.url), 'utf8');

test('download renova a assinatura, pede anexo completo e só salva um PDF válido da edição da aula', async () => {
  const botoes = new Map(), salvos = [], urls = [];
  const botao = {setAttribute:(k,v) => botoes.set(k,v), getAttribute:k => botoes.get(k), removeAttribute:k => botoes.delete(k)};
  const aviso = {textContent:''};
  const alvo = {isConnected:true, querySelector:s => s === 'button' ? botao : aviso, append() {}};
  let edicao = 'original', consultas = 0, resposta = new Response('expirado',{status:403});
  const pagina = {window:{}, location:{hash:'#/pops'}, SESSAO:{usuario:'ficticio'}, URL, Blob, TypeError,
    STORE:{async api(acao, dados) {
      assert.equal(acao,'escola');
      assert.equal(dados.operacao,'letras.catalogo');
      assert.equal(dados.protocolo,2);
      return {edicao, manual:'https://example.org/arquivo.pdf?assinatura='+ ++consultas};
    }},
    fetch(url,opcoes) {urls.push(url); assert.equal(opcoes.cache,'no-store'); return resposta;},
    document:{body:{append(){}},createElement:() => ({click(){salvos.push(this.download);},remove(){}})},
    setTimeout:callback => callback()
  };
  vm.runInNewContext(fonte, pagina);
  const ligar = pagina.window.ESCOLA_LETRAS.ligarDownload;
  ligar(alvo,'original');
  await botao.onclick();
  assert.match(aviso.textContent,/Tente baixar novamente/);
  assert.equal(salvos.length,0);
  resposta = new Response('html de erro', {status:200});
  await botao.onclick();
  assert.match(aviso.textContent,/inválido/);
  edicao = 'nova';
  await botao.onclick();
  assert.match(aviso.textContent,/edição mudou/);
  assert.equal(salvos.length,0);
  ligar(alvo);
  resposta = new Response('%PDF-1.4 exemplo', {headers:{'content-type':'application/pdf'}});
  await botao.onclick();
  assert.equal(consultas,4);
  assert.equal(urls.length,3);
  assert.equal(urls[2].searchParams.get('assinatura'),'4');
  assert.equal(urls[2].searchParams.get('download'),'Manual-de-Fabricacao-de-Letras-Caixa-Impresilk.pdf');
  assert.deepEqual(salvos,[urls[2].searchParams.get('download')]);
  assert.equal(botao.getAttribute('aria-busy'),undefined);
  let liberar;
  pagina.fetch = () => new Promise(resolve => {liberar = resolve;});
  const emCurso = botao.onclick();
  await new Promise(resolve => setImmediate(resolve));
  const avisoNovo = {textContent:''};
  ligar({...alvo, querySelector:s => s === 'button' ? botao : avisoNovo});
  assert.equal(botao.getAttribute('aria-busy'),'true');
  liberar(new Response('%PDF-1.4 exemplo'));
  await emCurso;
  assert.equal(botao.getAttribute('aria-busy'),undefined);
  assert.match(avisoNovo.textContent,/enviado aos downloads/);
  assert.equal(salvos.length,2);
});
