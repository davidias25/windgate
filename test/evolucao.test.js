/**
 * Melhorias de 2027: carteira, avaliação, portal do cliente, prazo por modal, dados e comprovantes,
 * receita separada, funil sem simulações, radar Logcomex, metas e bônus. Contas conferidas à mão.
 */
process.env.SUPABASE_DISABLED = '1';
const W = Object.assign({}, require('../public/hub/js/regras.js'), require('../public/hub/js/comex.js'), require('../public/hub/js/evolucao-regras.js'));
const portal = require('../src/services/portal.service'), acesso = require('../src/services/acesso.service'), { mesclarDB } = require('../src/services/db-merge.service');
let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✅ ' + m); } else { falhou++; console.error('  ❌ ' + m); } };
const H = '2026-12-27';
const R = (id, op, v, d, real, x) => Object.assign({ _id: id, op, tipo: 'Receita', valor: v, vencimento: d, status: real ? 'Realizado' : 'Previsto', liquidadoEm: real ? d : null, desc: 'recebimento' }, x || {});
const D = (id, op, v, d, real, x) => Object.assign(R(id, op, v, d, real, x), { tipo: 'Despesa' });
const banco = () => ({
  users: { samir: { nome: 'Samir' }, davi: { nome: 'Davi' }, ivina: { nome: 'Ívina' }, matheus: { nome: 'Matheus' } },
  crm: [{ _id: 'c1', empresa: 'Construtora Exemplo', segmento: 'Construção civil', end: { cidade: 'Fortaleza', uf: 'CE' }, origem: 'Indicação', perfil: { trato: 'Formal' } }, { _id: 'c2', empresa: 'Loja Antiga' }, { _id: 'c3', empresa: 'Estudo Só' }, { _id: 'c4', empresa: 'Lead Frio' }, { _id: 'c5', empresa: 'Quase Cliente' }],
  ops: [{ _id: 'o1', id: 'OP50', cliente: 'Construtora Exemplo', status: 'embarcado', contratoEm: '2026-08-01', eta: '2027-01-08', etaAnterior: '2027-01-02', etaMotivoCliente: 'Escala extra', navio: 'MSC TESTE', origemPorto: 'Tianjin', destinoPorto: 'Pecém', containers: [{ numero: 'MSCU1234567' }], portalNovidades: [{ em: '2026-12-10T10:00:00Z', texto: 'Embarcou', fotos: ['https://x/1.jpg', 'javascript:alert(1)'] }] },
    { _id: 'o2', id: 'OP40', cliente: 'Construtora Exemplo', status: 'entregue', contratoEm: '2026-05-01', entregueEm: '2026-08-15', containers: [{ numero: 'MSCU7654321' }] },
    { _id: 'o3', id: 'OP41', cliente: 'Loja Antiga', status: 'concluida', contratoEm: '2026-01-10', entregueEm: '2026-05-28', modalFrete: 'LCL' },
    { _id: 'o4', id: 'EI360-01', cliente: 'Estudo Só', status: 'entregue', contratoEm: '2026-03-01' }, { _id: 'o5', id: 'ASS201', cliente: 'Assessorada', status: 'producao', contratoEm: '2026-12-01', valorCargaBRL: 500000 }],
  crmOps: [{ _id: 'n1', clienteId: 'c5', titulo: 'OP60 · Escoras', fase: 'proposta', valor: 100, atualizadoEm: '2026-12-20T00:00:00Z' }, { _id: 'n2', clienteId: 'c5', titulo: 'OP60 · Escoras opção 2', fase: 'proposta', valor: 120, atualizadoEm: '2026-12-10T00:00:00Z' }, { _id: 'n3', clienteId: 'c5', titulo: 'OP60 · SIMULAÇÃO custo', fase: 'proposta', valor: 90 }, { _id: 'n4', clienteId: 'c4', titulo: 'Contêiner', fase: 'lead' }],
  fin: [R('a', 'OP50', 1000, '2026-08-05', true, { desc: 'acordo interno R$ 1.000, margem 20%' }), R('b', 'OP50', 2000, '2027-01-09', false, { descCliente: 'Parcela da chegada' }), D('c', 'OP50', 700, '2026-08-10', true, { comp: 'https://a.supabase.co/storage/v1/x.pdf' }),
    R('d', 'ASS201', 300, '2026-12-14', true), R('e', 'EI360-01', 50, '2026-03-02', true), R('f', 'WindGate', 9999, '2026-03-02', true), R('g', 'OP40', 5000, '2026-08-16', true), D('h', 'OP40', 3500, '2026-08-16', true)],
  docs: [{ _id: 'd1', op: 'OP50', nome: 'Invoice comercial', link: 'https://x/i.pdf' }, { _id: 'd2', op: 'OP50', nome: 'Contrato com o cliente', link: 'https://x/c.pdf' }, { _id: 'd3', op: 'OP50', nome: 'Custos OP50 planilha.xlsx', link: 'https://x/k.xlsx' }, { _id: 'd4', op: 'OP50', nome: 'BL final', link: 'https://x/b.pdf', liberadoCliente: true }],
  fretes: [{ _id: 'f1', op: 'OP51', rota: "Tianjin → Pecém · 2x40'HC · MSC", modal: 'FCL', status: 'Fechado' }], opStatusHist: [], checklists: {}, quotes: {}, qindex: [], hubPainel: {}, settings: {}, agendaTasks: [], hubRecados: [] });

