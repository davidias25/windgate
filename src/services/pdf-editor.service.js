/**
 * Editor de PDF para o conector do Claude (pdf-lib, sem serviço externo).
 *
 * montar(arquivos, operacoes) junta PDFs e fotos (cada foto vira uma página A4)
 * e aplica as operações na ordem:
 *   manter / remover / reordenar / girar   — páginas
 *   texto / cobrir / imagem                — escrever, tapar (para trocar um texto) e pôr foto, assinatura ou logo
 *   marca_dagua / numerar                  — carimbo em diagonal e "1 / N" no rodapé
 *   preencher                              — campos de formulário (e travar); faça antes de mexer nas páginas
 * Posições em milímetros a partir do canto de CIMA à esquerda da página.
 */
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');
const { paginasDe, tipoDe } = require('./leitor-arquivos.service');

const MM = 72 / 25.4;
const A4 = [595.28, 841.89];

function cor(hex, padrao) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return padrao || rgb(0, 0, 0);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Foto em JPEG/PNG que o pdf-lib aceita (webp, gif etc. passam pelo canvas). */
async function imagemParaPdf(doc, buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return doc.embedJpg(buf);
  if (buf[0] === 0x89 && buf[1] === 0x50) return doc.embedPng(buf);
  const { loadImage, createCanvas } = require('@napi-rs/canvas');
  const img = await loadImage(buf);
  const f = Math.min(1, 3000 / Math.max(img.width, img.height));
  const cv = createCanvas(Math.round(img.width * f), Math.round(img.height * f)), ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
  return doc.embedJpg(await cv.encode('jpeg', 90));
}

/** Texto só com caracteres que a fonte padrão escreve (acentos do português passam). */
function textoSeguro(fonte, t) {
  return Array.from(String(t == null ? '' : t)).map(ch => { if (ch === '\n') return ch; try { fonte.encodeText(ch); return ch; } catch (e) { return '?'; } }).join('');
}

function quebrar(fonte, tam, texto, larguraPt) {
  const linhas = [];
  String(texto).split('\n').forEach(par => {
    if (!larguraPt) { linhas.push(par); return; }
    let atual = '';
    par.split(/(\s+)/).forEach(p => {
      const tentativa = atual + p;
      if (atual && fonte.widthOfTextAtSize(tentativa.trimEnd(), tam) > larguraPt) { linhas.push(atual.trimEnd()); atual = p.trimStart(); }
      else atual = tentativa;
    });
    linhas.push(atual.trimEnd());
  });
  return linhas;
}

/** Junta os arquivos ({ buffer, nome, mime }) num PDF só. */
async function juntar(arquivos) {
  /* Um PDF só: abre ele mesmo, para manter os campos de formulário. */
  if (arquivos.length === 1 && tipoDe(arquivos[0].nome, arquivos[0].mime, arquivos[0].buffer) === 'pdf') {
    try { return await PDFDocument.load(arquivos[0].buffer, { ignoreEncryption: true }); }
    catch (e) { throw new Error(`Não consegui abrir o PDF ${arquivos[0].nome || ''} (${(e && e.message) || e}).`); }
  }
  const doc = await PDFDocument.create();
  for (const a of arquivos) {
    const tipo = tipoDe(a.nome, a.mime, a.buffer);
    if (tipo === 'pdf') {
      let src;
      try { src = await PDFDocument.load(a.buffer, { ignoreEncryption: true }); }
      catch (e) { throw new Error(`Não consegui abrir o PDF ${a.nome || ''} (${(e && e.message) || e}).`); }
      (await doc.copyPages(src, src.getPageIndices())).forEach(p => doc.addPage(p));
    } else if (tipo === 'imagem') {
      const img = await imagemParaPdf(doc, a.buffer);
      const deitada = img.width > img.height, [W, H] = deitada ? [A4[1], A4[0]] : A4, mg = 10 * MM;
      const f = Math.min((W - 2 * mg) / img.width, (H - 2 * mg) / img.height);
      const pg = doc.addPage([W, H]);
      pg.drawImage(img, { x: (W - img.width * f) / 2, y: (H - img.height * f) / 2, width: img.width * f, height: img.height * f });
    } else throw new Error(`${a.nome || 'Arquivo'}: só junto PDF e foto (JPG, PNG, WEBP).`);
  }
  if (!doc.getPageCount()) throw new Error('Nenhuma página para montar.');
  return doc;
}

