/**
 * WhatsApp do Samir (Evolution API, no servidor de automação) para o conector do Claude:
 * conversas recentes, mensagens de uma conversa, anexos, o que está sem resposta e envio aprovado.
 * Dois jeitos de ligar (variáveis no Render):
 *  - pelo n8n (recomendado): EVOLUTION_URL = endereço do webhook "evo" do n8n (…/webhook/evo). O Hub entra
 *    com a própria chave de serviço (WINDGATE_CLAUDE_TOKEN) e o n8n usa a credencial do Evolution que já tem;
 *  - direto no Evolution: EVOLUTION_KEY (+ EVOLUTION_URL, padrão o servidor da MustHost).
 * EVOLUTION_INSTANCIA (padrão "samir"). Envio: só texto e arquivo, para UMA conversa por vez, com destinatário exato e
 * aprovação exigida pela ferramenta whatsapp_enviar; o webhook do n8n precisa liberar /message/sendText e /message/sendMedia.
 */
const URL_PADRAO = 'https://whatsapp.187-108-193-146.sslip.io';
const base = () => String(process.env.EVOLUTION_URL || URL_PADRAO).replace(/\/+$/, '');
const inst = () => process.env.EVOLUTION_INSTANCIA || 'samir';
const viaN8n = () => /\/webhook(-test)?\//.test(base());
const configurado = () => viaN8n() ? !!process.env.WINDGATE_CLAUDE_TOKEN : !!process.env.EVOLUTION_KEY;
const H = 3600 * 1000, APAGAR = '/chat/deleteMessageForEveryone';

