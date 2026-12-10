/**
 * Chave de serviço do Claude: automações entram no Hub como o usuário
 * "claude", sem PIN, e só com a chave certa no cabeçalho.
 */
const path = require('path'), fs = require('fs'), os = require('os');
const TMP = path.join(os.tmpdir(), `windgate-claude-${process.pid}.json`);
process.env.NODE_ENV = 'test';
process.env.SUPABASE_DISABLED = '1';
process.env.WINDGATE_DB_FILE = TMP;
process.env.WINDGATE_DB_SECRET = 'segredo-claude-' + process.pid;
const CHAVE = 'k'.repeat(20) + '-chave-de-teste-com-mais-de-32-caracteres';
process.env.WINDGATE_CLAUDE_TOKEN = CHAVE;

let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✅ ' + m); } else { falhou++; console.error('  ❌ ' + m); } };

fs.writeFileSync(TMP, JSON.stringify({
  users: { samir: { nome: 'Samir', pin: '7391', config: true, fin: true }, claude: { nome: 'Claude', pin: '2468' } },
  ops: [{ _id: 'o1', id: 'OP20' }], fin: [], settings: { schema: 15 }, _removidos: {}
}));

(async () => {
  const app = require('../src/server');
  const auth = require('../src/services/auth.service');
  const srv = app.listen(0), base = `http://127.0.0.1:${srv.address().port}`;
  const get = async (caminho, h) => (await fetch(base + caminho, { headers: h || {} })).status;

  console.log('\nChave de serviço');
  ok(await get('/api/db', { Authorization: 'Bearer ' + CHAVE }) === 200, 'chave certa no cabeçalho lê o banco');
  const s = await (await fetch(base + '/api/auth/sessao', { headers: { Authorization: 'Bearer ' + CHAVE } })).json();
  ok(s.usuario === 'claude', 'entra como o usuário claude');
  ok(await get('/api/db', { Authorization: 'Bearer ' + CHAVE + 'x' }) === 401, 'chave errada é recusada');
  ok(await get('/api/db', { Authorization: 'Bearer ' + CHAVE.slice(0, -1) }) === 401, 'chave cortada é recusada');
  ok(await get('/api/db?token=' + encodeURIComponent(CHAVE)) === 401, 'chave na URL não vale');
  ok(await get('/api/db') === 401, 'sem chave continua fechado');

  console.log('\nMCP');
  const mcp = await fetch(base + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + CHAVE }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  ok(mcp.status === 200, '/mcp aceita a chave de serviço');

  console.log('\nSessão longa no navegador');
  const lc = await (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'claude', pin: '2468' }) })).json();
  ok(lc.sessaoLonga === true && lc.validadeHoras === 720, 'login do Claude dura 30 dias');
  ok(auth.lerToken(lc.token).exp - Date.now() > 29 * 86400000, 'token do Claude expira só em ~30 dias');
  const ls = await (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'samir', pin: '7391' }) })).json();
  ok(ls.sessaoLonga === false && ls.validadeHoras === 12, 'login das pessoas continua com 12 horas');

  console.log('\nChave fraca é ignorada');
  process.env.WINDGATE_CLAUDE_TOKEN = 'curta';
  ok(await get('/api/db', { Authorization: 'Bearer curta' }) === 401, 'chave com menos de 32 caracteres não liga nada');

  srv.close(); try { fs.unlinkSync(TMP); } catch (e) {}
  console.log(`\n${passou} ok, ${falhou} falha(s)`);
  process.exit(falhou ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