async function copiarPaginas(doc, indices) {
  const novo = await PDFDocument.create();
  (await novo.copyPages(doc, indices)).forEach(p => novo.addPage(p));
  return novo;
}

/**
 * Aplica as operações. imagens: função (fonte) => Promise<Buffer> para a operação "imagem".
 * Devolve { doc, feito: [descrições] }.
 */
async function aplicar(doc, operacoes, imagens) {
  const feito = [];
  const fonte = await doc.embedFont(StandardFonts.Helvetica), negrito = await doc.embedFont(StandardFonts.HelveticaBold);
  const pags = spec => { const t = doc.getPageCount(); const l = spec == null || spec === '' || spec === 'todas' ? paginasDe('', t) : paginasDe(String(spec), t); if (!l.length) throw new Error(`Página(s) "${spec}" fora do documento (tem ${t}).`); return l; };
  for (const [i, op] of (operacoes || []).entries()) {
    const acao = String(op && op.acao || '').toLowerCase(), n = `#${i + 1} ${acao}`;
    if (acao === 'manter') { const l = pags(op.paginas); doc = await copiarPaginas(doc, l.map(p => p - 1)); feito.push(`${n}: ficou com as páginas ${l.join(', ')}`); }
    else if (acao === 'remover') { const fora = new Set(pags(op.paginas)); const resto = doc.getPageIndices().filter(x => !fora.has(x + 1)); if (!resto.length) throw new Error(`${n}: não dá para remover todas as páginas.`); doc = await copiarPaginas(doc, resto); feito.push(`${n}: removidas ${[...fora].join(', ')}`); }
    else if (acao === 'reordenar') { const ordem = String(op.ordem || '').split(',').map(s => parseInt(s, 10)).filter(Boolean); const t = doc.getPageCount(); if (ordem.some(p => p < 1 || p > t)) throw new Error(`${n}: ordem com página fora de 1..${t}.`); doc = await copiarPaginas(doc, ordem.map(p => p - 1)); feito.push(`${n}: nova ordem ${ordem.join(', ')}`); }
    else if (acao === 'girar') { const g = [90, 180, 270, -90].includes(+op.graus) ? +op.graus : 90; pags(op.paginas).forEach(p => { const pg = doc.getPage(p - 1); pg.setRotation(degrees(((pg.getRotation().angle || 0) + g + 360) % 360)); }); feito.push(`${n}: ${g}°`); }
    else if (acao === 'texto' || acao === 'cobrir') {
      pags(op.pagina != null ? op.pagina : op.paginas).forEach(p => {
        const pg = doc.getPage(p - 1), { height: H } = pg.getSize(), x = (+op.x || 0) * MM, yTopo = (+op.y || 0) * MM;
        if (acao === 'cobrir') { const w = (+op.largura || 0) * MM, h = (+op.altura || 0) * MM; if (!w || !h) throw new Error(`${n}: informe largura e altura (mm).`); pg.drawRectangle({ x, y: H - yTopo - h, width: w, height: h, color: cor(op.cor, rgb(1, 1, 1)) }); return; }
        const f = op.negrito ? negrito : fonte, tam = Math.min(Math.max(+op.tamanho || 10, 4), 96);
        const linhas = quebrar(f, tam, textoSeguro(f, op.texto), op.largura ? op.largura * MM : 0);
        linhas.forEach((l, k) => pg.drawText(l, { x, y: H - yTopo - tam - k * tam * 1.2, size: tam, font: f, color: cor(op.cor) }));
      });
      feito.push(acao === 'cobrir' ? `${n}: área tapada` : `${n}: "${String(op.texto || '').slice(0, 40)}"`);
    }
    else if (acao === 'imagem') {
      if (!op.fonte) throw new Error(`${n}: informe a fonte da imagem (link, documento, WhatsApp, e-mail ou arquivo).`);
      const img = await imagemParaPdf(doc, await imagens(op.fonte));
      const w = (+op.largura || 40) * MM, h = op.altura ? op.altura * MM : w * img.height / img.width;
      pags(op.pagina != null ? op.pagina : op.paginas).forEach(p => { const pg = doc.getPage(p - 1), { height: H } = pg.getSize(); pg.drawImage(img, { x: (+op.x || 0) * MM, y: H - (+op.y || 0) * MM - h, width: w, height: h, opacity: op.opacidade != null ? +op.opacidade : 1 }); });
      feito.push(`${n}: imagem ${Math.round(w / MM)}x${Math.round(h / MM)} mm`);
    }
    else if (acao === 'marca_dagua') {
      const t = textoSeguro(negrito, op.texto || 'CÓPIA');
      pags(op.paginas).forEach(p => { const pg = doc.getPage(p - 1), { width: W, height: H } = pg.getSize(); const tam = Math.min(+op.tamanho || 60, 200), lg = negrito.widthOfTextAtSize(t, tam), ang = Math.atan2(H, W);
        pg.drawText(t, { x: W / 2 - Math.cos(ang) * lg / 2, y: H / 2 - Math.sin(ang) * lg / 2, size: tam, font: negrito, color: cor(op.cor, rgb(0.8, 0.1, 0.1)), opacity: op.opacidade != null ? +op.opacidade : 0.18, rotate: degrees(ang * 180 / Math.PI) }); });
      feito.push(`${n}: "${t}"`);
    }
    else if (acao === 'numerar') {
      const t = doc.getPageCount(), tam = +op.tamanho || 9;
      pags(op.paginas).forEach(p => { const pg = doc.getPage(p - 1), { width: W } = pg.getSize(), s = `${p} / ${t}`; pg.drawText(s, { x: W / 2 - fonte.widthOfTextAtSize(s, tam) / 2, y: 8 * MM, size: tam, font: fonte, color: rgb(0.35, 0.35, 0.35) }); });
      feito.push(`${n}: páginas numeradas`);
    }
    else if (acao === 'preencher') {
      let form; try { form = doc.getForm(); } catch (e) { throw new Error(`${n}: o PDF não tem formulário.`); }
      const campos = op.campos || {}, nomes = form.getFields().map(c => c.getName()), faltou = [];
      Object.entries(campos).forEach(([k, v]) => {
        const c = form.getFields().find(x => x.getName() === k) || form.getFields().find(x => x.getName().toLowerCase() === String(k).toLowerCase());
        if (!c) { faltou.push(k); return; }
        const tipo = c.constructor.name;
        if (/CheckBox/.test(tipo)) (v === true || /^(sim|s|x|true|1)$/i.test(String(v))) ? c.check() : c.uncheck();
        else if (/Dropdown|OptionList|RadioGroup/.test(tipo)) c.select(String(v));
        else if (/TextField/.test(tipo)) c.setText(String(v));
      });
      if (faltou.length) throw new Error(`${n}: campos que não existem: ${faltou.join(', ')}. Campos do PDF: ${nomes.join(', ') || 'nenhum'}.`);
      if (op.travar) form.flatten();
      feito.push(`${n}: ${Object.keys(campos).length} campo(s)${op.travar ? ' e travado' : ''}`);
    }
    else throw new Error(`Operação desconhecida: "${op && op.acao}". Use manter, remover, reordenar, girar, texto, cobrir, imagem, marca_dagua, numerar ou preencher.`);
  }
  return { doc, feito };
}

