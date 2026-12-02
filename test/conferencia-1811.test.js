/**
 * Conferência de 18/11/2026 (Parte 1 do prompt do Samir): caixa pelos extratos, mesma conta de resultado em
 * todas as telas, margem s/ receita e alerta de margem só em cotação.
 */
const W = Object.assign({}, require('../public/hub/js/regras.js'), require('../public/hub/js/comex.js'), require('../public/hub/js/fin-regras.js'));
let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✅ ' + m); } else { falhou++; console.error('  ❌ ' + m); } };
const perto = (a, b) => Math.abs(a - b) < 0.01;

console.log('\nCaixa hoje = último extrato de cada conta (item 6):');
{
  const db = {
    hubPainel: {}, settings: {},
    hubExtratos: [
      { _id: 'e1', contaId: 'sf', empresa: 'WindGate', banco: 'Santander', mes: '2026-10', saldo: 90000 },
      { _id: 'e2', contaId: 'sf', empresa: 'WindGate', banco: 'Santander', mes: '2026-11', saldo: 30000, em: '2026-11-17T10:00:00Z' },
      { _id: 'e3', contaId: 'jet', empresa: 'JeT', banco: 'Itaú', mes: '2026-11', saldo: 10000, em: '2026-11-17T11:00:00Z' },
      { _id: 'e4', contaId: 'xp', empresa: 'WindGate', banco: 'XP', mes: '2026-09', saldo: 3000 }],
    fin: [
      { _id: 'r1', tipo: 'Receita', valor: 800000, status: 'Realizado', liquidadoEm: '2026-08-01', vencimento: '2026-08-01' },
      { _id: 'p1', tipo: 'Despesa', valor: 50000, status: 'Previsto', vencimento: '2026-11-10' }]
  };
  const c = W.caixaHoje(db, 'todas', '2026-11-18');
  ok(perto(c.total, 43000) && c.contas.length === 3, 'soma o último extrato de cada conta: 30 + 10 + 3 = R$ 43 mil (nunca "recebido − pago")');
  ok(c.contas.find(x => x.contaId === 'sf').data === '2026-11-17' && c.maisAntigo === '2026-09-30', 'cada conta com a data do extrato; a mais antiga aparece');
  ok(c.distorcido && c.vencidosSemBaixa === 1, 'vencido sem baixa: "pode estar distorcido"');
  ok(perto(W.caixaHoje(db, 'JeT', '2026-11-18').total, 10000), 'filtro JeT');
  ok(!W.caixaHoje({ hubExtratos: [], fin: [] }, 'todas', '2026-11-18').temExtrato, 'sem extrato: sem número inventado');
}

