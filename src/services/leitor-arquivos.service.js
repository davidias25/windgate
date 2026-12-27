/**
 * Leitor de arquivos para o conector do Claude (MCP).
 *
 * Abre PDF (com texto ou escaneado), foto e planilha SEM depender da chave da
 * API do Claude no servidor: o texto do PDF sai aqui mesmo (pdf.js) e as
 * páginas sem texto (escaneadas, fotos de documento) voltam como imagem, para
 * o próprio Claude que chamou o conector ler.
 *
 * ler(buf, { nome, mime, paginas }) devolve:
 *   - { _conteudo: [blocos text/image] } quando há imagem para mostrar;
 *   - { nome, ..., texto } ou { nome, abas } quando é só texto/tabela;
 *   - { erro } quando não dá.
 */
const LIM_IMG = 2000;            // lado maior da imagem devolvida (px)
const LIM_PAGINAS_IMG = 6;       // páginas devolvidas como imagem por chamada
const LIM_TEXTO = 60000;         // caracteres de texto por chamada
const LIM_ARQ = 40 * 1024 * 1024;

const canvasLib = () => require('@napi-rs/canvas');

function tipoDe(nome, mime, buf) {
  const n = String(nome || '').toLowerCase(), m = String(mime || '').toLowerCase().split(';')[0];
  const b = buf || Buffer.alloc(0);
  if (b.slice(0, 4).toString() === '%PDF' || m === 'application/pdf' || /\.pdf$/.test(n)) return 'pdf';
  if (b[0] === 0x89 && b[1] === 0x50) return 'imagem';
  if (b[0] === 0xff && b[1] === 0xd8) return 'imagem';
  if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return 'imagem';
  if (b.slice(0, 3).toString() === 'GIF') return 'imagem';
  if (b.slice(4, 12).toString().startsWith('ftyphei') || b.slice(4, 12).toString().startsWith('ftypmif') || /\.(heic|heif)$/.test(n) || /hei[cf]/.test(m)) return 'heic';
  if (/^image\//.test(m) || /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(n)) return 'imagem';
  if (/spreadsheet|excel|opendocument\.spreadsheet/.test(m) || /\.(xlsx|xls|ods)$/.test(n)) return 'planilha';
  if (/^text\/|json|xml|csv/.test(m) || /\.(csv|txt|xml|json|html?|md|ofx)$/.test(n)) return 'texto';
  if (/wordprocessingml/.test(m) || /\.docx$/.test(n)) return 'docx';
  return 'outro';
}

/** Foto em JPEG/PNG leve, lado maior até LIM_IMG. */
async function imagemLeve(buf) {
  const { loadImage, createCanvas } = canvasLib();
  const img = await loadImage(buf);
  const f = Math.min(1, LIM_IMG / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * f)), h = Math.max(1, Math.round(img.height * f));
  const cv = createCanvas(w, h), ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return { data: await cv.encode('jpeg', 85), mimeType: 'image/jpeg', largura: w, altura: h, original: `${img.width}x${img.height}` };
}

/** "1-3,5" -> [1,2,3,5] dentro de 1..total. Vazio = todas. */
function paginasDe(spec, total) {
  if (!spec) return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set();
  String(spec).split(',').forEach(p => {
    const m = p.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (!m) return;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.max(1, Math.min(a, b)); i <= Math.min(total, Math.max(a, b)); i++) out.add(i);
  });
  return [...out].sort((x, y) => x - y);
}

/** A página tem alguma imagem desenhada? */
async function temFigura(pdf, p) {
  try {
    const { OPS } = await import('unpdf/pdfjs').catch(() => ({}));
    const page = await pdf.getPage(p), ops = await page.getOperatorList();
    const alvo = OPS ? [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject] : [85, 86, 83];
    return ops.fnArray.some(f => alvo.includes(f));
  } catch (e) { return true; }
}

