/**
 * Conferência de 06/12/2026 (prompt do Samir em 7 blocos). Cada seção é um dos "testes antes de publicar".
 * Os números de produção (575.657, 117.151,26, OP230, OP26) foram conferidos no banco real; aqui ficam as regras.
 */
process.env.SUPABASE_DISABLED = '1';
const W = Object.assign({}, require('../public/hub/js/regras.js'), require('../public/hub/js/comex.js'), require('../public/hub/js/fin-regras.js'));
const C = Object.assign({}, require('../public/hub/js/regras.js'), require('../public/hub/js/cotacao-regras.js'));
let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✅ ' + m); } else { falhou++; console.error('  ❌ ' + m); } };
const perto = (a, b, t) => Math.abs(a - b) <= (t == null ? 0.01 : t);

console.log('\nBloco 1 — Lucro em carteira = lucro das operações em andamento:');
{
  const lanc = (op, tipo, valor, status) => ({ _id: op + tipo + valor + status, op, tipo, valor, status, vencimento: '2026-12-01', liquidadoEm: status === 'Realizado' ? '2026-11-20' : undefined, empresa: 'WindGate' });
  const db = {
    hubPainel: {}, settings: {},
    ops: [{ id: 'OP1', cliente: 'A', status: 'transito' }, { id: 'OP2', cliente: 'B', status: 'producao' }, { id: 'OP3', cliente: 'C', status: 'concluida' }],
    fin: [
      // OP1: receita 100.000 (60.000 já recebido de adiantamento), custo 70.000 (tudo pago) → lucro 30.000; saldo de caixa a realizar 40.000.
      lanc('OP1', 'Receita', 60000, 'Realizado'), lanc('OP1', 'Receita', 40000, 'Previsto'), lanc('OP1', 'Despesa', 70000, 'Realizado'),
      // OP2: receita 50.000 a receber, custo 45.000 a pagar → lucro 5.000; saldo a realizar 5.000.
      lanc('OP2', 'Receita', 50000, 'Previsto'), lanc('OP2', 'Despesa', 45000, 'Previsto'),
      // OP3 concluída: lucro 8.000 não entra na carteira.
      lanc('OP3', 'Receita', 20000, 'Realizado'), lanc('OP3', 'Despesa', 12000, 'Realizado')]
  };
  const L = W.lucroEmCarteira(db, 'todas', '2026-12-06');
  ok(perto(L.total, 35000) && L.n === 2, `lucro em carteira = 30.000 + 5.000 = R$ 35.000 em 2 operações (deu ${L.total}, n ${L.n})`);
  ok(perto(L.recebido, 60000), 'mostra o já recebido como adiantamento (R$ 60.000) — não é lucro');
  ok(perto(L.saldoRealizar, 45000), 'saldo de caixa a realizar fica separado: (40.000 − 0) + (50.000 − 45.000) = R$ 45.000');
  ok(perto(L.margem, 35000 / 150000, 1e-9), 'margem = lucro ÷ receita');
  const todas = W.carteiraOps(db, 'todas', 'todas', '2026-12-06').total;
  ok(perto(todas.lucro, 43000) && perto(todas.lucroAberto, 35000) && perto(todas.lucro - todas.lucroAberto, 8000), 'Resultado por operação: total 43.000 = em andamento 35.000 + concluídas 8.000');
}