console.log('\nCaixa hoje = extrato + movimentos lançados depois (02/12):');
{
  const contas = [{ id: 'san', empresa: 'WindGate', banco: 'Santander', nome: '4279' }, { id: 'ita', empresa: 'JeT', banco: 'Itaú', nome: '1338' }, { id: 'icms', empresa: 'WindGate', banco: 'Conta gráfica', nome: 'ICMS AL', tipo: 'outro' }];
  const novembro = () => ({
    hubPainel: { _fiscal: { contas } }, settings: {},
    hubExtratos: [
      { _id: 'es', contaId: 'san', empresa: 'WindGate', banco: 'Santander', mes: '2026-11', saldo: 191647.46, saldoInicial: 43763.46, em: '2026-12-01T10:00:00Z',
        transacoes: [{ data: '2026-11-28', valor: 147884, memo: 'recebimento', lancId: 'rNov' }] },
      { _id: 'ei', contaId: 'ita', empresa: 'JeT', banco: 'Itaú', mes: '2026-11', saldo: 80915.34, saldoInicial: 80918.53, em: '2026-12-01T10:00:00Z', transacoes: [] }],
    fin: [
      { _id: 'rNov', tipo: 'Receita', valor: 147884, status: 'Realizado', liquidadoEm: '2026-11-28', vencimento: '2026-11-28', contaId: 'san' },
      // Dezembro, já pago: SF sem contaId cai na única conta de banco da SF (Santander); a conta gráfica de ICMS não é caixa.
      { _id: 'p1', tipo: 'Despesa', valor: 82706.02, status: 'Realizado', liquidadoEm: '2026-12-01', vencimento: '2026-12-01', empresa: 'WindGate' },
      { _id: 'p2', tipo: 'Despesa', valor: 48854.98, status: 'Realizado', liquidadoEm: '2026-12-01', vencimento: '2026-12-01', empresa: 'WindGate', contaId: 'san' },
      { _id: 'r2', tipo: 'Receita', valor: 10000, status: 'Realizado', liquidadoEm: '2026-12-02', vencimento: '2026-12-02', empresa: 'WindGate' },
      { _id: 'rj', tipo: 'Receita', valor: 2100, status: 'Realizado', liquidadoEm: '2026-12-01', vencimento: '2026-12-01', empresa: 'JeT', contaId: 'ita' },
      { _id: 'icms', tipo: 'Despesa', valor: 3284.41, status: 'Realizado', liquidadoEm: '2026-12-02', vencimento: '2026-12-02', empresa: 'WindGate', contaId: 'icms' },
      // Agendado: baixado com data de 05/12 — não está no caixa de hoje, sai no dia 05 na projeção.
      { _id: 'ag', tipo: 'Despesa', valor: 1000, status: 'Realizado', liquidadoEm: '2026-12-05', vencimento: '2026-12-05', empresa: 'WindGate', contaId: 'san' },
      { _id: 'ab', tipo: 'Despesa', valor: 5000, status: 'Previsto', vencimento: '2026-12-20', empresa: 'WindGate' }]
  });
  const db = novembro(), c = W.caixaHoje(db, 'todas', '2026-12-02');
  const san = c.contas.find(x => x.contaId === 'san'), ita = c.contas.find(x => x.contaId === 'ita');
  ok(perto(san.saldoExtrato, 191647.46) && perto(san.saidas, 131561) && perto(san.entradas, 10000) && perto(san.saldo, 70086.46), 'Santander: extrato 191.647,46 − 131.561,00 pagos + 10.000 recebidos depois de 30/11 = 70.086,46');
  ok(perto(ita.saldo, 83015.34) && perto(c.total, 153101.80) && perto(c.totalExtratos, 272562.80), 'Itaú 80.915,34 + 2.100 = 83.015,34; caixa 153.101,80 (não os 272.562,80 só dos extratos)');
  ok(san.nMovimentos === 3 && c.nMovimentos === 4 && /extrato de 30\/11/.test(W.composicaoCaixa(c)) && /lançado\(s\) depois/.test(W.composicaoCaixa(c)), 'composição: "extrato de 30/11 … − … em 4 movimento(s) lançado(s) depois"');
  ok(c.agendados.length === 1 && c.agendados[0]._id === 'ag' && c.semConta.n === 0, 'baixado com data futura não entra no caixa de hoje; conta gráfica de ICMS não é caixa nem "sem conta"');
  ok(!c.distorcido && c.vencidosSemBaixa === 0, 'sem vencido sem baixa: nada de "pode estar distorcido"');
  ok(perto(ita.dif, 3.19) && perto(ita.sistemaNoExtrato, 80918.53) && san.dif === 0 && c.diferencas.length === 1, 'Itaú: sistema 80.918,53 × banco 80.915,34 no extrato = diferença de R$ 3,19 (o Santander bate)');
  const m = W.caixaDoMes(db, 'todas', '2026-12-02');
  ok(perto(m.caixa.total, 153101.80) && perto(m.fimMes, 153101.80 - 5000 - 1000) && perto(m.agendadoMes, -1000), 'Fim do mês parte do caixa corrigido: 153.101,80 − 5.000 em aberto − 1.000 agendado');
  const d4 = m.serie.find(x => x.data === '2026-12-04'), d5 = m.serie.find(x => x.data === '2026-12-05');
  ok(perto(m.serie[0].saldo, 153101.80) && perto(d4.saldo, 153101.80) && perto(d5.saldo, 152101.80), 'gráfico dia a dia: começa no caixa corrigido e o agendado sai no dia 05');
  // Vencido sem baixa: aí sim o aviso aparece.
  db.fin.push({ _id: 'vx', tipo: 'Despesa', valor: 700, status: 'Previsto', vencimento: '2026-11-25', empresa: 'WindGate' });
  ok(W.caixaHoje(db, 'todas', '2026-12-02').distorcido, 'com vencido sem baixa: "pode estar distorcido"');

  // Extrato de dezembro chega (até 02/12) e concilia os pagamentos: ele vira a base e nada conta duas vezes.
  const db2 = novembro();
  db2.hubExtratos.push({ _id: 'es12', contaId: 'san', empresa: 'WindGate', banco: 'Santander', mes: '2026-12', de: '2026-12-01', ate: '2026-12-02', saldo: 70086.46, saldoInicial: 191647.46, em: '2026-12-02T18:00:00Z',
    transacoes: [{ data: '2026-12-01', valor: -82706.02, lancId: 'p1' }, { data: '2026-12-01', valor: -48854.98, lancId: 'p2' }, { data: '2026-12-02', valor: 10000, lancId: 'r2' }] });
  db2.fin.push({ _id: 'p3', tipo: 'Despesa', valor: 400, status: 'Realizado', liquidadoEm: '2026-12-02', vencimento: '2026-12-02', empresa: 'WindGate', contaId: 'san' });
  const c2 = W.caixaHoje(db2, 'todas', '2026-12-02'), san2 = c2.contas.find(x => x.contaId === 'san');
  ok(san2.extratoId === 'es12' && perto(san2.saldoExtrato, 70086.46) && san2.nMovimentos === 0 && perto(san2.saldo, 70086.46), 'novo extrato vira a base; os conciliados não somam de novo; lançamento do mesmo dia do extrato não é "depois"');
  ok(perto(san2.dif, -400), 'o lançado no sistema que o banco não mostra aparece na diferença sistema × banco (− R$ 400)');
  db2.fin.push({ _id: 'p4', tipo: 'Despesa', valor: 250, status: 'Realizado', liquidadoEm: '2026-12-03', vencimento: '2026-12-03', empresa: 'WindGate', contaId: 'san' });
  const san2b = W.caixaHoje(db2, 'todas', '2026-12-03').contas.find(x => x.contaId === 'san');
  ok(san2b.nMovimentos === 1 && perto(san2b.saldo, 69836.46), 'no dia seguinte, o pagamento de 03/12 entra sobre o extrato de 02/12');
  // Extrato com o movimento ainda não vinculado ao lançamento (o lançamento tem data de 03/12, o banco debitou 02/12): não conta duas vezes.
  const db4 = novembro();
  db4.hubExtratos.push({ _id: 'es12b', contaId: 'san', empresa: 'WindGate', banco: 'Santander', mes: '2026-12', de: '2026-12-01', ate: '2026-12-02', saldo: 100000, saldoInicial: 191647.46, em: '2026-12-02T18:00:00Z',
    transacoes: [{ data: '2026-12-02', valor: -48854.98, memo: 'PUCOMEX' }] });
  db4.fin.find(l => l._id === 'p2').liquidadoEm = '2026-12-03';
  const san4 = W.caixaHoje(db4, 'todas', '2026-12-03').contas.find(x => x.contaId === 'san');
  ok(san4.nMovimentos === 0 && perto(san4.saldo, 100000), 'movimento solto do extrato com o mesmo valor (até 3 dias) = lançamento já no saldo do banco: não soma de novo');
  // Pagamento lançado com data de 01/12 mas que o banco debitou em 30/11 (já no extrato de novembro, conciliado): não conta duas vezes.
  const db3 = novembro();
  db3.hubExtratos[0].transacoes.push({ data: '2026-11-30', valor: -48854.98, lancId: 'p2' }); db3.hubExtratos[0].saldo = Math.round((191647.46 - 48854.98) * 100) / 100;
  const san3 = W.caixaHoje(db3, 'todas', '2026-12-02').contas.find(x => x.contaId === 'san');
  ok(perto(san3.saldo, 70086.46) && san3.nMovimentos === 2, 'conciliado no extrato anterior com data do lançamento depois dele: fica só no extrato (sem contar duas vezes)');
  ok(perto(W.caixaHoje(db, 'JeT', '2026-12-02').total, 83015.34), 'filtro JeT: só o Itaú com os movimentos dele');
}

