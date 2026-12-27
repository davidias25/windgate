/**
 * Transcrição de áudio (e do som de vídeo) do WhatsApp e de arquivos.
 *
 * Usa o Whisper da Groq (GROQ_API_KEY, whisper-large-v3-turbo) ou, sem ela,
 * o da OpenAI (OPENAI_API_KEY, gpt-4o-mini-transcribe). As duas APIs têm o
 * mesmo formato. O resultado fica em cache por arquivo, para não pagar duas
 * vezes o mesmo áudio.
 */
const crypto = require('crypto');

const VOCABULARIO = 'WindGate, SF Trading, JeT, importação, contêiner, PTAX, DUIMP, DI, BL, invoice, proforma, FOB, CIF, Pecém, Mucuripe, despachante, câmbio, Hub.';
const LIM_BYTES = 25 * 1024 * 1024;
const cache = new Map();

function provedor() {
  if (process.env.GROQ_API_KEY) return { nome: 'groq', url: 'https://api.groq.com/openai/v1/audio/transcriptions', chave: process.env.GROQ_API_KEY, modelo: process.env.TRANSCRICAO_MODELO || 'whisper-large-v3-turbo', formato: 'verbose_json' };
  if (process.env.OPENAI_API_KEY) return { nome: 'openai', url: 'https://api.openai.com/v1/audio/transcriptions', chave: process.env.OPENAI_API_KEY, modelo: process.env.TRANSCRICAO_MODELO || 'gpt-4o-mini-transcribe', formato: 'json' };
  return null;
}
const configurado = () => !!provedor();

function extensao(mime, nome) {
  const n = String(nome || '').toLowerCase().match(/\.(ogg|oga|opus|mp3|m4a|mp4|wav|webm|mpeg|mpga|flac|aac|amr|3gp|mov)$/);
  if (n) return n[1] === 'oga' || n[1] === 'opus' ? 'ogg' : n[1];
  const m = String(mime || '').toLowerCase();
  if (/ogg|opus/.test(m)) return 'ogg';
  if (/mpeg|mp3/.test(m)) return 'mp3';
  if (/mp4|m4a|aac/.test(m)) return /video/.test(m) ? 'mp4' : 'm4a';
  if (/wav/.test(m)) return 'wav';
  if (/webm/.test(m)) return 'webm';
  if (/quicktime/.test(m)) return 'mov';
  return 'ogg'; // áudio do WhatsApp
}

/** { texto, idioma, duracaoSeg, provedor } ou { erro }. */
async function transcrever(buf, o = {}, fetcher) {
  const p = provedor();
  if (!p) return { erro: 'Transcrição de áudio desligada: falta a chave GROQ_API_KEY (ou OPENAI_API_KEY) no Render.' };
  if (!buf || !buf.length) return { erro: 'Áudio vazio.' };
  if (buf.length > LIM_BYTES) return { erro: 'Áudio/vídeo acima de 25 MB: grande demais para transcrever.' };
  const ext = extensao(o.mime, o.nome);
  if (['amr', '3gp', 'mov', 'aac'].includes(ext)) return { erro: `Formato ${ext} não é aceito na transcrição.` };
  const chave = crypto.createHash('sha1').update(buf).digest('hex');
  if (cache.has(chave)) return Object.assign({ cache: true }, cache.get(chave));
  const fd = new FormData();
  const tipo = ext === 'mp4' ? 'video/mp4' : ext === 'webm' ? 'audio/webm' : ext === 'm4a' ? 'audio/mp4' : ext === 'mp3' ? 'audio/mpeg' : ext === 'wav' ? 'audio/wav' : ext === 'flac' ? 'audio/flac' : 'audio/ogg';
  fd.append('file', new Blob([buf], { type: tipo }), 'audio.' + ext);
  fd.append('model', p.modelo);
  fd.append('response_format', p.formato);
  fd.append('prompt', o.prompt || VOCABULARIO);
  if (o.idioma) fd.append('language', o.idioma);
  const f = fetcher || fetch;
  let r;
  try { r = await f(process.env.TRANSCRICAO_URL || p.url, { method: 'POST', headers: { authorization: 'Bearer ' + p.chave }, body: fd }); }
  catch (e) { return { erro: 'Não consegui falar com o serviço de transcrição (' + ((e && e.message) || e) + ').' }; }
  let j = {}; try { j = await r.json(); } catch (e) { /* corpo vazio */ }
  if (!r.ok) {
    const msg = (j.error && (j.error.message || j.error)) || r.status;
    return { erro: r.status === 401 ? 'Chave da transcrição inválida no Render (' + p.nome + ').' : r.status === 429 ? 'Limite do serviço de transcrição atingido; tente daqui a pouco.' : 'Transcrição falhou: ' + msg };
  }
  const out = { texto: String(j.text || '').trim(), idioma: j.language || '', duracaoSeg: j.duration ? Math.round(j.duration) : undefined, provedor: p.nome };
  if (!out.texto) out.aviso = 'Áudio sem fala reconhecível.';
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  cache.set(chave, out);
  return out;
}

module.exports = { transcrever, configurado, provedor, extensao };