console.log('\nBloco 5 — PIS/COFINS/IPI resultante (direta):');
{
  const q0 = () => ({ id: 'q5', status: 'draft', fields: Object.assign({}, C.PADRAO, { tipoOp: 'direta', cliente: 'Teste', ufDestino: 'CE', txDesp: '5.4', txFrete: '5.5', pctInv: '100', icmsEnt: '1.6', icmsDest: '4', pisS: '1.65', cofS: '7.6', ipiS: '0', mkp: '0', freteUSD: '3000', seguro: '500', capatazia: '1200', transporte: '2000', siscomex: '416.46', afrmm: '500', honorarios: '1630', margemPct: '20' }),
    items: [Object.assign(C.ITEM_PADRAO(), { d: 'Máquina', ncm: '84271019', q: 2, u: 9000, p: 3000, ii: 14, ipi: 0 })], exps: [{ l: 'Armazenagem', v: 900 }] });
  const R = C.calcular(q0()), s = R.saida;
  ok(s && !s.legado, 'rascunho já calcula na regra de 06/12');
  ok(perto(s.base, s.nfProdutos - s.icms) && perto(s.icms, s.nfProdutos * 0.04), 'base = produtos − ICMS destacado (ICMS por dentro, 4%)');
  ok(perto(s.pis, s.base * 0.0165) && perto(s.cofins, s.base * 0.076), 'PIS 1,65% e COFINS 7,6% sobre a base sem ICMS');
  ok(perto(s.resultante - s.creditoAcumulado, s.pis + s.cofins + s.ipi - s.creditos) && s.resultante >= 0, 'resultante = débitos − créditos; negativa vira 0 e o resto é crédito acumulado');
  const q765 = q0(); q765.fields.cofS = '7.65';
  ok(perto(C.calcular(q765).saida.cofins, s.cofins), 'rascunho gravado com o 7,65 antigo calcula com 7,6');

  // Aprovada antes de 06/12: não muda sozinha.
  const qa = q0(); qa.status = 'ok';
  const Ra = C.calcular(qa);
  ok(Ra.saida.legado && C.pisCofinsLegadoDe(qa), 'aprovada antes de 06/12 continua na conta antiga');
  const fin = [{ _id: 'l1', op: 'OP5', tipo: 'Despesa', valor: 1234.56, status: 'Previsto' }], finAntes = JSON.stringify(fin);
  const db = { quotes: { q5: qa }, fin };
  const L = C.diferencasPisCofins(db);
  ok(L.length === 1 && L[0].id === 'q5' && perto(L[0].preco, Ra.preco) && perto(L[0].custoAntes, Ra.custoReal) && perto(L[0].custoDepois, R.custoReal, 0.05), 'a lista mostra preço aprovado, custo antes e custo pela regra nova');
  ok(qa.status === 'ok' && !qa.regraPisCofins0612 && JSON.stringify(fin) === finAntes, 'listar não grava nada');
  const r = C.aplicarRegraPisCofins(qa, 'Samir', '2026-12-07T10:00:00Z');
  const Rd = C.calcular(qa, { modo: qa.margemModo === 'brl' ? 'brl' : 'pct' });
  ok(r.ok && !Rd.saida.legado && perto(Rd.preco, Ra.preco, 0.05), 'aplicar (decisão do Samir): regra nova com o preço aprovado mantido');
  ok(perto(Rd.margem, Ra.preco - Rd.custoReal - (Rd.st || 0), 0.05) && perto(L[0].margemDepois, Rd.margem, 0.05) && qa.regraPisCofins0612.antes.custoAntes === L[0].custoAntes, 'a margem absorve a diferença; a conta anterior fica guardada na cotação');
  ok(JSON.stringify(fin) === finAntes && !C.diferencasPisCofins(db).length, 'lançamentos não mudam e a cotação sai da lista');

  // Aprovada a partir de 06/12 (por cliente): já na regra nova.
  const qm = q0(); C.adicionarCliente(qm); qm.clientes[1] = Object.assign({}, qm.clientes[0], { id: 'c2', nome: 'Outro', status: undefined });
  qm.items.push(Object.assign(C.ITEM_PADRAO(), { d: 'Peça', ncm: '84271019', q: 1, u: 5000, p: 800, ii: 14, clienteId: 'c2' }));
  qm.clientes.forEach(c => { const cc = C.calcularPorCliente(qm).clientes.find(x => x.id === c.id); Object.assign(c, C.desemSugerir(cc.q, cc.R)); });
  qm.aceitaRateioSemMedida = true;
  const ap = C.aprovarCliente(qm, qm.clientes[0].id, 'Samir', '2026-12-07T10:00:00Z');
  const rm = C.calcularPorCliente(qm);
  ok(ap.ok && qm.clientes[0].regraPisCofins0612 && !rm.clientes[0].R.saida.legado && !rm.travas.length, 'aprovar um cliente hoje grava a regra nova e o contêiner fecha sem trava');
}

console.log('\nBloco 4.1 — PTAX automática (antes das 13h, a do dia útil anterior; depois, a do dia):');
{
  const cb = require('../src/services/cambio.service');
  const br = (iso, h, m) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), h + 3, m || 0)); // hora de Brasília
  ok(cb.dataAlvo(br('2026-12-07', 12, 59)) === '2026-12-06' && cb.dataAlvo(br('2026-12-07', 13, 0)) === '2026-12-07', '12h59 → dia anterior; 13h00 → o próprio dia');
  const serie = { value: [{ dataHoraCotacao: '2026-12-03 13:09:00.0', cotacaoVenda: 5.40, cotacaoCompra: 5.39 }, { dataHoraCotacao: '2026-12-04 13:07:00.0', cotacaoVenda: 5.45, cotacaoCompra: 5.44 },
    { dataHoraCotacao: '2026-12-07 13:10:00.0', cotacaoVenda: 5.50, cotacaoCompra: 5.49 }] };
  ok(cb.interpretar(serie, br('2026-12-07', 10)).venda === 5.45, 'segunda 10h: vale a de sexta (último dia útil), mesmo que a série já traga a do dia');
  ok(cb.interpretar(serie, br('2026-12-07', 14)).venda === 5.50, 'segunda 14h: vale a de segunda');
  const db = { ptax: { rate: 5.3744, date: '29/10/2026', source: 'PTAX · Banco Central', official: true, ts: 1793297891432, manual: false } };
  ok(cb.atualizarBanco(db, cb.interpretar(serie, br('2026-12-07', 14))) && db.ptax.rate === 5.5 && db.ptax.date === '07/12/2026' && db.ptax.official, 'db.ptax parado em 29/10 (5,3744) é atualizado para a PTAX do dia');
  ok(!cb.atualizarBanco(db, cb.interpretar(serie, br('2026-12-07', 15))), 'mesma cotação: não grava de novo');
  const dm = { ptax: { rate: 5.6, manual: true, ts: Date.parse('2026-12-07T15:00:00-03:00') } };
  ok(!cb.atualizarBanco(dm, cb.interpretar(serie, br('2026-12-07', 16))) && dm.ptax.manual, 'PTAX manual informada depois da cotação oficial não é sobrescrita');
}

