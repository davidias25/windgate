/**
 * Conector do Claude (MCP): endereço secreto derivado, leitura de pendências
 * e ações simples gravadas no banco.
 */
const path = require('path'), fs = require('fs'), os = require('os');
const TMP = path.join(os.tmpdir(), `windgate-conector-${process.pid}.json`);
process.env.NODE_ENV = 'test';
process.env.SUPABASE_DISABLED = '1';
process.env.WINDGATE_DB_FILE = TMP;
process.env.WINDGATE_DB_SECRET = 'segredo-conector-' + process.pid;

let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✅ ' + m); } else { falhou++; console.error('  ❌ ' + m); } };
const hoje = new Date().toISOString().slice(0, 10);
fs.writeFileSync(TMP, JSON.stringify({
  users: { samir: { nome: 'Samir', pin: '7391', config: true, fin: true }, davi: { nome: 'Davi', pin: '5824' }, claude: { nome: 'Claude', pin: '2468' } },
  ops: [{ _id: 'o1', id: 'OP20', status: 'producao', cliente: 'X' }], fin: [],
  agendaTasks: [{ _id: 'a1', id: 't_1', t: 'Ligar para a fábrica', resp: 'Samir', prazo: '2026-01-01', prio: 'Alta', status: 'aberta' }, { _id: 'a2', id: 't_2', t: 'Feita', resp: 'Samir', status: 'feita' }],
  hubRecados: [{ _id: 'r1', texto: 'Cotação aguarda você', para: 'samir', prio: 'alta', em: new Date().toISOString(), feito: {} }],
  crm: [{ _id: 'c1', nome: 'André', fone: '82 99999-2005' }],
  crmOps: [{ _id: 'n1', clienteId: 'c1', titulo: 'Motos elétricas', fase: 'qualificacao', origem: 'Instagram', atualizadoEm: '2026-01-01T00:00:00Z', atividades: [] }],
  qindex: [{ id: 'q1', status: 'wait', cliente: 'Construtora Y', opNum: 'OP240' }],
  settings: { schema: 15 }, _removidos: {}
}));

(async () => {
  const app = require('../src/server');
  const auth = require('../src/services/auth.service');
  const srv = app.listen(0), base = `http://127.0.0.1:${srv.address().port}`;
  const chave = auth.chaveConector();
  const rpc = async (caminho, method, params, id = 1) => { const r = await fetch(base + caminho, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  const call = async (name, args) => { const r = await rpc('/mcp/c/' + chave, 'tools/call', { name, arguments: args }); return JSON.parse(r.j.result.content[0].text); };

  console.log('\nEndereço secreto');
  ok(chave && chave.length === 40, 'chave derivada com 40 caracteres');
  ok((await rpc('/mcp/c/' + chave, 'initialize', {})).j.result.serverInfo.name === 'windgate-hub', 'initialize responde com a chave certa');
  ok((await rpc('/mcp/c/errada' + chave.slice(6), 'initialize', {})).status === 404, 'chave errada não acha nada');
  const lista = (await rpc('/mcp/c/' + chave, 'tools/list', {})).j.result.tools.map(t => t.name);
  ok(['pendencias', 'criar_tarefa', 'concluir_tarefa', 'criar_recado', 'anotar_negocio'].every(n => lista.includes(n)), 'ferramentas novas listadas');
  const tk = auth.emitirToken('samir'), tkD = auth.emitirToken('davi');
  const u = await (await fetch(base + '/api/claude/conector', { headers: { Authorization: 'Bearer ' + tk } })).json();
  ok(u.success && u.url.endsWith('/mcp/c/' + chave), 'Samir vê o endereço do conector');
  ok((await fetch(base + '/api/claude/conector', { headers: { Authorization: 'Bearer ' + tkD } })).status === 403, 'quem não é diretoria não vê');
  ok((await fetch(base + '/api/claude/conector')).status === 401, 'sem login não vê');

  console.log('\nLeitura');
  const p = await call('pendencias', { usuario: 'samir' });
  ok(p.tarefasAbertas.length === 1 && p.tarefasVencidas === 1, 'pendências: 1 tarefa aberta e vencida');
  ok(p.recadosNaoLidos.length === 1 && p.cotacoesAguardandoAprovacao.length === 1, 'pendências: recado e cotação aguardando');
  ok(p.leadsParadosHa3Dias.length === 1 && p.leadsParadosHa3Dias[0].cliente === 'André', 'pendências: lead parado com nome do cliente');
  ok((await call('crm_negocios', {})).length === 1, 'CRM: negócios abertos');

  console.log('\nWebmail');
  ok(lista.includes('emails_sem_resposta') && lista.includes('email_ler'), 'ferramentas do webmail listadas');
  const wm = await rpc('/mcp/c/' + chave, 'tools/call', { name: 'emails_recentes', arguments: {} });
  ok(wm.j.result.isError && /não configurado/.test(wm.j.result.content[0].text), 'sem senha no Render, o webmail avisa em vez de quebrar');

  console.log('\nEscrita');
  const nt = await call('criar_tarefa', { t: 'Cobrar a Stella', resp: 'Davi', prazo: hoje, prio: 'Alta' });
  const db1 = JSON.parse(fs.readFileSync(TMP, 'utf8'));
  ok(nt.ok && db1.agendaTasks.some(t => t.t === 'Cobrar a Stella' && t.resp === 'Davi'), 'tarefa criada e gravada');
  await call('concluir_tarefa', { id: 'a1', nota: 'feito' });
  await call('criar_recado', { texto: 'Teste', para: 'davi' });
  await call('marcar_recado_lido', { id: 'r1', usuario: 'samir' });
  await call('anotar_negocio', { negocioId: 'n1', texto: 'Cliente pediu catálogo' });
  const db2 = JSON.parse(fs.readFileSync(TMP, 'utf8'));
  ok(db2.agendaTasks.find(t => t._id === 'a1').status === 'feita', 'tarefa concluída');
  ok(db2.agendaTasks.length === 3 && db2.agendaTasks.some(t => t._id === 'a2'), 'as outras tarefas continuam lá');
  ok(db2.hubRecados.some(r => r.para === 'davi') && db2.hubRecados.find(r => r._id === 'r1').feito.samir, 'recado criado e outro marcado como lido');
  ok(db2.crmOps[0].atividades.slice(-1)[0].texto === 'Cliente pediu catálogo', 'anotação no CRM');
  ok(db2.ops.length === 1 && db2.users.samir, 'resto do banco intacto');

  srv.close(); try { fs.unlinkSync(TMP); } catch (e) {}
  console.log(`\n${passou} ok, ${falhou} falha(s)`);
  process.exit(falhou ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