console.log('\nResultado 12 meses pela conta das operações (item 7):');
{
  const db = {
    ops: [{ id: 'OP26', status: 'producao', criadaEm: '2026-09-01' }, { id: 'OP10', status: 'concluida', criadaEm: '2024-01-01' }],
    opStatusHist: [{ op: 'OP26', para: 'contrato', em: '2026-09-02' }],
    fin: [
      { _id: 'a', op: 'OP26', tipo: 'Receita', valor: 500000, vencimento: '2027-02-01', status: 'Previsto' },
      { _id: 'b', op: 'OP26', tipo: 'Despesa', valor: 400000, vencimento: '2026-10-01', status: 'Realizado', liquidadoEm: '2026-10-01' },
      { _id: 'c', op: 'OP10', tipo: 'Receita', valor: 90000, vencimento: '2024-03-01', status: 'Realizado', liquidadoEm: '2024-03-01' },
      { _id: 'f', tipo: 'Despesa', valor: 30000, vencimento: '2026-10-05', status: 'Realizado', liquidadoEm: '2026-10-05', fixo: true }]
  };
  const s = W.saudeFinanceira(db, '2026-11-18', 'todas');
  const rop = W.resultadoPorOp(db, 'todas').find(r => r.op === 'OP26');
  ok(perto(s.lucroOps12, rop.resultado) && perto(s.lucroOps12, 100000), 'lucro das operações = o mesmo número do Resultado por operação (R$ 100 mil)');
  ok(perto(s.resultado12, 70000), 'resultado 12 meses = 100 − 30 de fixas = R$ 70 mil (antes dava negativo: custo de out × receita de fev)');
  ok(s.resultadoCompetencia12 < 0, 'a visão por competência continua disponível, mas não é mais o card');
  ok(perto(rop.margem, 0.2), 'margem s/ receita: 100 ÷ 500 = 20% (s/ custo daria 25%)');
}

console.log('\nAlerta de margem só em cotação (item 7 e Parte 4):');
{
  const mk = st => ({ users: { samir: { perfil: 'diretoria' } }, docs: [], hubCambio: [], quotes: {},
    ops: [{ id: 'OP26.1', status: st, cliente: 'Diagonal', modalidade: 'encomenda', custeio: { previsto: { fob: 120000 } } }],
    fin: [{ _id: 'r', op: 'OP26.1', tipo: 'Receita', valor: 100000, vencimento: '2026-12-01', status: 'Previsto' }] });
  const tem = st => W.excecoes(mk(st), 'samir', '2026-11-18').some(x => x.tipo === 'margem');
  ok(tem('cotacao'), 'em cotação, margem abaixo de 10% aparece (ainda dá para decidir)');
  ok(!tem('producao'), 'depois do contrato, sai da Torre');
}

console.log(`\n${passou} verificações passaram, ${falhou} falharam.`);
process.exitCode = falhou ? 1 : 0;
