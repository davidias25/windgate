/**
 * Webmail do Samir para o conector do Claude e os agentes do servidor:
 * listar, ler, achar e-mails sem resposta (IMAP) e enviar, responder e
 * encaminhar (SMTP, com cópia na pasta Enviados).
 * Variáveis no Render: WEBMAIL_USUARIO, WEBMAIL_SENHA e, se preciso,
 * WEBMAIL_HOST (padrão mail.windgate.com.br), WEBMAIL_PORTA (padrão 993),
 * WEBMAIL_SMTP_HOST, WEBMAIL_SMTP_PORTA (padrão 465), WEBMAIL_NOME e WEBMAIL_ASSINATURA.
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
      return { uid: m.uid, pasta, data: (p.date || new Date()).toISOString(), de: p.from && p.from.text, para: p.to && p.to.text, cc: p.cc && p.cc.text, assunto: p.subject || '', texto, anexos: (p.attachments || []).map((x, i) => ({ indice: i, nome: x.filename, tipo: x.contentType, tamanho: x.size, assinatura: !!(x.related || x.contentDisposition === 'inline') })), dica: 'Para abrir um anexo: email_anexo com o uid e o indice.' };
    } finally { lock.release(); }
  });
}
/** Baixa um anexo do e-mail: { nome, mime, buffer } (por indice ou nome). */
async function anexo(a) {
  a = a || {};
  if (!a.uid) return { erro: 'Informe o uid (de emails_recentes).' };
  return comCaixa(async cli => {
    const pasta = a.pasta || 'INBOX';
    const lock = await cli.getMailboxLock(pasta);
    try {
      const m = await cli.fetchOne(String(a.uid), { source: true }, { uid: true });
      if (!m) return { erro: 'E-mail não encontrado.' };
      const { simpleParser } = require('mailparser');
      const lista = (await simpleParser(m.source)).attachments || [];
      if (!lista.length) return { erro: 'Este e-mail não tem anexo.' };
      const q = String(a.nome || '').toLowerCase();
      const x = q ? lista.find(y => String(y.filename || '').toLowerCase() === q) || lista.find(y => String(y.filename || '').toLowerCase().includes(q)) : lista[Number.isInteger(+a.indice) ? +a.indice : 0];
      if (!x) return { erro: 'Anexo não encontrado. Anexos: ' + lista.map((y, i) => i + ': ' + y.filename).join('; ') };
      return { nome: x.filename || 'anexo', mime: String(x.contentType || '').split(';')[0], buffer: x.content };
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

/* ---------- Envio (SMTP) ---------- */
const eu = () => String(process.env.WEBMAIL_USUARIO || '').toLowerCase();
const listaEnd = v => String(v || '').split(/[,;]/).map(x => x.trim()).filter(Boolean);
const enderecoValido = e => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(e).replace(/^.*<([^>]+)>\s*$/, '$1'));
function transporte() {
  const porta = +(process.env.WEBMAIL_SMTP_PORTA || 465);
  return require('nodemailer').createTransport({ host: process.env.WEBMAIL_SMTP_HOST || process.env.WEBMAIL_HOST || 'mail.windgate.com.br', port: porta, secure: porta === 465,
    auth: { user: process.env.WEBMAIL_USUARIO, pass: process.env.WEBMAIL_SENHA }, connectionTimeout: 30000, greetingTimeout: 30000 });
}
const comAssinatura = t => String(t || '') + (process.env.WEBMAIL_ASSINATURA ? '\n\n' + String(process.env.WEBMAIL_ASSINATURA).replace(/\\n/g, '\n') : '');
/** Envia e guarda a cópia em Enviados. msg: { para, cc, cco, assunto, texto, anexos, inReplyTo, references }. */
async function despachar(msg) {
  if (!configurado()) throw new Error('Webmail não configurado: faltam WEBMAIL_USUARIO e WEBMAIL_SENHA no Render.');
  const para = listaEnd(msg.para), cc = listaEnd(msg.cc), cco = listaEnd(msg.cco);
  if (!para.length) throw new Error('Informe o destinatário.');
  const ruins = para.concat(cc, cco).filter(e => !enderecoValido(e)); if (ruins.length) throw new Error('Endereço inválido: ' + ruins.join(', '));
  const opts = { from: { name: process.env.WEBMAIL_NOME || 'Samir Fernandes | WindGate', address: process.env.WEBMAIL_USUARIO }, to: para, cc: cc.length ? cc : undefined, bcc: cco.length ? cco : undefined,
    subject: String(msg.assunto || '').slice(0, 300), text: comAssinatura(msg.texto), attachments: msg.anexos || [], date: new Date(),
    messageId: `<${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}@${String(process.env.WEBMAIL_USUARIO).split('@')[1] || 'windgate.com.br'}>`,
    inReplyTo: msg.inReplyTo || undefined, references: msg.references || undefined };
  await transporte().sendMail(opts);
  let enviadosSalvo = false;
  try {
    const MailComposer = require('nodemailer/lib/mail-composer');
    const raw = await new MailComposer(Object.assign({}, opts, { bcc: undefined })).compile().build();
    await comCaixa(async cli => { const p = (await pastaEnviados(cli)) || 'INBOX.Sent'; await cli.append(p, raw, ['\\Seen']); });
    enviadosSalvo = true;
  } catch (e) { /* o e-mail saiu; só a cópia em Enviados falhou */ }
  return { para: para.join(', '), cc: cc.join(', '), assunto: opts.subject, messageId: opts.messageId, enviadosSalvo, anexos: (opts.attachments || []).map(a => a.filename) };
}
async function enviar(a) { return despachar(a || {}); }
async function original(uid, pasta) {
  return comCaixa(async cli => {
    const lock = await cli.getMailboxLock(pasta || 'INBOX');
    try { const m = await cli.fetchOne(String(uid), { source: true }, { uid: true }); if (!m) return null; return require('mailparser').simpleParser(m.source); }
    finally { lock.release(); }
  });
}
const citar = (p, cab) => cab + '\n' + String(p.text || '').slice(0, 8000).split('\n').map(l => '> ' + l).join('\n');
const dataBR = d => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' }) : '');
async function responder(a) {
  a = a || {}; if (!a.uid) return { erro: 'Informe o uid do e-mail.' };
  const p = await original(a.uid, a.pasta); if (!p) return { erro: 'E-mail não encontrado.' };
  const de = (p.replyTo || p.from || {}).value || [], outros = a.todos ? [].concat((p.to || {}).value || [], (p.cc || {}).value || []) : [];
  const para = [...new Set(de.map(x => x.address))].filter(Boolean);
  const cc = [...new Set(outros.map(x => x.address).filter(x => x && x.toLowerCase() !== eu() && !para.includes(x)).concat(listaEnd(a.cc)))];
  const assunto = /^\s*(re|res)\s*:/i.test(p.subject || '') ? p.subject : 'Re: ' + (p.subject || '');
  const refs = [].concat(p.references || [], p.messageId ? [p.messageId] : []);
  const r = await despachar({ para: para.join(','), cc: cc.join(','), assunto, texto: String(a.texto || '') + '\n\n' + citar(p, `Em ${dataBR(p.date)}, ${(p.from && p.from.text) || ''} escreveu:`), anexos: a.anexos, inReplyTo: p.messageId, references: refs });
  try { await comCaixa(async cli => { const lock = await cli.getMailboxLock(a.pasta || 'INBOX'); try { await cli.messageFlagsAdd(String(a.uid), ['\\Answered'], { uid: true }); } finally { lock.release(); } }); } catch (e) { /* marca opcional */ }
  return r;
}
async function encaminhar(a) {
  a = a || {}; if (!a.uid) return { erro: 'Informe o uid do e-mail.' };
  const p = await original(a.uid, a.pasta); if (!p) return { erro: 'E-mail não encontrado.' };
  const cab = ['---------- Mensagem encaminhada ----------', 'De: ' + ((p.from && p.from.text) || ''), 'Data: ' + dataBR(p.date), 'Assunto: ' + (p.subject || ''), 'Para: ' + ((p.to && p.to.text) || '')].join('\n');
  const anexos = (p.attachments || []).map(x => ({ filename: x.filename || 'anexo', content: x.content, contentType: x.contentType }));
  return despachar({ para: a.para, cc: a.cc, assunto: /^\s*(enc|fwd?)\s*:/i.test(p.subject || '') ? p.subject : 'Enc: ' + (p.subject || ''), texto: String(a.texto || '') + '\n\n' + cab + '\n\n' + String(p.text || '').slice(0, 20000), anexos });
}
module.exports = { configurado, listar, ler, anexo, semResposta, enviar, responder, encaminhar };
