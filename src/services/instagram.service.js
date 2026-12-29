/**
 * Instagram da WindGate (@windgate.comex) pela API oficial da Meta (Instagram Login), direto do servidor:
 * directs, quem está sem resposta, resposta no direct e comentários. Sem navegador e sem login na tela.
 * INSTAGRAM_TOKEN (Render): chave gerada no app da Meta, com instagram_business_basic,
 * instagram_business_manage_messages e instagram_business_manage_comments. Ela vale 60 dias: o Hub renova
 * sozinho e guarda a renovada CIFRADA no Storage (fora do banco que as telas leem).
 * Regras da Meta: só dá para responder quem escreveu nas últimas 24 h; texto de até 1.000 bytes; detalhes só
 * das 20 mensagens mais recentes de cada conversa.
 */
const crypto = require('crypto');
const H = 3600 * 1000, DIA = 24 * H;
const base = () => String(process.env.INSTAGRAM_API || 'https://graph.instagram.com').replace(/\/+$/, '');
const versao = () => process.env.INSTAGRAM_VERSAO || 'v25.0';
const OBJETO = 'sistema/instagram.enc';
const configurado = () => !!process.env.INSTAGRAM_TOKEN;
const marca = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const semAc = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^@/, '').trim();
const ms = t => (/^\d+$/.test(String(t)) ? Number(t) * 1000 : Date.parse(String(t || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))) || 0;
const quando = t => (t ? new Date(t - 3 * H).toISOString().slice(0, 16).replace('T', ' ') : '');