console.log('\nBloco 4.2–4.4 — Custeio pela PTAX do dia (simulada +5%), lançamentos intocados:');
{
  const WX = Object.assign({}, W, require('../public/hub/js/cambio-regras.js'));
  const q = { id: 'qd', status: 'ok', fields: { opNum: 'OP8', tipoOp: 'direta', ufDestino: 'CE', txFrete: '5.5', txDesp: '5', pctInv: '100', icmsEnt: '0', icmsDest: '4', pisS: '1.65', cofS: '7.6', ipiS: '0', freteUSD: '2000', seguro: '0', capatazia: '0', siscomex: '100', afrmm: '0', honorarios: '0', transporte: '0', margemPct: '20' },
    items: [{ q: 10, u: 1000, p: 1, ii: 10, ipi: 0, pis: 2.1, cofins: 9.65 }], exps: [], preco: 120000 };
  const mk = () => ({ quotes: { qd: q }, agentes: { NSL: { regra: 2 } }, fretes: [{ op: 'OP8', empresa: 'NSL' }],
    ops: [{ id: 'OP8', cliente: 'X', status: 'producao', quoteId: 'qd' }],
    fin: [{ _id: 'f1', op: 'OP8', tipo: 'Despesa', valor: 50000, status: 'Previsto', vencimento: '2026-12-20', desc: 'Fábrica', custo: 'fob' },
      { _id: 'f2', op: 'OP8', tipo: 'Despesa', valor: 11000, status: 'Previsto', vencimento: '2026-12-22', desc: 'Frete internacional NSL', custo: 'frete' }] });
  const db = mk(), antes = JSON.stringify(db.fin), ptax = 5 * 1.05;
  const c = WX.custeioOp(db, 'OP8', { ptax }), e = c.efeitoDolar, de = k => e.componentes.find(x => x.k === k);
  ok(perto(de('fob').efeito, 10000 * (ptax - 5)), 'FOB sem câmbio: US$ 10.000 × (5,25 − 5,00) = + R$ 2.500,00');
  ok(e.agente === 'NSL' && perto(e.spread, 0.025) && perto(de('frete').efeito, 2000 * (ptax * 1.025 - 5.5)), 'frete NSL: US$ 2.000 × (PTAX × 1,025 − 5,50 da cotação)');
  ok(!de('impostos').fixo && de('impostos').efeito > 0, 'impostos sem DUIMP sobem com a base aduaneira');
  ok(perto(c.projetado, c.linhas.reduce((a, l) => a + l.projetado, 0)) && perto(e.total, c.linhas.reduce((a, l) => a + l.efeitoDolar, 0)), 'o efeito está na coluna Projetado, por classe, e soma o total');
  ok(JSON.stringify(db.fin) === antes, 'nenhum lançamento do Financeiro mudou');
  const db2 = mk(); db2.hubCambio = [{ op: 'OP8', status: 'fechado', valorME: 10000, taxa: 5.1 }]; db2.fin[1].status = 'Realizado'; db2.fin[1].liquidadoEm = '2026-12-01';
  db2.ops[0].duimpDados = null;
  const e2 = WX.custeioOp(db2, 'OP8', { ptax }).efeitoDolar;
  ok(e2.componentes.find(x => x.k === 'fob').fixo && e2.componentes.find(x => x.k === 'frete').fixo, 'câmbio fechado congela o FOB; frete pago congela o frete');
}