async function lerPdf(buf, o = {}) {
  const { getDocumentProxy, extractText, renderPageAsImage } = await import('unpdf');
  let pdf;
  try { pdf = await getDocumentProxy(new Uint8Array(buf), { verbosity: 0 }); }
  catch (e) { return { erro: /password/i.test(e && e.message) ? 'PDF protegido por senha: peça o arquivo sem senha.' : 'PDF corrompido ou ilegível (' + ((e && e.message) || e) + ').' }; }
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pags = paginasDe(o.paginas, totalPages);
  const blocos = [], escaneadas = [], partes = [];
  let usado = 0;
  for (const p of pags) {
    const t = String(text[p - 1] || '').replace(/[ \t]+\n/g, '\n').trim();
    const n = t.replace(/\s/g, '').length;
    if (n && usado < LIM_TEXTO) { const pedaco = t.slice(0, LIM_TEXTO - usado); partes.push(`--- Página ${p} ---\n${pedaco}`); usado += pedaco.length; }
    // Página com pouco texto e com figura (escaneada, foto, comprovante em imagem) também vai como imagem.
    // Sem texto nenhum (pode ser desenho vetorial) também vai como imagem.
    if (!n || (n < 400 && await temFigura(pdf, p))) escaneadas.push(p);
  }
  const imagens = escaneadas.slice(0, LIM_PAGINAS_IMG), faltaram = escaneadas.slice(LIM_PAGINAS_IMG);
  for (const p of imagens) {
    try {
      const png = await renderPageAsImage(new Uint8Array(buf), p, { canvasImport: () => import('@napi-rs/canvas'), scale: 2 });
      const im = await imagemLeve(Buffer.from(png));
      blocos.push({ p, data: im.data.toString('base64'), mimeType: im.mimeType });
    } catch (e) { partes.push(`--- Página ${p} ---\n(não consegui gerar a imagem desta página: ${(e && e.message) || e})`); }
  }
  const info = { nome: o.nome || '', tipo: 'PDF', paginas: totalPages, lidas: pags.length,
    comImagem: escaneadas.length,
    aviso: [usado >= LIM_TEXTO ? 'Texto cortado no limite; peça páginas específicas com "paginas".' : '',
      faltaram.length ? `Páginas em imagem ${faltaram.join(', ')} não vieram como imagem (limite de ${LIM_PAGINAS_IMG} por vez): chame de novo com paginas="${faltaram[0]}-${faltaram[faltaram.length - 1]}".` : '',
      imagens.length ? `Página(s) ${imagens.join(', ')} têm conteúdo em imagem (escaneado ou foto) e vêm como imagem logo abaixo: leia nelas também.` : ''].filter(Boolean).join(' ') };
  const texto = partes.join('\n\n');
  if (!blocos.length) return Object.assign(info, { texto });
  const conteudo = [{ type: 'text', text: JSON.stringify(info) + (texto ? '\n\n' + texto : '') }];
  blocos.forEach(b => { conteudo.push({ type: 'text', text: `Página ${b.p} (imagem):` }); conteudo.push({ type: 'image', data: b.data, mimeType: b.mimeType }); });
  return { _conteudo: conteudo };
}

async function ler(buf, o = {}) {
  if (!buf || !buf.length) return { erro: 'Arquivo vazio.' };
  if (buf.length > LIM_ARQ) return { erro: 'Arquivo acima de 40 MB.' };
  const tipo = tipoDe(o.nome, o.mime, buf), nome = o.nome || '';
  if (tipo === 'pdf') return lerPdf(buf, o);
  if (tipo === 'imagem') {
    try { const im = await imagemLeve(buf); return { _conteudo: [{ type: 'text', text: JSON.stringify({ nome, tipo: 'imagem', tamanhoOriginal: im.original }) }, { type: 'image', data: im.data.toString('base64'), mimeType: im.mimeType }] }; }
    catch (e) { return { erro: 'Não consegui abrir a imagem (' + ((e && e.message) || e) + ').' }; }
  }
  if (tipo === 'heic') return { erro: 'Foto em HEIC (formato do iPhone): peça a foto em JPG ou mande pelo WhatsApp, que já converte.' };
  if (tipo === 'planilha') { const X = require('xlsx'), wb = X.read(buf, { type: 'buffer' }); return { nome, tipo: 'planilha', abas: wb.SheetNames.slice(0, 8).map(s => ({ aba: s, csv: X.utils.sheet_to_csv(wb.Sheets[s]).slice(0, 20000) })) }; }
  if (tipo === 'texto') return { nome, tipo: 'texto', texto: buf.toString('utf8').slice(0, LIM_TEXTO) };
  if (tipo === 'docx') return lerDocx(buf, nome);
  return { erro: `Formato que não sei abrir (${o.mime || nome || 'desconhecido'}).` };
}

/** Word (.docx): texto dos parágrafos, sem dependência extra (o .docx é um zip). */
async function lerDocx(buf, nome) {
  try {
    const X = require('xlsx'); // o xlsx já traz um leitor de zip (CFB)
    const z = X.CFB.read(buf, { type: 'buffer' });
    const ent = X.CFB.find(z, '/word/document.xml'); if (!ent) return { erro: 'Word sem conteúdo legível.' };
    const xml = Buffer.from(ent.content).toString('utf8');
    const texto = xml.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
    return { nome, tipo: 'Word', texto: texto.slice(0, LIM_TEXTO) };
  } catch (e) { return { erro: 'Não consegui abrir o Word (' + ((e && e.message) || e) + ').' }; }
}

/** Link do Google Drive/Docs compartilhado -> link de download direto. */
function linkDireto(link) {
  const s = String(link || '');
  let m = s.match(/drive\.google\.com\/file\/d\/([^/?#]+)/) || s.match(/drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([^&#]+)/);
  if (m) return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  m = s.match(/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([^/?#]+)/);
  if (m) return `https://docs.google.com/${m[1]}/d/${m[2]}/export?format=${m[1] === 'spreadsheets' ? 'xlsx' : 'pdf'}`;
  m = s.match(/dropbox\.com\/.+/); if (m) return s.replace(/([?&])dl=0/, '$1dl=1') + (/[?&]dl=/.test(s) ? '' : (s.includes('?') ? '&' : '?') + 'dl=1');
  return s;
}

module.exports = { ler, lerPdf, imagemLeve, tipoDe, paginasDe, linkDireto, LIM_PAGINAS_IMG };
