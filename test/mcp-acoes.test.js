/**
 * Ações do conector do Claude: financeiro, cotações, CRM, operações, agenda,
 * documentos, fretes, sourcing, e-mail, registro e desfazer — pelo servidor,
 * gravando no banco como um navegador.
 */
const path = require('path'), fs = require('fs'), os = require('os');
const TMP = path.join(os.tmpdir(), `windgate-acoes-${process.pid}.json`);
process.env.NODE_ENV = 'test';
process.env.SUPABASE_DISABLED = '1';
process.env.WINDGATE_DB_FILE = TMP;
process.env.WINDGATE_DB_SECRET = 'segredo-acoes-' + process.pid;
delete process.env.WEBMAIL_USUARIO; delete process.env.WEBMAIL_SENHA;

let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✅ ' + m); } else { falhou++; console.error('  ❌ ' + m); } };
fs.writeFileSync(TMP, JSON.stringify({
  users: { samir: { nome: 'Samir', pin: '7391', config: true, fin: true }, davi: { nome: 'Davi', pin: '5824' }, claude: { nome: 'Claude', pin: '2468' } },
  ops: [{ _id: 'o1', id: 'OP20', status: 'producao', cliente: 'Construtora X', nome: 'Escoras' }],
  fin: [{ _id: 'f1', tipo: 'Receita', valor: 1000, vencimento: '2026-12-20', data: '2026-12-20', op: 'OP20', empresa: 'WindGate', status: 'Previsto', desc: 'Parcela 2 — Construtora X' }],
  agendaTasks: [{ _id: 'a1', id: 't_1', t: 'Ligar para a fábrica', resp: 'Samir', prazo: '2026-01-01', prio: 'Alta', status: 'feita' }],
  hubRecados: [], crm: [{ _id: 'c1', empresa: 'Construtora X', fone: '85 99999-1111' }],
  crmOps: [{ _id: 'n1', clienteId: 'c1', titulo: 'Escoras', fase: 'cotacao', atividades: [] }, { _id: 'n2', clienteId: 'c1', titulo: 'Escoras (repetido)', fase: 'lead', atividades: [] }],
  qindex: [], quotes: {}, checklists: {}, opStatusHist: [], docs: [], fretes: [], hubFornecedores: [],
  hubPainel: { _fiscal: { contas: [{ id: 'cS', empresa: 'WindGate', banco: 'Santander', nome: 'SF', tipo: 'banco' }, { id: 'cX', empresa: 'WindGate', banco: 'XP', nome: 'Câmbio', tipo: 'cambio' }] } },
  hubNotas: [{ _id: 'nf1', numero: '1234', emitente: 'Ágil Aduaneira', valor: 500, data: '2026-12-01' }],
  settings: { schema: 15 }, _removidos: {}
}));