console.log('\nBloco 2 — Contêiner com espaço morto:');
{
  const WX = Object.assign({}, W, require('../public/hub/js/cambio-regras.js'), require('../public/hub/js/fin-regras.js'));
  const mk = () => ({ quotes: {}, ops: [{ id: 'OP26', papel: 'mae', status: 'producao' }, { id: 'OP26.1', maeId: 'OP26', cliente: 'Diagonal', status: 'producao', m3: 120 }, { id: 'OP26.2', maeId: 'OP26', cliente: 'Neto', status: 'producao', m3: 40 }],
    fin: [{ _id: 'r1', op: 'OP26.1', tipo: 'Receita', valor: 100000, status: 'Previsto', vencimento: '2026-12-20' }, { _id: 'r2', op: 'OP26.2', tipo: 'Receita', valor: 45000, status: 'Previsto', vencimento: '2026-12-20' },
      { _id: 'd1', op: 'OP26.1', tipo: 'Despesa', valor: 60000, status: 'Realizado', liquidadoEm: '2026-11-01', vencimento: '2026-11-01', custo: 'fob' },
      { _id: 'd2', op: 'OP26.2', tipo: 'Despesa', valor: 26000, status: 'Realizado', liquidadoEm: '2026-11-01', vencimento: '2026-11-01', custo: 'fob' }] });
  const db = mk(), finAntes = JSON.stringify(db.fin);
  ok(WX.custoConteinerDe(db, db.ops[0]).modo === 'm3', 'padrão: rateio por m³');
  const sim = WX.simularCustoConteiner(db, 'OP26', 'absorve', 'OP26.1');
  ok(sim && !db.ops[0].custoConteiner && perto(sim.total.lancadoAntes, sim.total.lancadoDepois) && perto(sim.total.lancadoAntes, (100000 - 60000) + (45000 - 26000)), 'simular mostra antes/depois e não grava; pelos lançamentos o total do contêiner é igual nos dois modos');
  const r = WX.definirCustoConteiner(db, 'OP26', 'absorve', 'OP26.1', 'Samir', '2026-12-07T10:00:00Z');
  ok(r.ok && WX.custoConteinerDe(db, db.ops[0]).filha === 'OP26.1' && JSON.stringify(db.fin) === finAntes, 'confirmado: grava o modo (b) com a filha principal, sem mexer em lançamento');
  ok(WX.definirCustoConteiner(db, 'OP26', 'm3', null, 'Samir').ok && WX.definirCustoConteiner(db, 'OP26', 'absorve', 'OP26.1', 'Samir').ok && db.ops[0].custoConteinerHist.length === 3, 'trocar e voltar fica no histórico da mãe');
  const db2 = mk(); ok(WX.marcarOP26EspacoMorto(db2, '2026-12-07T10:00:00Z') && db2.ops[0].custoConteiner.filha === 'OP26.1' && !WX.marcarOP26EspacoMorto(db2) && JSON.stringify(db2.fin) === finAntes, 'OP26 marcada uma vez no modo (b) com a OP26.1, sem recalcular lançamentos');
  const tot = WX.carteiraOps(db2, 'todas', 'todas', '2026-12-07').total.lucro;
  ok(perto(tot, 59000), 'Carteira: total do contêiner continua o dos lançamentos (R$ 59.000 no exemplo)');
}

console.log('\nBloco 4.6 — Classe de custo é campo; a descrição só sugere:');
{
  const db = { ops: [{ id: 'OP7', status: 'transito' }], fin: [
    { _id: 'a', op: 'OP7', tipo: 'Despesa', valor: 900, desc: 'Frete internacional (inclui DIFAL do agente)' },
    { _id: 'b', op: 'OP7', tipo: 'Despesa', valor: 300, desc: 'Despachante', custo: 'porto' },
    { _id: 'c', op: 'OP7', tipo: 'Receita', valor: 5000, desc: 'Parcela 1' },
    { _id: 'd', op: 'WindGate', tipo: 'Despesa', valor: 50, desc: 'Café' }] };
  ok(W.exigeClasse(db, db.fin[0]) && !W.exigeClasse(db, db.fin[2]) && !W.exigeClasse(db, db.fin[3]), 'obrigatória só em despesa de operação (não em receita nem em despesa da empresa)');
  ok(W.sugerirClasse(db.fin[0]) === 'impVenda' && !W.temClasse(db.fin[0]), 'a descrição só sugere (aqui sugeriria "imposto de venda" por citar DIFAL) — o lançamento continua sem classe');
  const sc = W.semClasseNaOp(db, 'OP7');
  ok(sc.length === 1 && sc[0]._id === 'a', 'aviso na operação: 1 lançamento sem classe');
  db.fin[0].custo = 'frete';
  ok(W.classeDe(db.fin[0]) === 'frete' && !W.semClasseNaOp(db, 'OP7').length, 'escolhida a classe, ela decide (frete inteiro no frete) e o aviso some');
}

console.log(`\n${passou} verificações passaram, ${falhou} falharam.`);
process.exit(falhou ? 1 : 0);
