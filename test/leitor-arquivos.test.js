/* Leitor de arquivos do conector: PDF com texto, PDF escaneado, foto, Word e links, sem chave da API. */
const L = require('../src/services/leitor-arquivos.service');
const { createCanvas } = require('@napi-rs/canvas');
let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✓ ' + m); } else { falhou++; console.log('  ✗ ' + m); } };

const { pdfTexto, pdfEscaneado, docx } = require('./pdf-teste');

(async () => {
  console.log('PDF com texto');
  const t = await L.ler(pdfTexto(['PROFORMA INVOICE PI-2026-1221 Total USD 3,936.00 FOB Qingdao', 'Page 2: 30% deposit']), { nome: 'pi.pdf' });
  ok(!t._conteudo && t.paginas === 2 && /USD 3,936\.00/.test(t.texto) && /Página 2[\s\S]*30% deposit/.test(t.texto), 'texto das 2 páginas, sem imagem e sem chave da API');
  const t2 = await L.ler(pdfTexto(['um', 'dois', 'tres']), { nome: 'x.pdf', paginas: '2-3' });
  ok(t2.lidas === 2 && !/um/.test(t2.texto) && /tres/.test(t2.texto), 'lê só as páginas pedidas');

  console.log('\nPDF escaneado');
  const e = await L.ler(await pdfEscaneado(['COMPROVANTE PIX', 'Valor: R$ 46.917,72']), { nome: 'comprovante.pdf' });
  const imgs = (e._conteudo || []).filter(b => b.type === 'image');
  ok(imgs.length === 1 && imgs[0].mimeType === 'image/jpeg' && imgs[0].data.length > 1000 && /imagem logo abaixo/.test(e._conteudo[0].text), 'página escaneada volta como imagem JPEG para o Claude ler');

  console.log('\nFoto');
  const cv = createCanvas(4000, 3000), cx = cv.getContext('2d'); cx.fillStyle = '#c87828'; cx.fillRect(0, 0, 4000, 3000);
  const f = await L.ler(await cv.encode('png'), { nome: 'foto.png' });
  const fi = (f._conteudo || []).find(b => b.type === 'image');
  ok(fi && fi.mimeType === 'image/jpeg' && /4000x3000/.test(f._conteudo[0].text), 'foto grande é reduzida (até 2000 px) e volta como imagem');
  ok(/HEIC/.test((await L.ler(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic')]), { nome: 'IMG.HEIC' })).erro || ''), 'HEIC: explica em vez de quebrar');

  console.log('\nOutros formatos');
  const w = await L.ler(docx(['Contrato OP231 valor R$ 71.579', 'Segunda linha']), { nome: 'contrato.docx' });
  ok(/R\$ 71\.579\nSegunda linha/.test(w.texto || ''), 'Word vira texto');
  ok(/corrompido|ilegível/.test((await L.ler(Buffer.from('%PDF-1.4 lixo'), { nome: 'x.pdf' })).erro || ''), 'PDF quebrado: erro claro');
  ok(/não sei abrir/.test((await L.ler(Buffer.from([1, 2, 3, 4]), { nome: 'a.bin' })).erro || ''), 'formato desconhecido: erro claro');

  console.log('\nLinks');
  ok(L.linkDireto('https://drive.google.com/file/d/ABC_1/view?usp=sharing') === 'https://drive.google.com/uc?export=download&id=ABC_1', 'link do Drive vira download direto');
  ok(L.linkDireto('https://docs.google.com/spreadsheets/d/XYZ/edit#gid=0') === 'https://docs.google.com/spreadsheets/d/XYZ/export?format=xlsx', 'planilha do Google vira xlsx');
  ok(JSON.stringify(L.paginasDe('3,1-2,9', 4)) === '[1,2,3]', 'faixa de páginas respeita o total');

  console.log(`\n${passou} ok, ${falhou} falha(s)`);
  process.exit(falhou ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
