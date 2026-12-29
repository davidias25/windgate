/* Instagram pelo servidor, contra uma API falsa: leitura, janela de 24 h, dinheiro, repetição, comentários e chave. */
const http = require('http');
let n = 0, falhas = 0; const ok = (c, t) => { n++; if (!c) { falhas++; console.error('❌ ' + t); } else console.log('✅ ' + t); };
const posts = []; let tokenVisto = '', tokenRuim = false;
const h = x => new Date(Date.now() - x * 3600000).toISOString().replace(/\.\d+Z/, '+0000');
const EU = { id: '178', username: 'windgate.comex' }, ANA = { id: '900000001', username: 'ana.obras' }, BIA = { id: '900000002', username: 'bia' };
const msg = (id, de, para, t, texto) => ({ id, created_time: h(t), from: de, to: { data: [para] }, message: texto });
const CV = { aWdfAAAAAAAAAAAAAAAA1: { id: 'aWdfAAAAAAAAAAAAAAAA1', updated_time: h(2), participants: { data: [EU, ANA] }, messages: { data: [msg('m2', ANA, EU, 2, 'Qual o valor do contêiner?'), msg('m1', EU, ANA, 3, 'Oi!')] } },
  aWdfAAAAAAAAAAAAAAAA2: { id: 'aWdfAAAAAAAAAAAAAAAA2', updated_time: h(30), participants: { data: [EU, BIA] }, messages: { data: [msg('m3', BIA, EU, 30, 'Tem escora?')] } } };
const srv = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
  const u = new URL(q.url, 'http://x'), p = u.pathname.replace('/v25.0', ''), sai = (o, s) => { r.statusCode = s || 200; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)); };
  if (p === '/refresh_access_token') return sai({ access_token: 'NOVA', token_type: 'bearer', expires_in: 5184000 });
  tokenVisto = q.headers.authorization;
  if (tokenRuim) return sai({ error: { code: 190, message: 'expired SEGREDO' } }, 400);
  if (q.method === 'POST') { posts.push({ p, b: JSON.parse(b) }); return sai({ message_id: 'x1', id: 'x1' }); }
  if (p === '/me') return sai({ user_id: '178', username: EU.username });
  if (p === '/me/conversations') return sai({ data: Object.values(CV) });
  if (p === '/me/media') return sai({ data: [{ id: '555', caption: 'Contêiner dobrável', permalink: 'https://ig/p/1', comments_count: 2 }] });
  if (p === '/555/comments') return sai({ data: [{ id: '7000001', text: 'valor?', timestamp: h(5), username: 'caio' }, { id: '7000002', text: 'top', timestamp: h(6), username: 'leo', replies: { data: [{ username: EU.username, text: 'te chamei' }] } }] });
  const c = CV[decodeURIComponent(p.slice(1))]; return c ? sai(c) : sai({ error: { code: 100, message: 'nao existe' } }, 400);
}); });
srv.listen(0, async () => {
  delete process.env.INSTAGRAM_TOKEN; delete process.env.WINDGATE_DB_SECRET;
  process.env.INSTAGRAM_API = 'http://127.0.0.1:' + srv.address().port;
  const M = require('../src/services/mcp-acoes.service'), I = require('../src/services/instagram.service');
  const call = async (nome, a) => (await M.executar(nome, a, {}, {})).resposta;
  try {
    ok((await call('instagram_status')).ligado === false, 'sem chave: diz que não está ligado');
    ok(/não abra o instagram/i.test((await call('instagram_conversas')).erro || ''), 'sem chave: avisa e não manda para o navegador');
    process.env.INSTAGRAM_TOKEN = 'ANTIGA';
    const st = await call('instagram_status'); ok(st.ok && st.conta === '@windgate.comex' && tokenVisto === 'Bearer ANTIGA', 'ligado: conta certa');
    const s = await call('instagram_sem_resposta'); ok(s.total === 2 && s.podeResponderAgora[0].usuario === 'ana.obras' && s.foraDaJanelaDe24h[0].usuario === 'bia', 'separa quem está dentro e fora das 24 h');
    const l = await call('instagram_ler', { conversa: '@ana.obras' }); ok(l.mensagens.length === 2 && l.mensagens[1].de === 'cliente' && l.podeResponder, 'lê a conversa pelo @usuario, em ordem');
    let r = await call('instagram_responder', { conversa: l.conversa, texto: 'Sai por R$ 19.990' }); ok(/ok dele/.test(r.erro || '') && !posts.length, 'preço sem ok do Samir: não envia');
    r = await call('instagram_responder', { conversa: l.conversa, texto: 'Oi, Ana! Quantas unidades você precisa?' }); ok(r.ok && posts.length === 1 && posts[0].p === '/178/messages' && posts[0].b.recipient.id === ANA.id, 'responde a pessoa certa');
    r = await call('instagram_responder', { conversa: l.conversa, texto: 'Oi, Ana! Quantas unidades você precisa?' }); ok(r.erro && posts.length === 1, 'não repete a mesma resposta');
    r = await call('instagram_responder', { conversa: 'aWdfAAAAAAAAAAAAAAAA2', texto: 'Temos sim' }); ok(/24 h/.test(r.erro || '') && posts.length === 1, 'fora das 24 h: não envia');
    r = await call('instagram_responder', { conversa: l.conversa, texto: 'á'.repeat(501) }); ok(/1\.000/.test(r.erro || ''), 'texto longo: recusa');
    r = await call('instagram_responder', { conversa: l.conversa, texto: 'Sai por R$ 19.990', aprovadoPeloSamir: true }); ok(r.ok && posts.length === 2, 'preço com o ok dele: envia');
    const c = await call('instagram_comentarios'); ok(c.comentarios.length === 1 && c.comentarios[0].usuario === 'caio', 'só comentários sem resposta');
    r = await call('instagram_responder_comentario', { comentario: '7000001', texto: 'Te chamei no direct' }); ok(r.ok && posts[2].p === '/7000001/replies', 'responde comentário em público');
    r = await call('instagram_responder_comentario', { comentario: '7000001', texto: 'Oi! Qual a quantidade?', noDirect: true }); ok(r.ok && posts[3].b.recipient.comment_id === '7000001', 'chama no direct a partir do comentário');
    ok(['Preciso de 200 unidades?', 'Seu WhatsApp é (85) 99999-1111?', 'Oi! Me passa seu WhatsApp'].every(t => !I.falaDeDinheiro(t)) && ['fica 19.990', '10% de desconto', 'US$ 500', '20 mil'].every(I.falaDeDinheiro), 'distingue quantidade e telefone de preço');
    const rn = await I.renovar(); await call('instagram_status'); ok(rn.ok && tokenVisto === 'Bearer NOVA', 'renova a chave e passa a usar a nova');
    tokenRuim = true; r = await call('instagram_conversas'); ok(/venceu/.test(r.erro) && !/SEGREDO|NOVA/.test(JSON.stringify(r)), 'chave vencida: aviso claro, sem mostrar a chave');
  } catch (e) { falhas++; console.error(e); }
  srv.close(); console.log(`\n${n - falhas}/${n} testes do Instagram`); process.exit(falhas ? 1 : 0);
});