/* ---------- Chave: carrega, renova e guarda cifrada ---------- */
let atual = null, carregando = null;
const cofre = () => ({ st: require('./db-store.service'), sb: require('../integrations/supabase.service') });
async function guardar() {
  const { st, sb } = cofre(), chave = st.chaveDeCifra(); if (!chave) return false;
  await sb.enviarArquivo(OBJETO, st.cifrar(JSON.stringify(atual), chave), 'application/octet-stream'); return true;
}
async function chaveAtual() {
  if (!configurado()) throw new Error('Instagram ainda não ligado ao servidor: falta INSTAGRAM_TOKEN no Render. Não abra o Instagram no navegador nem peça login: avise o Samir.');
  const envToken = String(process.env.INSTAGRAM_TOKEN).trim(), origem = marca(envToken);
  if (atual && atual.origem === origem) return atual.token;
  if (!carregando) carregando = (async () => {
    let g = null;
    try { const { st, sb } = cofre(), chave = st.chaveDeCifra(); if (chave) { const b = await sb.baixarArquivo(OBJETO); if (b && b.length) g = JSON.parse(st.decifrar(b, chave)); } } catch (e) { g = null; }
    /* Chave nova colada no Render vale mais que a guardada. */
    atual = g && g.origem === origem && g.token ? g : { token: envToken, origem, renovadaEm: null, expiraEm: null };
  })().finally(() => { carregando = null; });
  await carregando; return atual.token;
}
async function renovar(forcar) {
  if (!configurado()) return { ok: false };
  const token = await chaveAtual();
  if (!forcar && atual.renovadaEm && Date.now() - Date.parse(atual.renovadaEm) < 7 * DIA) return { ok: true, expiraEm: atual.expiraEm };
  const r = await fetch(`${base()}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.access_token) return { ok: false, erro: `renovação recusada (${r.status})` };
  atual = { token: j.access_token, origem: atual.origem, renovadaEm: new Date().toISOString(), expiraEm: new Date(Date.now() + (Number(j.expires_in) || 0) * 1000).toISOString() };
  await guardar(); return { ok: true, expiraEm: atual.expiraEm };
}

/* ---------- Chamadas ---------- */
async function api(metodo, caminho, dados) {
  const token = await chaveAtual(); let url = `${base()}/${versao()}/${caminho}`;
  const op = { method: metodo, headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(60000) };
  if (metodo === 'GET') url += '?' + new URLSearchParams(dados || {}); else { op.headers['content-type'] = 'application/json'; op.body = JSON.stringify(dados || {}); }
  const r = await fetch(url, op), j = await r.json().catch(() => null);
  if (!r.ok || (j && j.error)) {
    const e = (j && j.error) || {}, x = new Error(e.code === 190 ? 'A chave do Instagram venceu ou foi cancelada: gerar outra no app da Meta e colar em INSTAGRAM_TOKEN no Render.'
      : `Instagram respondeu ${r.status}${e.message ? ': ' + String(e.message).slice(0, 200) : ''}`);
    x.recusado = r.status < 500; throw x;
  }
  return j;
}
let eu = null;
async function conta() {
  await chaveAtual(); if (eu && eu.origem === atual.origem) return eu;
  const j = await api('GET', 'me', { fields: 'user_id,username' }), d = (j && j.data && j.data[0]) || j || {};
  eu = { id: String(d.user_id || d.id || ''), usuario: d.username || '', origem: atual.origem }; return eu;
}
const CAMPOS_MSG = 'id,created_time,from,to,message,attachments';
const minha = (m, c) => !!(m.from && (String(m.from.id) === c.id || (c.usuario && m.from.username === c.usuario)));
function resumo(cv, c) {
  const msgs = ((cv.messages && cv.messages.data) || []).slice().sort((a, b) => ms(b.created_time) - ms(a.created_time)), u = msgs[0] || {};
  const partes = (cv.participants && cv.participants.data) || [];
  const outro = partes.find(p => String(p.id) !== c.id && p.username !== c.usuario) || (u.from && !minha(u, c) ? u.from : (u.to && u.to.data && u.to.data[0])) || {};
  const t = ms(u.created_time) || ms(cv.updated_time);
  return { conversa: cv.id, pessoaId: String(outro.id || ''), usuario: outro.username || '', ultima: quando(t), horasAtras: t ? Math.round((Date.now() - t) / H * 10) / 10 : null, ultimaDe: u.from ? (minha(u, c) ? 'WindGate' : 'cliente') : '', previa: String(u.message || (u.id ? '[anexo ou reação]' : '')).slice(0, 200), _t: t };
}
async function brutas(horas, max) {
  const c = await conta(), out = [], desde = Date.now() - horas * H; let after = '';
  for (let p = 0; p < 10 && out.length < max; p++) {
    const j = await api('GET', 'me/conversations', Object.assign({ platform: 'instagram', fields: `id,updated_time,participants,messages.limit(1){${CAMPOS_MSG}}`, limit: '25' }, after ? { after } : {}));
    const d = (j && j.data) || []; out.push(...d.map(x => resumo(x, c)));
    after = j && j.paging && j.paging.next && j.paging.cursors && j.paging.cursors.after;
    if (!after || !d.length || out.every(x => x._t < desde)) break;
  }
  return out.filter(x => x._t >= desde).sort((a, b) => b._t - a._t).slice(0, max);
}
const limpo = l => l.map(x => { const y = Object.assign({}, x); delete y._t; return y; });
async function conversas(a) {
  a = a || {}; const q = semAc(a.busca), l = await brutas(Math.min(+a.horas || 72, 24 * 30), Math.min(+a.limite || 60, 200));
  return limpo(l.filter(x => !q || semAc(x.usuario + ' ' + x.previa).includes(q)));
}
async function semResposta(a) {
  a = a || {}; const l = (await brutas(Math.min(+a.horas || 72, 24 * 30), 200)).filter(x => x.ultimaDe === 'cliente');
  const pode = l.filter(x => x.horasAtras < 24).sort((x, y) => y.horasAtras - x.horasAtras), fora = l.filter(x => x.horasAtras >= 24);
  return { total: l.length, podeResponderAgora: limpo(pode).map(x => Object.assign(x, { horasRestantes: Math.round((24 - x.horasAtras) * 10) / 10 })), foraDaJanelaDe24h: limpo(fora), obs: 'Fora das 24 h a Meta não deixa o servidor responder: só o Samir ou a equipe, pelo aplicativo do Instagram.' };
}
async function achar(conv) {
  const s = String(conv || '').trim(); if (!s) return { erro: 'Informe a conversa.' };
  if (/^\d{8,}$/.test(s)) { const j = await api('GET', 'me/conversations', { platform: 'instagram', user_id: s }), d = j && j.data && j.data[0]; return d ? { id: d.id } : { erro: 'Conversa não encontrada.' }; }
  if (/^[\w.]{1,30}$/.test(s.replace(/^@/, ''))) { const u = semAc(s), l = (await brutas(24 * 30, 200)).filter(x => semAc(x.usuario) === u); if (l.length === 1) return { id: l[0].conversa }; if (s[0] === '@' || l.length) return { erro: 'Conversa não encontrada: use o id de instagram_conversas.' }; }
  return /^[\w=:+/-]{15,300}$/.test(s) ? { id: s } : { erro: 'Conversa não encontrada: use o id de instagram_conversas.' };
}
async function ler(a) {
  const k = await achar(a && a.conversa); if (k.erro) return k;
  const c = await conta(), j = await api('GET', encodeURIComponent(k.id), { fields: `id,updated_time,participants,messages.limit(20){${CAMPOS_MSG}}` });
  const r = resumo(j, c), msgs = ((j.messages && j.messages.data) || []).slice().sort((x, y) => ms(x.created_time) - ms(y.created_time));
  const ult = msgs.filter(m => m.from && !minha(m, c)).pop(), resta = ult ? 24 - (Date.now() - ms(ult.created_time)) / H : 0;
  return { conversa: k.id, pessoaId: r.pessoaId, usuario: r.usuario, podeResponder: resta > 0, horasRestantes: Math.max(0, Math.round(resta * 10) / 10),
    mensagens: msgs.map(m => { const an = ((m.attachments && m.attachments.data) || []).map(x => ({ tipo: x.image_data ? 'imagem' : x.video_data ? 'video' : 'arquivo', link: (x.image_data || x.video_data || {}).url || x.file_url || '' })); return Object.assign({ id: m.id, quando: quando(ms(m.created_time)), de: minha(m, c) ? 'WindGate' : 'cliente', texto: m.message || '' }, an.length ? { anexos: an } : {}); }) };
}

/* ---------- Respostas ---------- */
/** Texto que fala de dinheiro ou condição: só com o ok do Samir. */
const falaDeDinheiro = t => /r\$|us\$|u\$s|usd|\d\s*(mil\b|reais|real\b|d[oó]lar|%)|\d{1,3}(\.\d{3})+|\d,\d{2}\b|desconto|parcel|à vista|a vista|entrada de|sinal de/i.test(String(t || ''));
const enviados = [], ultimos = new Map(), LIMITE_HORA = 60;
function travar(chave) {
  const n = Date.now(); while (enviados.length && n - enviados[0] > H) enviados.shift();
  if (enviados.length >= LIMITE_HORA) return `Limite de ${LIMITE_HORA} respostas por hora atingido (proteção da conta).`;
  if (ultimos.has(chave) && n - ultimos.get(chave) < DIA) return 'Essa mesma resposta já foi enviada; não repeti.';
  enviados.push(n); ultimos.set(chave, n); if (ultimos.size > 500) ultimos.delete(ultimos.keys().next().value); return '';
}
function conferirTexto(t) { return !t ? 'Informe o texto.' : Buffer.byteLength(t, 'utf8') > 1000 ? 'Texto longo demais para o Instagram (máximo de 1.000 bytes): encurte.' : ''; }
async function mandar(chave, fn) { const e = travar(chave); if (e) return { erro: e }; try { return await fn(); } catch (x) { if (x.recusado) ultimos.delete(chave); throw x; } }
async function responder(a) {
  const texto = String(a.texto || '').trim(), e = conferirTexto(texto); if (e) return { erro: e };
  const cv = await ler(a); if (cv.erro) return cv;
  if (!cv.pessoaId) return { erro: 'Não identifiquei a pessoa dessa conversa; nada foi enviado.' };
  if (!cv.podeResponder) return { erro: 'Passou das 24 h desde a última mensagem da pessoa: a Meta não deixa responder pelo servidor. Só pelo aplicativo do Instagram.' };
  return mandar(cv.conversa + '|' + texto, async () => { const c = await conta(), r = await api('POST', `${c.id}/messages`, { recipient: { id: cv.pessoaId }, message: { text: texto } }); return { ok: true, usuario: cv.usuario, id: (r && r.message_id) || '' }; });
}
async function comentarios(a) {
  a = a || {}; const c = await conta(), dias = Math.min(+a.dias || 7, 60), desde = Date.now() - dias * DIA;
  const m = await api('GET', 'me/media', { fields: 'id,caption,permalink,timestamp,comments_count', limit: String(Math.min(+a.posts || 15, 40)) }), out = [];
  for (const p of ((m && m.data) || []).filter(x => x.comments_count !== 0)) {
    const j = await api('GET', `${p.id}/comments`, { fields: 'id,text,timestamp,username,from,replies{username,text,timestamp}', limit: '50' });
    ((j && j.data) || []).forEach(x => { const u = x.username || (x.from && x.from.username) || '', t = ms(x.timestamp), rs = (x.replies && x.replies.data) || []; if (u === c.usuario || t < desde) return;
      const resp = rs.some(y => y.username === c.usuario); if (resp && !a.incluirRespondidos) return;
      out.push({ comentario: x.id, usuario: u, texto: x.text || '', quando: quando(t), respondido: resp, post: String(p.caption || '').slice(0, 80), link: p.permalink, _t: t }); });
  }
  return limpo(out.sort((x, y) => y._t - x._t));
}
async function responderComentario(a) {
  const texto = String(a.texto || '').trim(), e = conferirTexto(texto), id = String(a.comentario || ''); if (e) return { erro: e };
  if (!/^\d{5,}$/.test(id)) return { erro: 'Informe o id do comentário (instagram_comentarios).' };
  return mandar(id + '|' + (a.noDirect ? 'd' : 'p'), async () => { const c = await conta();
    const r = a.noDirect ? await api('POST', `${c.id}/messages`, { recipient: { comment_id: id }, message: { text: texto } }) : await api('POST', `${id}/replies`, { message: texto });
    return { ok: true, onde: a.noDirect ? 'direct' : 'comentário', id: (r && (r.message_id || r.id)) || '' }; });
}
async function status() {
  if (!configurado()) return { ok: false, ligado: false, aviso: 'Instagram ainda não ligado ao servidor: falta INSTAGRAM_TOKEN no Render.' };
  try { const c = await conta(), l = await brutas(24 * 7, 25); return { ok: true, ligado: true, conta: '@' + c.usuario, ultimaMensagem: l[0] ? l[0].ultima : null, chaveRenovadaEm: atual.renovadaEm, chaveVenceEm: atual.expiraEm }; }
  catch (e) { return { ok: false, ligado: true, aviso: e.message }; }
}
module.exports = { configurado, status, conversas, semResposta, ler, responder, comentarios, responderComentario, renovar, falaDeDinheiro };
