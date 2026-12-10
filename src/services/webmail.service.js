/**
 * Webmail do Samir (IMAP), só leitura, para o conector do Claude e para os
 * agentes do servidor: listar, ler e achar e-mails sem resposta.
 * Variáveis no Render: WEBMAIL_USUARIO, WEBMAIL_SENHA e, se preciso,
 * WEBMAIL_HOST (padrão mail.windgate.com.br) e WEBMAIL_PORTA (padrão 993).
 */
const configurado = () => !!(process.env.WEBMAIL_USUARIO && process.env.WEBMAIL_SENHA);

async function comCaixa(fn) {
  if (!configurado()) throw new Error('Webmail não configurado: faltam WEBMAIL_USUARIO e WEBMAIL_SENHA no Render.');
  const { ImapFlow } = require('imapflow');
  const cli = new ImapFlow({ host: process.env.WEBMAIL_HOST || 'mail.windgate.com.br', port: +(process.env.WEBMAIL_PORTA || 993), secure: (process.env.WEBMAIL_SEGURO || '1') !== '0',
    auth: { user: process.env.WEBMAIL_USUARIO, pass: process.env.WEBMAIL_SENHA }, logger: false, socketTimeout: 60000 });
  await cli.connect();
  try { return await fn(cli); } finally { try { await cli.logout(); } catch (e) { /* já fechou */ } }
}
const end = a => (a || []).map(x => x.address ? (x.name ? `${x.name} <${x.address}>` : x.address) : '').filter(Boolean).join(', ');
const enderecos = a => (a || []).map(x => String(x.address || '').toLowerCase()).filter(Boolean);
const assuntoBase = s => String(s || '').replace(/^\s*((re|res|fw|fwd|enc|resp)\s*:\s*)+/i, '').trim().toLowerCase();
const desde = dias => new Date(Date.now() - Math.max(1, Math.min(+dias || 7, 90)) * 86400000);

async function pastaEnviados(cli) {
  const l = await cli.list();
  const s = l.find(p => p.specialUse === '\\Sent') || l.find(p => /^(inbox\.)?(sent|enviad|itens enviados|sent items|sent messages)/i.test(p.path));
  return s ? s.path : null;
}
async function envelopes(cli, pasta, de, limite) {
  const lock = await cli.getMailboxLock(pasta);
  try {
    const uids = await cli.search({ since: de }, { uid: true });
    const ult = (uids || []).slice(-limite);
    const out = [];
    if (!ult.length) return out;
    for await (const m of cli.fetch(ult, { uid: true, envelope: true, flags: true, bodyStructure: true, internalDate: true }, { uid: true })) {
      const e = m.envelope || {};
      out.push({ uid: m.uid, pasta, data: (e.date || m.internalDate || new Date()).toISOString(), de: end(e.from), deEnd: enderecos(e.from), para: end(e.to), paraEnd: enderecos(e.to).concat(enderecos(e.cc)), assunto: e.subject || '', messageId: e.messageId || '', inReplyTo: e.inReplyTo || '', lido: m.flags ? m.flags.has('\\Seen') : false });
    }
    return out.sort((a, b) => b.data.localeCompare(a.data));
  } finally { lock.release(); }
}
const resumo = x => ({ uid: x.uid, pasta: x.pasta, data: x.data, de: x.de, para: x.para, assunto: x.assunto, lido: x.lido });

async function listar(a) {
  a = a || {};
  return comCaixa(async cli => {
    const pasta = a.pasta === 'enviados' ? (await pastaEnviados(cli)) || 'INBOX.Sent' : (a.pasta || 'INBOX');
    let l = await envelopes(cli, pasta, desde(a.dias || 7), Math.min(+a.limite || 30, 100) * (a.busca ? 4 : 1));
    if (a.busca) { const q = String(a.busca).toLowerCase(); l = l.filter(x => (x.de + ' ' + x.para + ' ' + x.assunto).toLowerCase().includes(q)); }
    return l.slice(0, Math.min(+a.limite || 30, 100)).map(resumo);
  });
}
async function ler(a) {
  a = a || {};
  if (!a.uid) return { erro: 'Informe o uid (de emails_recentes).' };
  return comCaixa(async cli => {
    const pasta = a.pasta || 'INBOX';
    const lock = await cli.getMailboxLock(pasta);
    try {
      const m = await cli.fetchOne(String(a.uid), { source: true, envelope: true }, { uid: true });
      if (!m) return { erro: 'E-mail não encontrado.' };
      const { simpleParser } = require('mailparser');
      const p = await simpleParser(m.source);
      const texto = String(p.text || (p.html ? String(p.html).replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : '')).slice(0, 12000);
      return { uid: m.uid, pasta, data: (p.date || new Date()).toISOString(), de: p.from && p.from.text, para: p.to && p.to.text, cc: p.cc && p.cc.text, assunto: p.subject || '', texto, anexos: (p.attachments || []).map(x => ({ nome: x.filename, tipo: x.contentType, tamanho: x.size })) };
    } finally { lock.release(); }
  });
}
/** E-mails recebidos nos últimos N dias sem resposta enviada (por In-Reply-To ou mesmo assunto para o mesmo endereço). */
async function semResposta(a) {
  a = a || {};
  const eu = String(process.env.WEBMAIL_USUARIO || '').toLowerCase();
  const IGNORAR = /(no-?reply|noreply|nao-?responda|naoresponda|mailer-daemon|notifica|newsletter|news@|marketing|promo|alerts?@|bounce)/i;
  return comCaixa(async cli => {
    const dias = +a.dias || 7, de = desde(dias);
    const rec = (await envelopes(cli, 'INBOX', de, 200)).filter(x => !x.deEnd.includes(eu) && !x.deEnd.some(e => IGNORAR.test(e)));
    const sentPath = await pastaEnviados(cli);
    const env = sentPath ? await envelopes(cli, sentPath, de, 300) : [];
    const respondidos = new Set(env.map(x => x.inReplyTo).filter(Boolean));
    const porAssunto = new Set(); env.forEach(x => x.paraEnd.forEach(p => porAssunto.add(p + '|' + assuntoBase(x.assunto))));
    const ultEnvio = {}; env.forEach(x => x.paraEnd.forEach(p => { if (!ultEnvio[p] || x.data > ultEnvio[p]) ultEnvio[p] = x.data; }));
    const pend = rec.filter(x => !respondidos.has(x.messageId) && !x.deEnd.some(d => porAssunto.has(d + '|' + assuntoBase(x.assunto)) || (ultEnvio[d] && ultEnvio[d] > x.data)));
    return { dias, pastaEnviados: sentPath || '(não achei a pasta de enviados)', total: pend.length, emails: pend.slice(0, Math.min(+a.limite || 40, 100)).map(resumo) };
  });
}
module.exports = { configurado, listar, ler, semResposta };
