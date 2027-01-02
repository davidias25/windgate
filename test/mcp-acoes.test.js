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
  hubRecados: [], crm: [{ _id: 'c1', empresa: 'Construtora X', nome: 'Lucas Andrade', fone: '85 99999-1111' }],
  crmOps: [{ _id: 'n1', clienteId: 'c1', titulo: 'Escoras', fase: 'cotacao', atividades: [] }, { _id: 'n2', clienteId: 'c1', titulo: 'Escoras (repetido)', fase: 'lead', atividades: [] }],
  qindex: [], quotes: {}, checklists: {}, opStatusHist: [], docs: [], fretes: [], hubFornecedores: [],
  hubExtratos: [{ _id: 'e1', contaId: 'cS', empresa: 'WindGate', mes: '2026-12', saldoInicial: 1000, saldo: 700, transacoes: [{ data: '2026-12-09', valor: -300, memo: 'PIX DESPACHANTE' }] }],
  hubRelatorios: [{ _id: 'rel-radar-tarde', tipo: 'radar', titulo: 'Radar tarde', em: '2026-12-10T20:40:00Z', texto: 'Responder o Custódio' }],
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

  console.log('\nEstorno, extrato, fluxo e conciliação');
  ok((await call('fin_editar', { id: l1.lancamento._id, liquidadoEm: '2026-12-14' })).ok && banco().fin.find(l => l._id === l1.lancamento._id).liquidadoEm === '2026-12-14', 'data de liquidação corrigida (casar com o extrato)');
  const ext = await call('fin_extrato', { contaId: 'cS', de: '2026-12-01', ate: '2026-12-31' });
  ok(ext.movimentosDoBanco.total === 1 && ext.lancamentosDoHub.total >= 1, 'extrato da conta: banco e Hub no período');
  const fx = await call('fin_fluxo', { dias: 20 });
  ok(Array.isArray(fx.dias) && fx.dias.length >= 1 && typeof fx.saldoFinal === 'number', 'fluxo projetado dia a dia');
  ok(!(await call('fin_conciliacao', {})).erro, 'conciliação do trimestre responde');
  ok(/confirmado/.test((await call('fin_estornar', { id: lr.lancamento._id, motivo: 't' })).erro || ''), 'estorno pede confirmação');
  const es = await call('fin_estornar', { id: lr.lancamento._id, motivo: 'pago em dobro', confirmado: true });
  const le = banco().fin.find(l => l._id === lr.lancamento._id);
  ok(es.ok && le.status === 'Previsto' && !le.liquidadoEm && le.comprovantesEstornados.length === 1, 'realizado volta para previsto e guarda o comprovante');
  ok((await call('relatorios_automacao', { tipo: 'radar' }))[0].texto === 'Responder o Custódio', 'relatórios das automações para o Claude');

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
  const c3 = await call('cotacao_criar', { cliente: 'Construtora X', negocioId: 'n1', itens: [{ d: 'Escora', ncm: '73084000', q: 500, u: 6 }], margemPct: 20 });
  ok(c3.ok && banco().crmOps.find(n => n._id === 'n1').quoteId === c3.id && !banco().crmOps.some(n => n._id === 'cot-' + c3.id), 'cotação ligada ao negócio do CRM, sem negócio duplicado');
  const c2 = await call('cotacao_criar', { cliente: 'Hotel Sol', itens: [{ d: 'Cadeira', ncm: '94017100', q: 100, u: 20 }], margemPct: 18, enviarParaAprovacao: true });
  ok(c2.status === 'wait' && (await call('cotacao_devolver', { id: c2.id, motivo: 'margem baixa' })).ok && banco().quotes[c2.id].status === 'draft', 'cotação devolvida para rascunho com motivo');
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
  const k1 = await call('op_conteiner', { op: 'OP20', acao: 'atualizar', numero: 'mscu 1234567', descarga: '2026-11-30', freeTime: 19, devolucao: '2026-12-09' });
  const kb = banco().ops.find(o => o.id === 'OP20').containers.find(x => x.numero === 'MSCU1234567');
  ok(k1.ok && k1.relogio.status === 'devolvido' && k1.relogio.excedidos === 0 && kb.devolucao === '2026-12-09' && kb.freeTime === 19 && kb.tipo === "40'HQ", 'devolução do vazio gravada para o relógio do free time, sem perder os outros dados');
  ok(/antes de descarga/.test((await call('op_conteiner', { op: 'OP20', acao: 'atualizar', numero: 'MSCU1234567', devolucao: '2026-11-01' })).erro || '') && /AAAA-MM-DD/.test((await call('op_conteiner', { op: 'OP20', acao: 'atualizar', numero: 'MSCU1234567', devolucao: '09/12' })).erro || '') && /futuro/.test((await call('op_conteiner', { op: 'OP20', acao: 'atualizar', numero: 'MSCU1234567', devolucao: '2099-01-01' })).erro || ''), 'data fora de ordem, em formato errado ou futura é recusada');
  ok((await call('op_conteiner', { op: 'OP20', acao: 'atualizar', numero: 'MSCU9999999', devolucao: '2026-12-09' })).erro && (await call('op_conteiner', { op: 'OP20', acao: 'apagar', numero: 'MSCU1234567' })).erro, 'contêiner que não existe e ação desconhecida recusados');
  ok((await call('op_criar', { cliente: 'Hotel Sol', mercadoria: 'Mobiliário' })).operacao.op === 'OP301', 'operação nova com o próximo código');

  console.log('\nAgenda, documentos, fretes e sourcing');
  const rn = await call('reuniao_marcar', { titulo: 'Alinhamento OP20', data: '2026-12-12', hora: '10:00', participantes: 'Davi' });
  ok(rn.ok && (await call('reunioes', { de: '2026-12-01' })).length === 1, 'reunião marcada e listada');
  ok((await call('tarefa_editar', { id: rn.reuniao._id, hora: '11:00', resp: 'Davi' })).tarefa.hora === '11:00', 'reunião remarcada');
  ok((await call('tarefa_reabrir', { id: 'a1', motivo: 'fábrica não respondeu' })).tarefa.status === 'aberta', 'tarefa reaberta');
  ok((await call('documento_enviar', { op: 'OP20', tipo: 'invoice', nome: 'CI OP20.pdf', link: 'https://exemplo.com/ci.pdf' })).ok && (await call('documentos', { op: 'OP20' })).total === 1, 'documento registrado e listado');
  ok((await call('frete_salvar', { campos: { op: 'OP20', empresa: 'Agente X', rota: 'Qingdao → Pecém', usd: 2800 } })).ok && banco().fretes.length === 1, 'frete registrado');
  ok((await call('fornecedor_salvar', { nome: 'Fábrica Y', produtos: 'escoras', cotacao: { preco: 'US$ 6,40 FOB Qingdao', moq: '1000' } })).novo && banco().hubFornecedores[0].cotacoes.length === 1, 'fornecedor e cotação registrados');

  console.log('\nWhatsApp (só leitura)');
  const wsem = await rpc('tools/call', { name: 'whatsapp_conversas', arguments: {} });
  ok(wsem.result.isError && /EVOLUTION_KEY/.test(wsem.result.content[0].text), 'sem a chave da Evolution, avisa em vez de quebrar');
  const agoraS = Math.floor(Date.now() / 1000);
  const evo = require('http').createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    let rota = req.url;
    if (/^\/webhook\/evo/.test(req.url)) { // modo n8n: chave de serviço do Hub e o caminho no corpo
      if (req.headers.authorization !== 'Bearer ' + process.env.WINDGATE_CLAUDE_TOKEN) { res.statusCode = 403; return res.end('{}'); }
      const j = JSON.parse(b || '{}'); if (j.instancia !== 'samir') { res.statusCode = 400; return res.end('{}'); }
      rota = j.caminho + '/' + j.instancia; evo.viaN8n = (evo.viaN8n || 0) + 1;
    } else if (req.headers.apikey !== 'k') { res.statusCode = 401; return res.end('{}'); }
    if (/getBase64FromMediaMessage/.test(rota)) { const q = JSON.parse(b || '{}'); const msg = (q.corpo || q).message || {}; return res.end(JSON.stringify(msg.key && msg.key.id === 'M1' ? { base64: require('./pdf-teste').pdfTexto(['PI HW-26 deposit USD 3,936.00']).toString('base64'), mimetype: 'application/pdf', fileName: 'PI.pdf' } : msg.key && msg.key.id === 'M3' ? { base64: Buffer.from('OggS-audio-do-lucas').toString('base64'), mimetype: 'audio/ogg; codecs=opus' } : {})); }
    if (/\/message\/send/.test(rota)) { if (evo.bloqueia) { res.statusCode = 403; return res.end('{"message":"só leitura"}'); } const q = JSON.parse(b || '{}'); evo.envios = (evo.envios || []).concat({ rota, corpo: q.corpo || q }); return res.end(JSON.stringify({ key: { id: 'ENV1' } })); }
    if (/deleteMessageForEveryone/.test(rota)) { const q = JSON.parse(b || '{}'); if (evo.bloqueia || (q.caminho ? q.metodo : req.method) !== 'DELETE') { res.statusCode = 403; return res.end('{}'); } evo.apagadas = (evo.apagadas || []).concat(q.corpo || q); return res.end('{}'); }
    if (/findChats/.test(rota)) return res.end(JSON.stringify([
      { remoteJid: '5585999991111@s.whatsapp.net', pushName: 'Construtora X', lastMessage: { key: { fromMe: false }, pushName: 'Lucas', messageTimestamp: agoraS - 7200, message: { conversation: 'Samir, cadê a proposta?' } } },
      { remoteJid: '8613800000000@s.whatsapp.net', pushName: 'Stella', lastMessage: { key: { fromMe: false }, messageTimestamp: agoraS - 3 * 3600, message: { conversation: 'Production done' } } },
      { remoteJid: '558598888777@s.whatsapp.net', pushName: 'Davi Dias', lastMessage: { key: { fromMe: true }, messageTimestamp: agoraS - 600, message: { conversation: 'ok' } } },
      { remoteJid: '9001@lid', pushName: 'Lucas Andrade', lastMessage: { key: { fromMe: false }, messageTimestamp: agoraS - 4 * 3600, message: { conversation: 'E o contrato?' } } },
      { remoteJid: '9002@g.us', name: 'Família', lastMessage: { key: { fromMe: false }, pushName: 'Tia', messageTimestamp: agoraS - 3 * 3600, message: { conversation: 'Bom dia' } } },
      { remoteJid: '9003@g.us', name: 'Villa Odara - Financeiro', lastMessage: { key: { fromMe: false }, pushName: 'Renata', messageTimestamp: agoraS - 3 * 3600, message: { conversation: 'Conserto portas' } } },
      { remoteJid: '1203@g.us', name: 'OP20 - Windgate x Lugong', lastMessage: { key: { fromMe: false }, pushName: 'Beira', messageTimestamp: agoraS - 5 * 3600, message: { imageMessage: { caption: 'packing' } } } }]));
    if (/findMessages/.test(rota)) return res.end(JSON.stringify({ messages: { records: [...(/8613800000000/.test(b) ? [{ key: { id: 'ENV1', fromMe: true }, messageTimestamp: agoraS - 60, message: { conversation: 'Hi Stella' } }, { key: { id: 'VELHA', fromMe: true }, messageTimestamp: agoraS - 80 * 3600, message: { conversation: 'antiga' } }] : []), { key: { id: 'M2', fromMe: false }, pushName: 'Lucas', messageTimestamp: agoraS - 7200, message: { conversation: 'Samir, cadê a proposta?' } }, { key: { id: 'M1', fromMe: true }, messageTimestamp: agoraS - 9000, message: { documentMessage: { fileName: 'PI.pdf', mimetype: 'application/pdf' } } }, { key: { id: 'M3', fromMe: false }, pushName: 'Lucas', messageTimestamp: agoraS - 3600, message: { audioMessage: { seconds: 7, ptt: true } } }] } }));
    res.end('{}'); }); }).listen(0);
  process.env.EVOLUTION_KEY = 'k'; process.env.EVOLUTION_URL = 'http://127.0.0.1:' + evo.address().port;
  const wc = await call('whatsapp_conversas', { horas: 24 });
  const tipoDe = n => (wc.conversas.find(c => c.nome === n) || {}).tipo;
  ok(tipoDe('Construtora X') === 'cliente' && tipoDe('Stella') === 'fornecedor' && tipoDe('Davi Dias') === 'equipe' && tipoDe('OP20 - Windgate x Lugong') === 'grupo de operação', 'conversas classificadas: cliente, fornecedor, equipe, grupo de operação');
  const WAs = require('../src/services/whatsapp.service'), meioDia = Date.parse('2026-12-11T15:00:00Z'); // 12h em Fortaleza
  const chatsDe = horasRec => [{ remoteJid: 'a@s.whatsapp.net', lastMessage: { key: { fromMe: false }, messageTimestamp: Math.floor((meioDia - horasRec * 3600000) / 1000) } }, { remoteJid: 'b@s.whatsapp.net', lastMessage: { key: { fromMe: true }, messageTimestamp: Math.floor((meioDia - 600000) / 1000) } }];
  ok(WAs.saudeDe(chatsDe(0.5), meioDia).ok && !WAs.saudeDe(chatsDe(20), meioDia).ok && /reconectad/.test(WAs.saudeDe(chatsDe(20), meioDia).aviso), 'saúde: recebeu há 30 min = ok; parado há 20 h = aviso de dados desatualizados');
  const st = await call('whatsapp_status', {});
  ok(typeof st.ok === 'boolean' && st.ultimaRecebida, 'whatsapp_status responde a última mensagem recebida');
  const sr = await call('whatsapp_sem_resposta', {});
  ok(sr.porTipo.clientes.length === 2 && sr.porTipo.fornecedores.length === 1 && !sr.porTipo.equipe && !sr.porTipo['outros grupos'], 'sem resposta separado por tipo (o que o Samir respondeu e os grupos pessoais ficam fora)');
  ok(tipoDe('Lucas Andrade') === 'cliente' && tipoDe('Villa Odara - Financeiro') === 'grupo' && tipoDe('Família') === 'grupo', 'contato @lid reconhecido pelo nome do CRM; grupo da Villa não é da equipe');
  const wl = await call('whatsapp_ler', { conversa: 'construtora' });
  ok(wl.mensagens.length === 3 && wl.mensagens[0].anexo.tipo === 'documento' && wl.mensagens[1].de === 'Lucas' && /GROQ_API_KEY/.test(wl.avisoAudio || ''), 'lê a conversa pelo nome, em ordem, com os anexos; sem chave avisa que o áudio não foi transcrito');
  const groq = require('http').createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { groq.n = (groq.n || 0) + 1; groq.auth = req.headers.authorization; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ text: 'Samir, o contrato chega amanhã.', duration: 7 })); }); }).listen(0);
  process.env.GROQ_API_KEY = 'gsk-teste'; process.env.TRANSCRICAO_URL = 'http://127.0.0.1:' + groq.address().port + '/v1/audio/transcriptions';
  const wl2 = await call('whatsapp_ler', { conversa: 'construtora' });
  ok(wl2.mensagens[2].transcricao === 'Samir, o contrato chega amanhã.' && groq.auth === 'Bearer gsk-teste' && !wl2.avisoAudio, 'com a chave, o áudio já vem transcrito na leitura da conversa');
  const wa3 = await call('whatsapp_anexo', { conversa: 'construtora', id: 'M3' });
  ok(wa3.transcricao === 'Samir, o contrato chega amanhã.' && wa3.duracaoSeg === 7 && groq.n === 1, 'whatsapp_anexo de áudio devolve a transcrição (sem pagar de novo o mesmo áudio)');
  const pinfo = await call('pdf_editar', { fontes: [{ whatsapp: { conversa: 'construtora', id: 'M1' } }] });
  ok(pinfo.paginas === 1 && /210 x 297/.test(pinfo.tamanho || ''), 'pdf_editar sem operações: tamanho da página do PDF do WhatsApp');
  const ped = await rpc('tools/call', { name: 'pdf_editar', arguments: { fontes: [{ whatsapp: { conversa: 'construtora', id: 'M1' } }], operacoes: [{ acao: 'marca_dagua', texto: 'CÓPIA' }] } });
  ok(ped.result.isError && /Storage do Hub/.test(ped.result.content[0].text), 'pdf_editar sem Storage: avisa em vez de quebrar');
  const ped2 = await rpc('tools/call', { name: 'pdf_editar', arguments: { fontes: [{ link: 'ftp://x' }] } });
  ok(ped2.result.isError && /Informe de onde vem/.test(ped2.result.content[0].text), 'fonte inválida: erro claro');
  delete process.env.GROQ_API_KEY; delete process.env.TRANSCRICAO_URL; groq.close();
  const env = async a => { const r = await rpc('tools/call', { name: 'whatsapp_enviar', arguments: a }); return { e: !!r.result.isError, t: r.result.content[0].text }; };
  let ev = await env({ conversa: 'Stella', texto: 'Hi', aprovadoPeloSamir: false });
  ok(ev.e && !evo.envios, 'whatsapp_enviar sem aprovação não envia');
  ev = await env({ conversa: 'ninguem com esse nome', texto: 'Hi', aprovadoPeloSamir: true });
  ok(ev.e && !evo.envios, 'destinatário desconhecido: não envia');
  evo.bloqueia = true; ev = await env({ conversa: 'Stella', texto: 'Hi', aprovadoPeloSamir: true });
  ok(ev.e && /NÃO abra o WhatsApp Web/.test(ev.t), 'ponte sem envio liberado: avisa e não manda para o WhatsApp Web'); evo.bloqueia = false;
  ev = await env({ conversa: 'Stella', texto: 'Hi Stella', aprovadoPeloSamir: true });
  ok(!ev.e && evo.envios.length === 1 && evo.envios[0].corpo.number === '8613800000000@s.whatsapp.net' && evo.envios[0].corpo.text === 'Hi Stella', 'aprovado: envia o texto para a conversa certa');
  ev = await env({ conversa: 'Stella', texto: 'Hi Stella', aprovadoPeloSamir: true });
  ok(ev.e && evo.envios.length === 1, 'a mesma mensagem não vai duas vezes');
  ev = await env({ conversa: '8613800000000@s.whatsapp.net', texto: 'PI', arquivo: { whatsapp: { conversa: 'construtora', id: 'M1' } }, aprovadoPeloSamir: true });
  ok(!ev.e && /sendMedia/.test(evo.envios[1].rota) && evo.envios[1].corpo.fileName === 'PI.pdf' && evo.envios[1].corpo.mediatype === 'document', 'envia arquivo PDF com legenda');
  const apg = async a => { const r = await rpc('tools/call', { name: 'whatsapp_apagar', arguments: Object.assign({ conversa: '8613800000000@s.whatsapp.net', motivo: 'enviada errada' }, a) }); return { e: !!r.result.isError, t: r.result.content[0].text }; };
  let apg1 = await apg({ id: 'M2', pedidoDoSamir: true }); ok(apg1.e && /outra pessoa/.test(apg1.t) && !evo.apagadas, 'não apaga mensagem da outra pessoa');
  apg1 = await apg({ id: 'M1' }); ok(apg1.e && /Samir pediu/.test(apg1.t) && !evo.apagadas, 'mensagem do próprio Samir: só apaga quando ele pede');
  apg1 = await apg({ id: 'VELHA', pedidoDoSamir: true }); ok(apg1.e && /60 h/.test(apg1.t) && !evo.apagadas, 'mensagem antiga: avisa que o prazo passou');
  evo.bloqueia = true; apg1 = await apg({ id: 'ENV1' }); ok(apg1.e && /ainda não foi liberado/.test(apg1.t), 'ponte sem o apagar liberado: avisa'); evo.bloqueia = false;
  apg1 = await apg({ id: 'ENV1' }); ok(!apg1.e && evo.apagadas.length === 1 && evo.apagadas[0].id === 'ENV1' && evo.apagadas[0].fromMe === true && evo.apagadas[0].remoteJid === '8613800000000@s.whatsapp.net', 'mensagem mandada pelo agente: apaga para todos');
  apg1 = await apg({ id: 'M1', pedidoDoSamir: true }); ok(!apg1.e && evo.apagadas.length === 2, 'mensagem do Samir, a pedido dele: apaga');
  const WS = require('../src/services/whatsapp.service');
  const rep = { messageTimestamp: 5, message: { conversation: 'oi' } };
  ok(WS.semRepetir([{ ...rep, key: { id: 'a' } }, { ...rep, key: { id: 'b' } }, { messageTimestamp: 5, key: { id: 'c' }, message: { imageMessage: {} } }, { messageTimestamp: 5, key: { id: 'd' }, message: { imageMessage: {} } }]).length === 3, 'mensagem repetida aparece uma vez; duas fotos do mesmo segundo continuam');
  const wx = await call('whatsapp_anexo', { conversa: 'construtora', id: 'M1' });
  ok(/USD 3,936\.00/.test(wx.texto || '') && wx.paginas === 1, 'anexo PDF do WhatsApp vira texto sem a chave da API');
  delete process.env.EVOLUTION_KEY; const tokAntes = process.env.WINDGATE_CLAUDE_TOKEN;
  process.env.WINDGATE_CLAUDE_TOKEN = tokAntes || 'tok-servico'; process.env.EVOLUTION_URL = 'http://127.0.0.1:' + evo.address().port + '/webhook/evo';
  const wn = await call('whatsapp_conversas', { horas: 24 });
  ok(wn.conversas.length === 7 && evo.viaN8n >= 1, 'pelo n8n: entra com a chave de serviço do Hub, sem EVOLUTION_KEY');
  if (!tokAntes) delete process.env.WINDGATE_CLAUDE_TOKEN;
  evo.close(); delete process.env.EVOLUTION_URL;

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