console.log('\nReceita e prazo:');
{ const db = banco(), r = W.receitasSeparadas(db, 2026);
  ok(r.linhas.trading === 6000 && r.linhas.assessoria === 300 && r.linhas.estudo === 50 && r.total === 6350, 'trading 6.000, assessoria 300, estudo 50; dinheiro sem operação fica fora');
  ok(r.volume.vendido === 8000 && r.volume.total === 508000, 'volume sob gestão soma o vendido (8.000) e a carga da assessoria (500.000)');
  const p = id => W.prazoTotal(db, db.ops.find(o => o.id === id), H);
  ok(p('OP40').dias === 106 && p('OP40').meta === 110 && p('OP40').sit === 'atencao', 'FCL: 106 dias, dentro de 110, acima da meta interna de 100');
  ok(p('OP41').dias === 138 && p('OP41').meta === 130 && p('OP41').sit === 'estourado', 'LCL: 138 dias estoura 130');
  ok(W.modalDaOp(db, { id: 'X', maeId: 'OP26', containers: [{ numero: 'A' }] }) === 'LCL', 'contêiner compartilhado usa a meta de LCL');
  const q = W.painelPrazos(db, H); ok(q.medidas === 2 && q.noPrazo === 1 && q.abertasEstouradas[0].op === 'OP50', 'uma de duas no prazo; OP50 aberta já passou de 110'); }

console.log('\nDados e comprovantes:');
{ const db = banco(); db.ops.push({ id: 'OP51', cliente: 'Loja Antiga', status: 'embarcado', contratoEm: '2026-11-01' });
  const c = W.completudeOp(db, db.ops[5]);
  ok(c.sugestoes.origemPorto === 'Tianjin' && c.sugestoes.destinoPorto === 'Pecém' && c.sugestoes.modalFrete === 'FCL', 'porto e modal sugeridos pela cotação de frete fechada');
  ok(c.faltam.map(x => x.k).join() === 'origem,destino,conteiner,eta', 'falta porto, contêiner e previsão');
  ok(W.lerRota('Tianjin (cntsn) → Pecém (brpec) · 2x40\'HC').origem === 'Tianjin' && W.lerRota('x').origem === '', 'código do porto entre parênteses sai; rota sem seta não inventa');
  const m = W.comprovantesDoMes(db, '2026-08'); ok(m.total === 4 && m.com === 1 && m.pct === 25 && m.valorSem === 9500, 'agosto: 1 de 4 com comprovante, R$ 9.500 sem'); }

console.log('\nCarteira e funil:');
{ const db = banco(), k = W.carteira(db, H), s = n => k.clientes.find(x => x.c._id === n).seg;
  ok(s('c1') === 'ativo' && s('c2') === 'inativo' && s('c3') === 'estudo' && s('c4') === 'contato' && s('c5') === 'negociando', 'cada cliente no grupo certo');
  ok(k.jaImportaram === 2 && k.recorrentes === 1 && k.estudoSemImportar === 1 && k.semCadastro.join() === 'Assessorada', 'contagens e operação sem cadastro');
  ok(!k.clientes[0].faltam.length && k.clientes[1].faltam.includes('perfil'), 'ficha completa e incompleta');
  const f = W.funilLimpo(db); ok(f.simulacoes.length === 1 && f.alternativas.length === 1 && f.principais.map(n => n._id).sort().join() === 'n1,n4', 'simulação e versão antiga saem da conta');
  ok(!W.ehSimulacao({ titulo: 'Contêiner para testes de solo' }) && !W.ehSimulacao({ titulo: 'Simulação', simulacao: false }), 'não confunde "testes" e respeita a marca manual'); }

