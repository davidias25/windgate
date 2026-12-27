/* Arquivos de teste gerados na hora (PDF com texto, PDF escaneado, Word), sem binário no repositório. */
const X = require('xlsx');
const { createCanvas } = require('@napi-rs/canvas');

/** Monta um PDF mínimo a partir dos objetos (calcula o xref). */
function montarPdf(objs) {
  const partes = [Buffer.from('%PDF-1.4\n')], offs = [];
  let tam = partes[0].length;
  objs.forEach((o, i) => { offs.push(tam); const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o), Buffer.from('\nendobj\n')]); partes.push(b); tam += b.length; });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  partes.push(Buffer.from(xref + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${tam}\n%%EOF\n`));
  return Buffer.concat(partes);
}
const stream = (dic, conteudo) => Buffer.concat([Buffer.from(`<< ${dic} /Length ${conteudo.length} >>\nstream\n`), conteudo, Buffer.from('\nendstream')]);
function pdfTexto(paginas) {
  const n = paginas.length, objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${paginas.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  paginas.forEach((t, i) => { objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`); objs.push(stream('', Buffer.from(`BT /F1 12 Tf 72 760 Td (${t}) Tj ET`))); });
  return montarPdf(objs);
}
async function pdfEscaneado(linhas) {
  const cv = createCanvas(620, 877), ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 620, 877); ctx.fillStyle = '#000'; ctx.font = '28px sans-serif';
  linhas.forEach((l, i) => ctx.fillText(l, 50, 100 + i * 50));
  const jpg = await cv.encode('jpeg', 80);
  return montarPdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>',
    stream('/Type /XObject /Subtype /Image /Width 620 /Height 877 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', jpg),
    stream('', Buffer.from('q 595 0 0 842 0 0 cm /Im1 Do Q'))]);
}
function docx(paragrafos) {
  const z = X.CFB.utils.cfb_new();
  X.CFB.utils.cfb_add(z, '/[Content_Types].xml', Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'));
  X.CFB.utils.cfb_add(z, '/word/document.xml', Buffer.from('<w:document xmlns:w="w"><w:body>' + paragrafos.map(p => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('') + '</w:body></w:document>'));
  return Buffer.from(X.CFB.write(z, { type: 'buffer', fileType: 'zip' }));
}

module.exports = { pdfTexto, pdfEscaneado, docx, montarPdf };