/** Campos de formulário e tamanho das páginas, para o Claude saber onde escrever. */
function descrever(doc) {
  const pags = doc.getPages().map((p, i) => { const { width, height } = p.getSize(); return { pagina: i + 1, larguraMm: Math.round(width / MM), alturaMm: Math.round(height / MM), giro: p.getRotation().angle || 0 }; });
  let campos = [];
  try { campos = doc.getForm().getFields().map(c => ({ nome: c.getName(), tipo: c.constructor.name.replace(/^PDF/, '') })); } catch (e) { /* sem formulário */ }
  const iguais = pags.every(p => p.larguraMm === pags[0].larguraMm && p.alturaMm === pags[0].alturaMm);
  return { paginas: pags.length, tamanho: iguais ? `${pags[0].larguraMm} x ${pags[0].alturaMm} mm` : pags, campos };
}

async function montar(arquivos, operacoes, imagens) {
  const base = await juntar(arquivos);
  const { doc, feito } = await aplicar(base, operacoes, imagens || (async () => { throw new Error('Imagem sem fonte.'); }));
  const bytes = Buffer.from(await doc.save());
  return { buffer: bytes, feito, info: descrever(doc) };
}

async function info(buf) { return descrever(await PDFDocument.load(buf, { ignoreEncryption: true })); }

module.exports = { montar, juntar, aplicar, info, descrever, MM };