(async () => {
  const app = require('../src/server');
  const auth = require('../src/services/auth.service');
  const srv = app.listen(0), base = `http://127.0.0.1:${srv.address().port}`;
  const chave = auth.chaveConector();
  const rpc = async (method, params) => { const r = await fetch(base + '/mcp/c/' + chave, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }); return r.json(); };
  const call = async (name, args) => { const j = await rpc('tools/call', { name, arguments: args || {} }); return JSON.parse(j.result.content[0].text); };
  const banco = () => JSON.parse(fs.readFileSync(TMP, 'utf8'));

  const lista = (await rpc('tools/list', {})).result.tools.map(t => t.name);
  ok(['fin_lancar', 'fin_baixar', 'cotacao_criar', 'cotacao_aprovar', 'crm_criar_negocio', 'op_mudar_etapa', 'reuniao_marcar', 'documento_enviar', 'email_responder', 'desfazer_claude'].every(n => lista.includes(n)) && new Set(lista).size === lista.length, 'novas ferramentas listadas, sem nome repetido');

  console.log('\nFinanceiro');
  ok(/classe de custo/.test((await call('fin_lancar', { tipo: 'Despesa', valor: 300, vencimento: '2026-12-15', op: 'OP20', desc: 'Despachante' })).erro || ''), 'despesa de operação sem classe é recusada');
  const l1 = await call('fin_lancar', { tipo: 'Despesa', valor: 300, vencimento: '2026-12-15', op: 'OP20', desc: 'Despachante', classe: 'porto' });
  ok(l1.ok && banco().fin.some(l => l._id === l1.lancamento._id && l.por === 'Claude' && l.status === 'Previsto'), 'lançamento previsto criado e gravado');
  ok(/comprovante/.test((await call('fin_baixar', { id: l1.lancamento._id, comprovantes: [{ valor: 300, data: '2026-12-15' }] })).erro || ''), 'baixa sem comprovante é travada');
  const bx = await call('fin_baixar', { id: l1.lancamento._id, comprovantes: [{ valor: 300, data: '2026-12-15', link: 'https://exemplo.com/pix.pdf', idTransacao: 'E123' }] });
  ok(bx.ok && bx.total && banco().fin.find(l => l._id === l1.lancamento._id).liquidadoEm === '2026-12-15', 'baixa com comprovante realiza o lançamento');
  ok(/forcarRealizado/.test((await call('fin_editar', { id: l1.lancamento._id, valor: 999 })).erro || ''), 'valor de lançamento realizado não muda sem forçar');
  const ed = await call('fin_editar', { id: 'f1', vencimento: '2026-12-22', desc: 'Parcela 2 — ajustada' });
  ok(ed.ok && banco().fin.find(l => l._id === 'f1').vencimento === '2026-12-22', 'vencimento editado');
  ok((await call('fin_lancamentos', { op: 'OP20' })).total === 2, 'lista os lançamentos da operação');
  ok(/confirmado/.test((await call('fin_excluir', { id: 'f1', motivo: 'teste' })).erro || ''), 'excluir pede confirmação');
  const ex = await call('fin_excluir', { id: 'f1', motivo: 'lançado em dobro', confirmado: true });
  ok(ex.ok && !banco().fin.some(l => l._id === 'f1') && banco()._removidos.f1, 'excluído e marcado como removido');
  const nf = await call('nf_consultar', { busca: '1234' });
  ok(nf.notasNoHub.length === 1 && /sem lançamento/.test(nf.conclusao), 'NF encontrada e sem vínculo');
  ok(!(await call('saldos_bancarios', {})).erro, 'saldos bancários respondem sem extrato');

  console.log('\nLançamento automático');
  ok((await call('fin_contas', {})).length === 2, 'lista as contas com id');
  const pc = await call('fin_procurar_comprovante', { valor: 300, data: '2026-12-15', idTransacao: 'E123' });
  ok(pc.jaUsadoPeloId.length === 1 && /NÃO lance/.test(pc.conclusao), 'comprovante já usado é reconhecido pelo ID');
  ok(/Nada parecido/.test((await call('fin_procurar_comprovante', { valor: 777.77, data: '2026-12-15' })).conclusao), 'valor novo: nada parecido');
  const lr = await call('fin_lancar_realizado', { tipo: 'Despesa', valor: 120, data: '2026-12-09', desc: 'Tarifa', contaId: 'cS', link: 'https://exemplo.com/t.pdf', fixo: true });
  ok(lr.ok && banco().fin.find(l => l._id === lr.lancamento._id).liquidadoEm === '2026-12-09', 'lançamento realizado já com comprovante e data do pagamento');
  ok(/comprovante/.test((await call('fin_lancar_realizado', { tipo: 'Despesa', valor: 10, data: '2026-12-09', desc: 'x' })).erro || ''), 'realizado sem comprovante é recusado');
  const tr = await call('fin_transferencia', { valor: 5000, data: '2026-12-09', deContaId: 'cS', paraContaId: 'cX', link: 'https://exemplo.com/pix.pdf' });
  const par = banco().fin.filter(l => l.transf && l.valor === 5000);
  ok(tr.ok && par.length === 2 && par[0].transfId === par[1].transfId && par.some(l => l.tipo === 'Despesa' && l.contaId === 'cS'), 'transferência vira par com o mesmo transfId');
  ok((await call('fin_transferencia', { valor: 5000, data: '2026-12-09', deContaId: 'cS', paraContaId: 'cX', link: 'https://exemplo.com/pix.pdf' })).erro, 'transferência repetida é recusada');
  ok((await call('cambio_registrar', { op: 'OP20', valorME: 1000, valorBRL: 5400, referencia: 'REF1' })).ok && (await call('cambio_registrar', { op: 'OP20', valorME: 1000, valorBRL: 5400, referencia: 'REF1' })).erro, 'câmbio registrado sem duplicar a referência');

  console.log('\nRegistro e desfazer');
  const log = await call('acoes_claude', {});
  ok(log.length >= 4 && log.find(x => x.ferramenta === 'fin_excluir').desfazivel, 'cada ação fica registrada, a mais recente primeiro');
  const df = await call('desfazer_claude', { id: log.find(x => x.ferramenta === 'fin_excluir')._id, confirmado: true });
  ok(df.ok && banco().fin.some(l => /^f1-r/.test(l._id) && l.desc === 'Parcela 2 — ajustada'), 'desfazer devolve o lançamento excluído');

  console.log('\nCotações');
  const ct = await call('cotacao_criar', { cliente: 'Construtora Teste', opNum: 'OP300', mercadoria: 'Escoras', itens: [{ d: 'Escora 3,4 m', ncm: '73084000', q: 2000, u: 6.5 }], campos: { freteUSD: 3000 }, margemPct: 20 });
  ok(ct.ok && ct.resultado.preco > ct.resultado.custoReal && banco().quotes[ct.id] && banco().qindex.some(q => q.id === ct.id), 'cotação criada na fórmula do Hub, com desembolso sugerido');
  ok(/confirmado/.test((await call('cotacao_aprovar', { id: ct.id })).erro || ''), 'aprovação exige a confirmação do Samir');
  const ap = await call('cotacao_aprovar', { id: ct.id, confirmado: true, ptax: 5.4, criarOperacao: true });
  const b1 = banco();
  ok(ap.ok && b1.quotes[ct.id].status === 'ok' && ap.cambio.ptax === 5.4, 'aprovada com o câmbio congelado');
  ok(ap.operacao.criada && b1.ops.some(o => o.id === 'OP300' && o.status === 'contrato') && b1.fin.filter(l => l.op === 'OP300').length === ap.operacao.lancamentosPrevistos, 'operação criada com o previsto no Financeiro');
  const lk = await call('cotacao_proposta_link', { id: ct.id });
  ok(lk.ok && /\/p\/proposta\//.test(lk.link) && (await fetch(base + lk.link.replace(/^https?:\/\/[^/]+/, ''))).status === 200, 'link da proposta abre a página do cliente');
  ok((await call('cotacao_arquivar', { id: ct.id })).ok && !banco().qindex.some(q => q.id === ct.id) && banco().quotes[ct.id], 'arquivar tira da lista e guarda a cotação');

  console.log('\nCRM');
  const ng = await call('crm_criar_negocio', { cliente: 'Hotel Sol', telefone: '85 98888-2222', titulo: 'Mobiliário', origem: 'Instagram' });
  ok(ng.ok && ng.clienteNovo && banco().crm.some(c => c.empresa === 'Hotel Sol'), 'negócio e cliente novo criados');
  ok((await call('crm_criar_negocio', { telefone: '(85) 98888-2222', titulo: 'Mobiliário' })).erro, 'mesmo negócio aberto não duplica (cliente achado pelo telefone)');
  ok((await call('crm_mover', { negocioId: ng.negocio._id, fase: 'cotacao' })).negocio.fase === 'cotacao', 'negócio muda de fase');
  ok((await call('crm_arquivar_duplicado', { negocioId: 'n2', manterId: 'n1' })).ok && banco().crmOps.find(n => n._id === 'n2').fase === 'perdido', 'duplicado fechado com o motivo');

  console.log('\nOperações');
  ok(/permitida/.test((await call('op_mudar_etapa', { op: 'OP20', etapa: 'inexistente' })).erro || ''), 'etapa inválida recusada');
  const me = await call('op_mudar_etapa', { op: 'OP20', etapa: 'preparacao_embarque', motivo: 'produção pronta' });
  ok(me.ok && banco().ops.find(o => o.id === 'OP20').status === 'preparacao_embarque' && banco().opStatusHist.some(h => h.op === 'OP20' && h.por === 'Claude'), 'etapa mudou com a linha do tempo');
  ok((await call('op_editar', { op: 'OP20', campos: { eta: '2027-02-10', navio: 'MSC Teste', senha: 'x' } })).recusados.includes('senha') && banco().ops.find(o => o.id === 'OP20').eta === '2027-02-10', 'ficha editada; campo fora da lista recusado');
  ok((await call('op_conteiner', { op: 'OP20', acao: 'adicionar', numero: 'MSCU1234567' })).ok && (await call('op_conteiner', { op: 'OP20', acao: 'adicionar', numero: 'xx' })).erro, 'contêiner adicionado; número inválido recusado');
  ok((await call('op_criar', { cliente: 'Hotel Sol', mercadoria: 'Mobiliário' })).operacao.op === 'OP301', 'operação nova com o próximo código');

  console.log('\nAgenda, documentos, fretes e sourcing');
  const rn = await call('reuniao_marcar', { titulo: 'Alinhamento OP20', data: '2026-12-12', hora: '10:00', participantes: 'Davi' });
  ok(rn.ok && (await call('reunioes', { de: '2026-12-01' })).length === 1, 'reunião marcada e listada');
  ok((await call('tarefa_editar', { id: rn.reuniao._id, hora: '11:00', resp: 'Davi' })).tarefa.hora === '11:00', 'reunião remarcada');
  ok((await call('tarefa_reabrir', { id: 'a1', motivo: 'fábrica não respondeu' })).tarefa.status === 'aberta', 'tarefa reaberta');
  ok((await call('documento_enviar', { op: 'OP20', tipo: 'invoice', nome: 'CI OP20.pdf', link: 'https://exemplo.com/ci.pdf' })).ok && (await call('documentos', { op: 'OP20' })).total === 1, 'documento registrado e listado');
  ok((await call('frete_salvar', { campos: { op: 'OP20', empresa: 'Agente X', rota: 'Qingdao → Pecém', usd: 2800 } })).ok && banco().fretes.length === 1, 'frete registrado');
  ok((await call('fornecedor_salvar', { nome: 'Fábrica Y', produtos: 'escoras', cotacao: { preco: 'US$ 6,40 FOB Qingdao', moq: '1000' } })).novo && banco().hubFornecedores[0].cotacoes.length === 1, 'fornecedor e cotação registrados');

  console.log('\nE-mail');
  ok(/aprovação do Samir/.test((await call('email_enviar', { para: 'a@b.com', assunto: 'x', texto: 'y' })).erro || ''), 'e-mail não sai sem a aprovação do Samir');
  const em = await rpc('tools/call', { name: 'email_enviar', arguments: { para: 'a@b.com', assunto: 'x', texto: 'y', aprovadoPeloSamir: true } });
  ok(em.result.isError && /não configurado/.test(em.result.content[0].text), 'sem senha no Render, avisa em vez de quebrar');

  const fim = banco();
  ok(fim.users.samir && fim.ops.some(o => o.id === 'OP20') && fim.crm.some(c => c._id === 'c1'), 'resto do banco intacto');
  srv.close(); try { fs.unlinkSync(TMP); } catch (e) {}
  console.log(`\n${passou} ok, ${falhou} falha(s)`);
  process.exit(falhou ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