console.log('\nPortal do cliente:');
{ const db = banco(), p = portal.dados(db, W, { op: 'OP50', tipo: 'cliente' }), txt = JSON.stringify(p);
  ok(!/acordo interno|margem|recebimento/.test(txt), 'anotação interna do lançamento não vaza para o cliente');
  ok(p.visao.financeiro.parcelas[0].desc === '1ª parcela' && p.visao.suaVez.titulo === 'Parcela da chegada' && p.visao.suaVez.valor === 2000, 'parcelas com texto para o cliente e o próximo passo dele');
  ok(p.visao.etapas.find(e => e.sit === 'agora').k === 'embarcado' && p.visao.previsaoMudou.de === '2027-01-02' && p.visao.viagem.navio === 'MSC TESTE', 'etapa atual, mudança de previsão com motivo e navio');
  ok(p.visao.novidades[0].fotos.length === 1 && p.visao.documentos.length === 1, 'só foto https e só documento liberado');
  const dz = portal.dados(db, W, { op: 'OP50', tipo: 'despachante' }); ok(dz.documentos.map(d => d.nome).join() === 'Invoice comercial,BL final', 'despachante não recebe contrato do cliente nem planilha de custo');
  const t0 = Date.parse('2026-12-01'), t = portal.gerar('OP50', 'cliente', 0, t0); ok(portal.ler(t, t0 + 200 * 864e5) && !portal.ler(portal.gerar('OP50', 'fornecedor', 0, t0), t0 + 200 * 864e5), 'link do cliente vale a operação inteira; os outros, 60 dias');
  db.ops[0].portalVersao = { cliente: 2 }; ok(!portal.dados(db, W, portal.ler(t, t0)) && portal.dados(db, W, portal.ler(portal.gerar('OP50', 'cliente', 0, t0, 2), t0)), 'link trocado: o antigo para, o novo abre');
  const e = W.portalCliente(db, db.ops[1], H); ok(e.avaliacao && e.avaliacao.perguntas.length === 8 && !/peso|"nota"/.test(JSON.stringify(e)), 'depois da entrega abre a avaliação, sem peso nem nota');
  ok(W.semNoticia(banco(), H)[0].op === 'ASS201' && W.semNoticia(banco(), H).find(x => x.op === 'OP50').dias === 17, 'dias sem notícia contados'); }

console.log('\nAvaliação:');
{ const tudo = { prazo: 'prazo', avisos: 'sempre', custo: 'igual', produto: 'perfeita', documentos: 'tudo', valeu: 'muito', recompra: '3m', indica: 'sim' };
  ok(W.notaAvaliacao(tudo).nota === 100 && W.notaAvaliacao(tudo).faixa === 'encantado', 'tudo certo: 100');
  const x = W.notaAvaliacao(Object.assign({}, tudo, { prazo: 'pouco', avisos: 'perguntei' })); ok(x.nota === 76 && x.faixa === 'satisfeito' && x.criticos.join() === 'avisos', 'atraso curto e pouco aviso: 76 (tira 10 e 14)');
  ok(W.notaAvaliacao(Object.assign({}, tudo, { produto: 'ruim' })).faixa === 'recuperar', 'produto errado sempre vai para recuperar');
  const l = W.lerAvaliacao({ respostas: { prazo: 'hack', avisos: 'sempre' }, melhorar: '<b>oi</b>' }); ok(!l.respostas.prazo && l.faltam.includes('prazo') && l.melhorar === 'boi/b', 'resposta inventada é descartada e o texto vem limpo'); }

