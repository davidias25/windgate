/* Editor de PDF e transcrição de áudio do conector. */
const PE = require('../src/services/pdf-editor.service');
const L = require('../src/services/leitor-arquivos.service');
const T = require('../src/services/transcricao.service');
const { pdfTexto, pdfEscaneado } = require('./pdf-teste');
const { PDFDocument } = require('pdf-lib');
const { createCanvas } = require('@napi-rs/canvas');
let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✓ ' + m); } else { falhou++; console.log('  ✗ ' + m); } };
const textoDe = async buf => { const r = await L.ler(buf, { nome: 'x.pdf' }); return r.texto || (r._conteudo ? r._conteudo.filter(b => b.type === 'text').map(b => b.text).join('\n') : ''); };

(async () => {
  const pi = { buffer: pdfTexto(['PROFORMA PI-1 USD 3,936.00', 'Page 2 terms', 'Page 3 bank']), nome: 'pi.pdf' };
  const cv = createCanvas(800, 600), cx = cv.getContext('2d'); cx.fillStyle = '#2a6'; cx.fillRect(0, 0, 800, 600);
  const foto = { buffer: await cv.encode('png'), nome: 'foto.png' };

  console.log('Páginas');
  let r = await PE.montar([pi, foto, { buffer: await pdfEscaneado(['COMPROVANTE']), nome: 'c.pdf' }], []);
  ok(r.info.paginas === 5, 'junta PDF de 3 páginas + foto + PDF escaneado = 5 páginas');
  ok(Array.isArray(r.info.tamanho) && r.info.tamanho[0].larguraMm === 210 && r.info.tamanho[3].larguraMm === 297, 'devolve o tamanho das páginas (A4; a foto deitada vira A4 deitado)');
  r = await PE.montar([pi], [{ acao: 'remover', paginas: '2' }]);
  ok(r.info.paginas === 2 && !/Page 2/.test(await textoDe(r.buffer)), 'remove a página 2');
  r = await PE.montar([pi], [{ acao: 'reordenar', ordem: '3,1,2' }]);
  ok(/Página 1 ---\nPage 3 bank/.test(await textoDe(r.buffer)), 'reordena 3,1,2');
  r = await PE.montar([pi], [{ acao: 'manter', paginas: '1' }, { acao: 'girar', graus: 90 }]);
  ok(r.info.paginas === 1 && (await PDFDocument.load(r.buffer)).getPage(0).getRotation().angle === 90, 'separa a página 1 e gira 90°');

  console.log('\nEscrever e trocar');
  r = await PE.montar([pi], [{ acao: 'cobrir', pagina: 1, x: 20, y: 20, largura: 120, altura: 12 }, { acao: 'texto', pagina: 1, x: 25, y: 22, texto: 'Valor revisado: USD 4.100,00 — ação', negrito: true, cor: '#1a237e' }]);
  const t1 = await textoDe(r.buffer);
  ok(/Valor revisado: USD 4\.100,00/.test(t1) && /ação/.test(t1), 'tapa um trecho e escreve o novo valor com acento');
  r = await PE.montar([pi], [{ acao: 'texto', pagina: 1, x: 20, y: 60, texto: '中文 ok' }]);
  ok(/\?\? ok/.test(await textoDe(r.buffer)), 'caractere que a fonte não tem vira "?" em vez de quebrar');
  r = await PE.montar([pi], [{ acao: 'imagem', pagina: 1, x: 140, y: 250, largura: 40, fonte: { x: 1 } }, { acao: 'marca_dagua', texto: 'CÓPIA' }, { acao: 'numerar' }], async () => foto.buffer);
  const t2 = await textoDe(r.buffer);
  ok(/CÓPIA/.test(t2) && /1 \/ 3/.test(t2) && r.feito.length === 3, 'assinatura/logo, marca d\'água e numeração');

  console.log('\nFormulário');
  const f = await PDFDocument.create(); const pg = f.addPage([595, 842]); const form = f.getForm();
  form.createTextField('cliente').addToPage(pg, { x: 50, y: 700, width: 200, height: 20 }); form.createCheckBox('aprovado').addToPage(pg, { x: 50, y: 650, width: 15, height: 15 });
  const fb = Buffer.from(await f.save());
  ok(JSON.stringify((await PE.info(fb)).campos.map(c => c.nome)) === '["cliente","aprovado"]', 'lista os campos do formulário');
  r = await PE.montar([{ buffer: fb, nome: 'form.pdf' }], [{ acao: 'preencher', campos: { cliente: 'Construtora Marquise', aprovado: 'sim' } }]);
  const fr = (await PDFDocument.load(r.buffer)).getForm();
  ok(fr.getTextField('cliente').getText() === 'Construtora Marquise' && fr.getCheckBox('aprovado').isChecked(), 'preenche texto e caixa de marcar');
  let e = ''; try { await PE.montar([{ buffer: fb, nome: 'form.pdf' }], [{ acao: 'preencher', campos: { cnpj: '1' } }]); } catch (x) { e = x.message; }
  ok(/cnpj/.test(e) && /cliente, aprovado/.test(e), 'campo inexistente: diz quais existem');
  e = ''; try { await PE.montar([pi], [{ acao: 'remover', paginas: '1-3' }]); } catch (x) { e = x.message; }
  ok(/todas as páginas/.test(e), 'não deixa remover todas as páginas');
  e = ''; try { await PE.montar([pi], [{ acao: 'explodir' }]); } catch (x) { e = x.message; }
  ok(/desconhecida/.test(e), 'operação desconhecida: erro claro');

  console.log('\nTranscrição de áudio');
  delete process.env.GROQ_API_KEY; delete process.env.OPENAI_API_KEY;
  ok(/GROQ_API_KEY/.test((await T.transcrever(Buffer.from('OggS'), {})).erro || ''), 'sem chave: avisa o que falta no Render');
  process.env.GROQ_API_KEY = 'gsk-teste'; let pedido = null, chamadas = 0;
  const falso = async (u, o) => { chamadas++; pedido = { u, o }; return { ok: true, status: 200, json: async () => ({ text: ' Samir, a carga sai sexta. ', language: 'portuguese', duration: 7.4 }) }; };
  const a1 = await T.transcrever(Buffer.from('OggS-audio-1'), { mime: 'audio/ogg; codecs=opus' }, falso);
  ok(a1.texto === 'Samir, a carga sai sexta.' && a1.duracaoSeg === 7 && /groq\.com/.test(pedido.u) && pedido.o.body.get('model') === 'whisper-large-v3-turbo' && pedido.o.body.get('file').name === 'audio.ogg', 'áudio do WhatsApp (ogg) vai para o Whisper da Groq e volta texto');
  await T.transcrever(Buffer.from('OggS-audio-1'), {}, falso);
  ok(chamadas === 1, 'o mesmo áudio não é cobrado duas vezes (cache)');
  const a2 = await T.transcrever(Buffer.from('outro'), {}, async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'Invalid API Key' } }) }));
  ok(/inválida/.test(a2.erro || ''), 'chave errada: erro claro');
  delete process.env.GROQ_API_KEY;

  console.log(`\n${passou} ok, ${falhou} falha(s)`);
  process.exit(falhou ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