async function api(caminho, corpo, ms, metodo) {
  metodo = metodo || 'POST';
  if (!configurado()) throw new Error(viaN8n() ? 'WhatsApp não configurado: falta WINDGATE_CLAUDE_TOKEN no Render.' : 'WhatsApp não configurado: falta EVOLUTION_KEY no Render.');
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms || 120000);
  try {
    const r = viaN8n()
      ? await fetch(base(), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.WINDGATE_CLAUDE_TOKEN }, body: JSON.stringify(Object.assign({ caminho, instancia: inst(), corpo: corpo || {} }, metodo === 'POST' ? {} : { metodo })), signal: ctl.signal })
      : await fetch(`${base()}${caminho}/${inst()}`, { method: metodo, headers: { 'content-type': 'application/json', apikey: process.env.EVOLUTION_KEY }, body: JSON.stringify(corpo || {}), signal: ctl.signal });
    const j = await r.json().catch(() => null);
    if (r.status === 403 && /^\/message\//.test(caminho)) throw new Error('O envio de WhatsApp pelo servidor ainda não foi liberado na ponte do n8n. NÃO abra o WhatsApp Web: mostre o texto pronto ao Samir e avise que falta liberar o envio.');
    if (r.status === 403 && caminho === APAGAR) throw new Error('O "apagar para todos" ainda não foi liberado na ponte do n8n; a mensagem continua na conversa. NÃO abra o WhatsApp Web: avise o Samir, que pode apagar pelo celular dele.');
    if (!r.ok) throw new Error(`WhatsApp respondeu ${r.status}${j && j.message ? ': ' + JSON.stringify(j.message).slice(0, 200) : ''}`);
    return j;
  } finally { clearTimeout(t); }
}
const lista = j => (Array.isArray(j) ? j : (j && (j.records || (j.messages && j.messages.records))) || []);
const digitos = s => String(s || '').replace(/\D/g, '');
const semAc = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const quando = ts => new Date((Number(ts) - 3 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');
const EQUIPE = ['davi', 'ivina', 'ivna', 'matheus', 'pedro', 'felipe', 'valdir', 'oneide'];

/** Texto de uma mensagem e, se tiver, o anexo. */
function conteudo(x) {
  const m = x.message || {};
  const doc = m.documentMessage || (m.documentWithCaptionMessage && m.documentWithCaptionMessage.message && m.documentWithCaptionMessage.message.documentMessage);
  const t = m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) || (m.imageMessage && m.imageMessage.caption) || (doc && doc.caption) || (m.videoMessage && m.videoMessage.caption) || '';
  const anexo = m.imageMessage ? { tipo: 'imagem' } : doc ? { tipo: 'documento', nome: doc.fileName || '', mime: doc.mimetype || '' } : m.audioMessage ? { tipo: 'audio', segundos: +m.audioMessage.seconds || undefined } : m.videoMessage ? { tipo: 'video' } : null;
  return { texto: String(t).replace(/\s+/g, ' ').trim(), anexo };
}
/** Quem é a conversa: grupo, cliente do CRM, equipe, fornecedor (número estrangeiro) ou outro. */
const GRUPO_WG = /windgate|wind gate|sf trading|\bjet\b|duna|agil|despach|mesa de cambio|nicolau|claver|mirae|\bnsl\b|salco|cbs|gn digital/;
function classificar(c, db) {
  const jid = String(c.remoteJid || ''), nome = c.pushName || c.name || '', n = semAc(nome);
  if (jid.endsWith('@g.us')) {
    if (/\bop ?\d/.test(n)) return 'grupo de operação';
    if (GRUPO_WG.test(n) || (/equipe|financeiro/.test(n) && !/villa|odara|arena|familia/.test(n))) return 'grupo da equipe';
    return 'grupo';
  }
  const fone = digitos(jid.split('@')[0]), ehFone = jid.endsWith('@s.whatsapp.net');
  const crm = (db.crm || []).filter(Boolean);
  if (ehFone && crm.some(x => digitos(x.fone).length >= 8 && fone.endsWith(digitos(x.fone).slice(-8)))) return 'cliente';
  if (EQUIPE.some(p => n.split(/\s+/)[0] === p)) return 'equipe';
  /* Contato com id novo do WhatsApp (@lid, sem número): reconhece o cliente pelo nome completo do CRM. */
  if (n.split(/\s+/).length >= 2 && crm.some(x => [x.nome, x.empresa].some(v => { const m = semAc(v); return m.split(/\s+/).length >= 2 && (m === n || n.includes(m) || m.includes(n)); }))) return 'cliente';
  if (ehFone && fone && !fone.startsWith('55')) return 'fornecedor';
  return 'outro';
}
const chatsBrutos = async () => lista(await api('/chat/findChats', {}, 180000)).filter(c => c && c.remoteJid && !/broadcast|newsletter|status@/.test(c.remoteJid));
/**
 * Saúde da conexão: quando foi a última mensagem RECEBIDA. Em 10–11/12/2026 a conexão do servidor ficou
 * "meio morta" (enviava, mas não recebia) e o radar e o Claude leram um WhatsApp parado no meio-dia anterior
 * como se não houvesse nada novo. Sem receber há 2 h+ das 9h às 22h (ou 6 h+ fora disso) = dados desatualizados.
 */
function saudeDe(cs, agora) {
  agora = agora || Date.now();
  let rec = 0, env = 0;
  cs.forEach(c => { const lm = c.lastMessage || {}, ts = Number(lm.messageTimestamp || 0) * 1000; if (!lm.key || !ts) return; if (lm.key.fromMe) env = Math.max(env, ts); else rec = Math.max(rec, ts); });
  const horas = rec ? Math.round((agora - rec) / H * 10) / 10 : null, horaLocal = new Date(agora - 3 * H).getUTCHours();
  const limite = horaLocal >= 9 && horaLocal < 22 ? 2 : 6;
  const atrasado = !rec || horas >= limite;
  return { ok: !atrasado, ultimaRecebida: rec ? quando(rec / 1000) : null, horasSemReceber: horas, ultimaEnviada: env ? quando(env / 1000) : null,
    aviso: atrasado ? `⚠️ O WhatsApp do servidor não recebe mensagens desde ${rec ? quando(rec / 1000) : '(nenhuma)'} (${horas != null ? horas + ' h' : 'sem registro'}). Tudo o que chegou depois NÃO aparece aqui: não trate a falta de mensagens como falta de pendências. Avise o Samir no início da resposta que o WhatsApp do servidor precisa ser reconectado (Claude: "reconectar WhatsApp").` : '' };
}
async function saude() { return saudeDe(await chatsBrutos()); }
async function conversas(db, a, brutos) {
  a = a || {};
  const horas = Math.min(+a.horas || 48, 24 * 14), desde = Date.now() - horas * H, q = semAc(a.busca);
  const cs = brutos || await chatsBrutos();
  return cs.map(c => {
    const lm = c.lastMessage || {}, ts = Number(lm.messageTimestamp || 0) * 1000;
    return { conversa: c.remoteJid, nome: c.pushName || c.name || c.remoteJid.split('@')[0], tipo: classificar(c, db), ultima: ts ? quando(ts / 1000) : '', horasAtras: ts ? Math.round((Date.now() - ts) / H * 10) / 10 : null,
      ultimaDe: lm.key ? (lm.key.fromMe ? 'Samir' : (lm.pushName || 'o outro lado')) : '', previa: lm.message ? conteudo(lm).texto.slice(0, 160) : '', naoLidas: c.unreadCount || 0, _ts: ts };
  }).filter(c => c._ts >= desde && (!a.tipo || c.tipo === a.tipo || (a.tipo === 'grupo' && /grupo/.test(c.tipo))) && (!q || semAc(c.nome + ' ' + c.previa).includes(q)))
    .sort((x, y) => y._ts - x._ts).slice(0, Math.min(+a.limite || 60, 200)).map(c => { delete c._ts; return c; });
}
async function acharConversa(a) {
  if (/@/.test(String(a.conversa || ''))) return { jid: a.conversa, nome: a.conversa };
  const q = semAc(a.conversa);
  const cs = lista(await api('/chat/findChats', {}, 180000)).filter(c => c && semAc(c.pushName || c.name || '').includes(q));
  if (!cs.length) return null;
  cs.sort((x, y) => Number((y.lastMessage || {}).messageTimestamp || 0) - Number((x.lastMessage || {}).messageTimestamp || 0));
  return { jid: cs[0].remoteJid, nome: cs[0].pushName || cs[0].name, outras: cs.slice(1, 5).map(c => c.pushName || c.name) };
}
/** A mesma mensagem às vezes é gravada mais de uma vez (reentrega depois de reconectar): fica uma só. */
function semRepetir(recs) {
  const ids = new Set(), iguais = new Set();
  return recs.filter(x => {
    if (x.key.id && ids.has(x.key.id)) return false;
    ids.add(x.key.id);
    const m = x.message || {}, midia = m.audioMessage || m.imageMessage || m.videoMessage || m.documentMessage || null;
    const sha = midia && midia.fileSha256 ? JSON.stringify(midia.fileSha256) : '', marca = sha || (midia ? '' : conteudo(x).texto);
    if (!marca) return true;
    const ch = [x.messageTimestamp, !!x.key.fromMe, x.key.participant || '', marca].join('|');
    if (iguais.has(ch)) return false;
    iguais.add(ch); return true;
  });
}
async function ler(a) {
  a = a || {};
  const c = await acharConversa(a); if (!c) return { erro: 'Conversa não encontrada: passe o nome do contato/grupo ou o id (…@s.whatsapp.net / …@g.us).' };
  const recs = lista(await api('/chat/findMessages', { where: { key: { remoteJid: c.jid } }, page: 1, offset: Math.min(+a.limite || 40, 150) }));
  const msgs = semRepetir(recs.filter(x => x && x.key)).sort((x, y) => Number(x.messageTimestamp) - Number(y.messageTimestamp)).map(x => {
    const k = x.key.deleted ? { texto: '[mensagem apagada para todos]', anexo: null } : conteudo(x);
    return { id: x.key.id, quando: quando(x.messageTimestamp), de: x.key.fromMe ? 'Samir' : (x.pushName || 'o outro lado'), texto: k.texto, anexo: k.anexo };
  }).filter(m => m.texto || m.anexo);
  return { conversa: c.jid, nome: c.nome, outrasComEsseNome: c.outras || [], mensagens: msgs, dica: 'Para abrir um anexo: whatsapp_anexo com a conversa e o id da mensagem.' };
}
/** Baixa um anexo: { mime, nome, buffer }. */
async function anexo(a) {
  const c = await acharConversa(a || {}); if (!c) return { erro: 'Conversa não encontrada.' };
  const j = await api('/chat/getBase64FromMediaMessage', { message: { key: { id: a.id, remoteJid: c.jid } }, convertToMp4: false });
  if (!j || !j.base64) return { erro: 'Não consegui baixar o anexo (mensagem antiga ou mídia apagada do celular).' };
  return { mime: String(j.mimetype || '').split(';')[0], nome: j.fileName || '', buffer: Buffer.from(j.base64, 'base64') };
}
/** Destinatário exato para envio: id/telefone, ou nome que bate com UMA conversa só. Na dúvida, não envia. */
async function destinatario(conversa) {
  const c = String(conversa || '').trim();
  if (/^[\d-]+@(s\.whatsapp\.net|g\.us|lid)$/.test(c)) return { jid: c, nome: c };
  if (/@/.test(c)) return { erro: 'Id de conversa inválido.' };
  if (/^\+?[\d\s().-]{10,20}$/.test(c)) { const d = digitos(c); return d.length >= 11 ? { jid: d, nome: '+' + d } : { erro: 'Telefone sem o código do país: use, por exemplo, 5585999999999.' }; }
  const q = semAc(c); if (q.length < 3) return { erro: 'Informe a conversa (nome completo, telefone com país ou id).' };
  const todos = (await chatsBrutos()).map(x => ({ jid: x.remoteJid, nome: x.pushName || x.name || '' }));
  const exatos = todos.filter(x => semAc(x.nome) === q), achou = exatos.length ? exatos : todos.filter(x => semAc(x.nome).includes(q));
  if (!achou.length) return { erro: 'Conversa não encontrada: use o id de whatsapp_conversas ou o telefone com o código do país.' };
  if (achou.length > 1) return { erro: 'Mais de uma conversa com esse nome; nada foi enviado. Escolha o id: ' + achou.slice(0, 8).map(x => `${x.nome} = ${x.jid}`).join('; ') };
  return achou[0];
}
const LIMITE_HORA = 30, enviados = [], ultimos = new Map();
/** Envia texto e/ou um arquivo ({ buffer, nome, mime }) para uma conversa. */
async function enviar(a) {
  const texto = String(a.texto || '').trim(); if (!texto && !a.arquivo) return { erro: 'Informe o texto ou o arquivo.' };
  if (texto.length > 4000) return { erro: 'Texto acima de 4.000 caracteres: divida.' };
  const d = await destinatario(a.conversa); if (d.erro) return d;
  const agora = Date.now(); while (enviados.length && agora - enviados[0] > H) enviados.shift();
  if (enviados.length >= LIMITE_HORA) return { erro: `Limite de ${LIMITE_HORA} mensagens por hora atingido (proteção contra bloqueio do número).` };
  const chave = d.jid + '|' + texto + '|' + (a.arquivo ? a.arquivo.nome : '');
  if (ultimos.has(chave) && agora - ultimos.get(chave) < 10 * 60 * 1000) return { erro: 'Essa mesma mensagem já foi para essa conversa há menos de 10 minutos; não reenviei. Confira com whatsapp_ler.' };
  /* Marca antes de chamar: se a resposta se perder, uma nova tentativa não duplica a mensagem. */
  enviados.push(agora); ultimos.set(chave, agora); if (ultimos.size > 500) ultimos.delete(ultimos.keys().next().value);
  let r;
  try {
    if (a.arquivo) { const m = a.arquivo.mime || 'application/octet-stream'; r = await api('/message/sendMedia', { number: d.jid, mediatype: /^image\//.test(m) ? 'image' : /^video\//.test(m) ? 'video' : 'document', mimetype: m, fileName: a.arquivo.nome, caption: texto, media: a.arquivo.buffer.toString('base64') }); }
    else r = await api('/message/sendText', { number: d.jid, text: texto, delay: 1200 });
  } catch (e) { if (/ainda não foi liberado|respondeu 4|não configurado/.test(e.message)) ultimos.delete(chave); throw e; }
  return { ok: true, conversa: d.jid, nome: d.nome, id: r && r.key && r.key.id || '' };
}
/** Apaga para todos UMA mensagem enviada por nós. O WhatsApp só aceita até cerca de 2 dias e meio depois do envio. */
const PRAZO_APAGAR = 60;
async function acharMensagem(a) {
  const id = String(a.id || '').trim(); if (!id) return { erro: 'Informe o id da mensagem (whatsapp_ler).' };
  const d = await destinatario(a.conversa); if (d.erro) return d;
  const jid = /@/.test(d.jid) ? d.jid : d.jid + '@s.whatsapp.net';
  const recs = lista(await api('/chat/findMessages', { where: { key: { remoteJid: jid } }, page: 1, offset: 150 })), x = recs.find(m => m && m.key && m.key.id === id);
  if (!x) return { erro: 'Não achei essa mensagem entre as 150 mais recentes da conversa; nada foi apagado. Confira a conversa e o id com whatsapp_ler.' };
  if (!x.key.fromMe) return { erro: 'Essa mensagem é da outra pessoa: só dá para apagar para todos o que saiu do WhatsApp do Samir.' };
  if (x.key.deleted) return { erro: 'Essa mensagem já foi apagada.' };
  const horas = (Date.now() - Number(x.messageTimestamp) * 1000) / H;
  if (horas > PRAZO_APAGAR) return { erro: `Mensagem enviada há ${Math.round(horas)} h: o WhatsApp só deixa apagar para todos até cerca de ${PRAZO_APAGAR} h.` };
  const k = conteudo(x);
  return { jid: x.key.remoteJid || jid, nome: d.nome, id, participant: x.key.participant || '', texto: k.texto || (k.anexo ? '[' + k.anexo.tipo + (k.anexo.nome ? ' ' + k.anexo.nome : '') + ']' : ''), quando: quando(x.messageTimestamp) };
}
async function apagar(m) {
  await api(APAGAR, Object.assign({ id: m.id, remoteJid: m.jid, fromMe: true }, m.participant ? { participant: m.participant } : {}), 60000, 'DELETE');
  ultimos.clear(); // depois de apagar, a versão corrigida pode sair na hora
  return { ok: true, conversa: m.jid, nome: m.nome, apagada: m.texto, enviadaEm: m.quando, obs: 'No lugar dela aparece "mensagem apagada"; a pessoa pode ter lido antes.' };
}
async function semResposta(db, a) {
  a = a || {};
  const brutos = await chatsBrutos(), sd = saudeDe(brutos);
  const cs = await conversas(db, { horas: Math.min(+a.horas || 72, 24 * 14), limite: 200 }, brutos);
  const min = +a.minimoHoras >= 0 ? +a.minimoHoras : 1;
  /* Contato avulso fora do CRM entra (pode ser cliente novo); grupo pessoal só com incluirOutros. */
  const pend = cs.filter(c => c.ultimaDe && c.ultimaDe !== 'Samir' && c.horasAtras >= min && (a.incluirOutros || c.tipo !== 'grupo') && !/^(ok|obrigad|valeu|👍|blz|beleza|show)\b/i.test(c.previa));
  const grupos = {};
  pend.forEach(c => { const g = c.tipo === 'cliente' ? 'clientes' : c.tipo === 'equipe' || c.tipo === 'grupo da equipe' ? 'equipe' : c.tipo === 'fornecedor' ? 'fornecedores' : c.tipo === 'grupo de operação' ? 'grupos de operação' : c.tipo === 'outro' ? 'contatos fora do CRM (podem ser clientes novos)' : 'outros grupos'; (grupos[g] = grupos[g] || []).push(c); });
  return { saude: sd, total: pend.length, obs: 'Última mensagem de outra pessoa e sem resposta do Samir. Em grupo, alguém da equipe pode já ter respondido depois: confira com whatsapp_ler.', porTipo: grupos };
}
module.exports = { configurado, conversas, ler, enviar, acharMensagem, apagar, destinatario, semRepetir, anexo, semResposta, classificar, saude, saudeDe, chatsBrutos };