console.log('\nRadar, metas e bônus:');
{ const db = banco(), l = W.lerTabelaRadar('RAZAO SOCIAL\tCNPJ RAIZ\tUF\tNCM\tFOB TOTAL USD\tTOTAL OPERACOES\tPAIS\nAlfa Ltda\t12.345.678\tPE\t73.084.000\tUS$ 1.234,56\t3\tCHINA\nSF TRADING LTDA\t58.762.606\tAL\t84743100\tUS$ 1\t1\tCHINA');
  ok(l.itens[0].fobUSD === 1234.56 && l.itens[0].ncm === '73084000' && l.itens[0].cnpj === '12345678', 'tabela da Logcomex lida com número brasileiro');
  ok(W.novosDoRadar(db, l.itens).length === 1, 'a própria SF não entra na lista'); db.hubRadar = l.itens; ok(!W.novosDoRadar(db, l.itens).length, 'colar de novo não duplica');
  ok(W.missaoDoDia('Matheus', '2026-12-28').pessoa === 'Matheus' && !W.missaoDoDia('Matheus', '2026-12-27') && W.missaoDoDia('Ivina', '2026-12-28').pessoa === 'Ívina', 'tarefa em dia útil; domingo não');
  ok(W.retornoRadar(db, '2027-03-10').custo === 12000 && W.retornoRadar(db, H).custo === 0, 'custo começa em janeiro de 2027');
  const g = W.margemDoTrimestre(db, '2026-T3'); ok(g.margem === 1500 && g.prontas.length === 1, 'margem do trimestre: só operação entregue e baixada');
  const b = W.bonusTrimestre({ margem: 500000, meta: 440000, placares: [{ nome: 'A', pct: 1 }, { nome: 'B', pct: .5 }, { nome: 'C', pct: .8 }] });
  ok(b.bolo === 3000 && b.pessoas[0].total === 1000 && b.pessoas[1].total === 500 && b.pessoas[2].total === 900 && b.volta === 600, 'bolo de 3.000: 1.000, 500 e 900; 600 voltam para a empresa');
  ok(W.bonusTrimestre({ margem: 1, meta: 2, placares: [{ nome: 'A', pct: 1 }] }).pago === 0, 'abaixo da meta não paga'); }

console.log('\nAcesso e gravação:');
{ const db = Object.assign(banco(), { hubMetasFin: [{ _id: 'bonus-2027-T1', meta: 1 }], hubAvaliacoes: [{ _id: 'av1', op: 'OP40', respostas: {} }] });
  ok(!acesso.paraLeitura(db, 'ivina').hubMetasFin && !!acesso.paraLeitura(db, 'samir').hubMetasFin, 'meta de margem não vai para quem não vê financeiro');
  const m = mesclarDB(db, { hubAvaliacoes: [{ _id: 'av2', op: 'OP41' }] }); ok(m.hubAvaliacoes.length === 2, 'avaliações de duas pessoas se somam, sem apagar'); }

(async () => {
console.log('\nComprovante original:');
const wa = require('../src/services/whatsapp.service'), wm = require('../src/services/webmail.service'), sb = require('../src/integrations/supabase.service'), A = require('../src/services/mcp-acoes.service');
let subiu = null; const fs = require('fs');
sb.storageAtivo = () => true; sb.uploadParaSupabase = async (tmp, nome, mime) => { subiu = { nome, mime, bytes: fs.readFileSync(tmp).length }; return { publicUrl: 'https://s/' + nome }; };
wa.anexo = async () => ({ mime: 'image/jpeg', nome: '', buffer: Buffer.alloc(250000, 1) });
wm.anexo = async () => ({ mime: 'application/octet-stream', nome: 'comprovante.pdf', buffer: Buffer.from('%PDF-1.4 x') });
const tool = { fn: async (a, db) => (await A.executar('fin_anexar', a, db)).resposta };
const db = banco(), up = async a => (await A.executar('arquivo_subir', a, db)).resposta;
const s1 = await up({ whatsapp: { conversa: 'x@g.us', id: '1' } }), r1 = await tool.fn({ id: 'g', tipo: 'comprovante', link: s1.link }, db);
ok(s1.ok && !r1.erro && subiu.bytes === 250000 && subiu.mime === 'image/jpeg', 'o original do WhatsApp vai para o Hub sem reduzir e entra no lançamento');
const s2 = await up({ email: { uid: 5 } }), r2 = await tool.fn({ id: 'h', tipo: 'comprovante', link: s2.link }, db); ok(s2.ok && !r2.erro && /comprovante\.pdf$/.test(subiu.nome), 'anexo de e-mail entra no lançamento');
console.log(`\n${passou} ok, ${falhou} falha(s)\n`); process.exit(falhou ? 1 : 0);
})();
