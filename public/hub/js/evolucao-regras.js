/* =====================================================================
   WindGate Hub 2.0 — melhorias de 2027 (regras, sem tela).

   Carteira e perfil de clientes · avaliação da importação · portal do cliente
   · prazo total por modal · qualidade dos dados e comprovantes · receita
   separada · funil sem simulações · radar de prospecção · metas e bônus.

   Nada aqui altera registro existente: só lê o banco e devolve resultados.
   Mesmo formato do regras.js: roda no navegador (window.WG) e no Node.
   ===================================================================== */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(Object.assign({}, require('./regras.js'), require('./comex.js')));
  else Object.assign(raiz.WG, fabrica(raiz.WG));
})(typeof self !== 'undefined' ? self : this, function (W) {
  const lista = v => (Array.isArray(v) ? v.filter(Boolean) : []);
  const nrm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const num = v => (Number.isFinite(+v) ? +v : 0);
  const soma = (l, f) => W.r2(l.reduce((a, x) => a + num(f(x)), 0));
  /** Início da operação: a data informada do contrato; sem ela, a do histórico. */
  const inicioOp = (db, o) => (W.ehISO(o && o.contratoEm) ? W.soData(o.contratoEm) : W.dataContratoDaOp(db, o));
  const codOp = id => String(id || '').toUpperCase();

  /* ---------- Tipo de operação e receita separada ---------- */
  const TIPOS_RECEITA = [['trading', 'Trading'], ['assessoria', 'Assessoria'], ['estudo', 'Estudos de importação'], ['frete', 'Cabotagem e frete']];
  function tipoDaOp(id) {
    const c = codOp(id);
    if (/^ASS/.test(c)) return 'assessoria';
    if (/^(EI360|ESTUDO)/.test(c)) return 'estudo';
    if (/^CBTG/.test(c)) return 'frete';
    return 'trading';
  }
  const daEmpresa = l => !l.op || l.op === 'WindGate' || l.op === '-';
  /** Recebido no ano por linha de receita. Transferência, empréstimo e reembolso sem operação não são receita. */
  function receitasSeparadas(db, ano) {
    const a = String(ano), out = { ano: a, total: 0, linhas: {} };
    TIPOS_RECEITA.forEach(([k]) => { out.linhas[k] = 0; });
    lista(db.fin).filter(l => W.ehReceita(l) && W.realizado(l) && !W.transferencia(l) && !daEmpresa(l) && !(W.ehEmprestimo && W.ehEmprestimo(l)))
      .filter(l => String(l.liquidadoEm || W.vencDe(l)).slice(0, 4) === a)
      .forEach(l => { const k = tipoDaOp(l.op); out.linhas[k] = W.r2(out.linhas[k] + W.valorDe(l)); });
    out.total = W.r2(Object.values(out.linhas).reduce((x, y) => x + y, 0));
    /* Volume sob gestão: o que vendemos na trading mais o valor da carga dos clientes de assessoria (campo valorCargaBRL). */
    const ops = lista(db.ops).filter(o => o.id && !W.ehMae(o) && String(inicioOp(db, o)).slice(0, 4) === a);
    const vendido = soma(ops.filter(o => tipoDaOp(o.id) === 'trading'), o => soma(lista(db.fin).filter(l => l.op === o.id && W.ehReceita(l) && !W.transferencia(l)), W.valorDe));
    const ass = ops.filter(o => tipoDaOp(o.id) === 'assessoria');
    out.volume = { vendido, cargaAssessorias: soma(ass, o => o.valorCargaBRL), semValorDeCarga: ass.filter(o => !num(o.valorCargaBRL)).map(o => o.id) };
    out.volume.total = W.r2(out.volume.vendido + out.volume.cargaAssessorias);
    return out;
  }

  /* ---------- Prazo total: contrato → entrega, por modal ---------- */
  const META_PRAZO = { interna: 100, FCL: 110, LCL: 130 };
  function metasPrazo(db) { return Object.assign({}, META_PRAZO, ((db && db.settings) || {}).metaPrazoTotal || {}); }
  /** Contêiner dividido com outro cliente ou com agente de carga segue a meta de LCL. */
  function modalDaOp(db, o) {
    if (!o) return '';
    if (o.maeId || W.ehMae(o) || o.compartilhado) return 'LCL';
    const escolhido = String(o.modalFrete || '').trim();
    const f = escolhido ? null : lista(db.fretes).filter(x => String(x.op || '').split(/[\s,+/]+/).includes(o.id)).sort((a, b) => (b.status === 'Fechado') - (a.status === 'Fechado'))[0];
    const m = escolhido || (f && f.modal) || '';
    if (/a[eé]reo/i.test(m)) return 'Aéreo';
    if (/lcl/i.test(m)) return 'LCL';
    if (/fcl/i.test(m) || lista(o.containers).some(c => c.numero)) return 'FCL';
    return m;
  }
  function dataEntrega(db, o) {
    if (W.ehISO(o && o.entregueEm)) return W.soData(o.entregueEm);
    return lista(db.opStatusHist).filter(x => x.op === o.id && x.para === 'entregue').map(x => W.soData(x.em)).filter(W.ehISO).sort()[0] || '';
  }
  function prazoTotal(db, o, hoje) {
    const m = metasPrazo(db), modal = modalDaOp(db, o), meta = m[modal] || null;
    const ini = inicioOp(db, o), fim = dataEntrega(db, o);
    const dias = ini ? W.diasEntre(ini, fim || hoje || W.hojeISO()) : null;
    const sit = dias == null || !meta ? 'sem-dado' : dias > meta ? 'estourado' : dias > m.interna ? 'atencao' : 'ok';
    return { op: o.id, modal, meta, interna: m.interna, inicio: ini, entrega: fim, dias, sit, entregue: !!fim };
  }
  function painelPrazos(db, hoje) {
    const xs = lista(db.ops).filter(o => o.id && !W.ehMae(o) && tipoDaOp(o.id) === 'trading' && o.status !== 'cotacao').map(o => prazoTotal(db, o, hoje));
    const fechadas = xs.filter(x => x.entregue && x.meta && x.dias != null);
    return { ops: xs, medidas: fechadas.length, noPrazo: fechadas.filter(x => x.dias <= x.meta).length, abertasEstouradas: xs.filter(x => !x.entregue && x.sit === 'estourado') };
  }

  /* ---------- Qualidade dos dados ---------- */
  /** "Tianjin → Pecém · 2x40'HC · MSC" → origem, destino e contêineres (sugestão para o Matheus confirmar). */
  function lerRota(rota) {
    const t = String(rota || ''), [trecho] = t.split('·');
    const p = trecho.split(/\s*(?:→|->|–>|\spara\s|\sx\s)\s*/i).map(s => s.replace(/\([^)]*\)/g, '').trim()).filter(Boolean);
    const c = /(\d+)\s*x\s*(20|40)\s*'?\s*(HC|HQ|GP|DV|OT|FR|RF)?/i.exec(t);
    return { origem: p.length > 1 ? p[0] : '', destino: p.length > 1 ? p[1] : '', conteineres: c ? { qtd: +c[1], tipo: `${c[2]}'${(c[3] || 'GP').toUpperCase().replace('HQ', 'HC')}` } : null };
  }
  const idx = k => W.FLUXO.indexOf(k);
  const CAMPOS_OP = [
    { k: 'contrato', l: 'Data do contrato', desde: 'contrato', resp: 'Davi', ok: (db, o) => W.ehISO(o.contratoEm) || lista(db.opStatusHist).some(x => x.op === o.id && x.para === 'contrato') },
    { k: 'modal', l: 'Modal (FCL, LCL ou aéreo)', desde: 'preparacao_embarque', resp: 'Matheus', ok: (db, o) => !!modalDaOp(db, o) },
    { k: 'origem', l: 'Porto de embarque', desde: 'preparacao_embarque', resp: 'Matheus', ok: (db, o) => !!String(o.origemPorto || '').trim() },
    { k: 'destino', l: 'Porto de chegada', desde: 'preparacao_embarque', resp: 'Matheus', ok: (db, o) => !!String(o.destinoPorto || '').trim() },
    { k: 'conteiner', l: 'Número do contêiner', desde: 'embarcado', resp: 'Matheus', ok: (db, o) => ['LCL', 'Aéreo'].includes(modalDaOp(db, o)) || lista(o.containers).some(c => c.numero) },
    { k: 'eta', l: 'Previsão de chegada', desde: 'embarcado', resp: 'Matheus', ok: (db, o) => W.ehISO(o.eta) },
    { k: 'entrega', l: 'Data da entrega', desde: 'entregue', resp: 'Ívina', ok: (db, o) => !!dataEntrega(db, o) }
  ];
  function completudeOp(db, o) {
    const i = idx(o.status), exigidos = CAMPOS_OP.filter(c => i >= 0 && i >= idx(c.desde));
    const faltam = exigidos.filter(c => !c.ok(db, o));
    const f = lista(db.fretes).filter(x => String(x.op || '').split(/[\s,+/]+/).includes(o.id)).sort((a, b) => (b.status === 'Fechado') - (a.status === 'Fechado'))[0];
    const s = f ? lerRota(f.rota) : null, sugestoes = {};
    if (s) {
      if (faltam.some(c => c.k === 'origem') && s.origem) sugestoes.origemPorto = s.origem;
      if (faltam.some(c => c.k === 'destino') && s.destino) sugestoes.destinoPorto = s.destino;
      if (!o.modalFrete && f.modal) sugestoes.modalFrete = f.modal;
    }
    return { op: o.id, cliente: o.cliente || '', exigidos: exigidos.length, faltam: faltam.map(c => ({ k: c.k, l: c.l, resp: c.resp })), pct: exigidos.length ? Math.round((exigidos.length - faltam.length) / exigidos.length * 100) : 100, sugestoes };
  }
  function qualidadeDados(db) {
    const xs = lista(db.ops).filter(o => o.id && !W.ehMae(o) && tipoDaOp(o.id) === 'trading' && o.status !== 'cotacao' && o.status !== 'travada').map(o => completudeOp(db, o));
    const tot = xs.reduce((a, x) => a + x.exigidos, 0), falta = xs.reduce((a, x) => a + x.faltam.length, 0);
    const porPessoa = {}; xs.forEach(x => x.faltam.forEach(f => { porPessoa[f.resp] = (porPessoa[f.resp] || 0) + 1; }));
    return { pct: tot ? Math.round((tot - falta) / tot * 100) : 100, falta, porPessoa, ops: xs.filter(x => x.faltam.length).sort((a, b) => b.faltam.length - a.faltam.length) };
  }
  const temComprovante = l => !!(l && (l.comp || (l.comprovante && l.comprovante.link) || lista(l.comprovantes).some(c => c.link)));
  /** Link para outro site não é o arquivo guardado no Hub: conta como pendente de anexo. */
  const arquivoNoHub = l => [l.comp, l.comprovante && l.comprovante.link].concat(lista(l.comprovantes).map(c => c.link)).filter(Boolean).some(u => /supabase\.co\/storage|\/uploads\//.test(String(u)));
  const META_COMPROVANTES = 100;
  function comprovantesDoMes(db, mes) {
    const ls = lista(db.fin).filter(l => W.realizado(l) && !W.transferencia(l) && String(l.liquidadoEm || W.vencDe(l)).slice(0, 7) === mes);
    const faltam = ls.filter(l => !temComprovante(l)).sort((a, b) => W.valorDe(b) - W.valorDe(a));
    return { mes, total: ls.length, com: ls.length - faltam.length, soLink: ls.filter(l => temComprovante(l) && !arquivoNoHub(l)).length, pct: ls.length ? Math.round((ls.length - faltam.length) / ls.length * 100) : null, meta: META_COMPROVANTES, faltam, valorSem: soma(faltam, W.valorDe) };
  }

  /* ---------- Carteira de clientes ---------- */
  const SEGMENTOS = [
    ['ativo', 'Com importação em andamento'], ['inativo', 'Já importou, sem operação aberta'], ['estudo', 'Fez estudo e não importou'],
    ['negociando', 'Em negociação'], ['contato', 'Contato sem fechamento']
  ];
  const chaveCli = c => nrm(W.nomeCliente(c));
  function opsDe(db, c) {
    const nomes = [c.empresa, c.nome].map(nrm).filter(n => n.length >= 4);
    return lista(db.ops).filter(o => o.id && !W.ehMae(o) && o.status !== 'cotacao' && (o.clienteId ? o.clienteId === c._id : nomes.some(n => { const x = nrm(o.cliente); return x && (x === n || (x.length >= 5 && n.startsWith(x)) || (n.length >= 5 && x.startsWith(n))); })));
  }
  function resumoCliente(db, c, hoje) {
    const h = hoje || W.hojeISO(), ops = opsDe(db, c), ns = lista(db.crmOps).filter(n => n.clienteId === c._id && !ehSimulacao(n));
    const imp = ops.filter(o => ['trading', 'assessoria'].includes(tipoDaOp(o.id)));
    const estudo = ops.some(o => tipoDaOp(o.id) === 'estudo') || ns.some(n => n.tipoPedido === 'estudo' && W.faseDe(n) === 'ganho');
    const abertas = imp.filter(o => W.ativa(o)), aberto = ns.some(W.negocioAberto);
    const ultima = ops.map(o => dataEntrega(db, o) || inicioOp(db, o)).filter(Boolean).sort().pop() || '';
    const contato = ns.map(W.ultimoMovimento).concat(lista(c.interacoes).map(i => i.data)).filter(Boolean).map(W.soData).sort().pop() || '';
    const seg = abertas.length ? 'ativo' : imp.length ? 'inativo' : estudo ? 'estudo' : ns.some(n => ['cotacao', 'proposta', 'negociacao'].includes(W.faseDe(n))) ? 'negociando' : 'contato';
    const faltam = [['cidade', c.end && c.end.cidade], ['UF', c.end && c.end.uf], ['setor', c.segmento], ['origem', c.origem || ns.map(n => n.origem).find(Boolean)], ['perfil', c.perfil && c.perfil.trato]].filter(x => !x[1]).map(x => x[0]);
    return { c, seg, ops, importacoes: imp.length, recorrente: imp.length >= 2, estudo, aberto, ultima, contato, diasSemContato: contato ? W.diasEntre(contato, h) : null, faltam };
  }
  function carteira(db, hoje) {
    const vistos = new Set(), xs = [];
    lista(db.crm).forEach(c => { const k = chaveCli(c); if (!k || vistos.has(k)) return; vistos.add(k); xs.push(resumoCliente(db, c, hoje)); });
    const cont = {}; SEGMENTOS.forEach(([k]) => { cont[k] = xs.filter(x => x.seg === k).length; });
    /* Operação cujo cliente não tem cadastro no CRM: aparece para a Ívina cadastrar. */
    const ligadas = new Set(xs.flatMap(x => x.ops.map(o => o.id)));
    const semCadastro = [...new Set(lista(db.ops).filter(o => o.id && o.cliente && !W.ehMae(o) && !ligadas.has(o.id) && o.status !== 'cotacao').map(o => o.cliente))];
    return { clientes: xs, cont, recorrentes: xs.filter(x => x.recorrente).length, jaImportaram: xs.filter(x => x.importacoes).length, estudoSemImportar: xs.filter(x => x.estudo && !x.importacoes).length, semCadastro, fichasIncompletas: xs.filter(x => x.seg !== 'contato' && x.faltam.length).length };
  }
  /* Campos do perfil: o que qualquer pessoa da equipe precisa saber antes de falar com o cliente. */
  const PERFIL_CAMPOS = [['trato', 'Como tratar'], ['decide', 'Quem decide e como negocia'], ['valoriza', 'O que valoriza'], ['evitar', 'O que evitar'], ['canal', 'Canal e melhor horário'], ['proxima', 'Próxima venda possível']];

  /* ---------- Funil sem simulações ---------- */
  function ehSimulacao(n) { return !!n && (n.simulacao === true || /\b(simula[cç][aã]o|teste|n[aã]o enviar|arquivar)\b/i.test(String(n.titulo || '')) && n.simulacao !== false); }
  /** Várias versões da mesma proposta (mesmo cliente, mesma OP) contam uma vez: vale a aprovada mais recente. */
  function funilLimpo(db) {
    const ns = lista(db.crmOps), simulacoes = ns.filter(ehSimulacao), resto = ns.filter(n => !ehSimulacao(n)), grupos = {}, principais = [], alternativas = [];
    resto.forEach(n => {
      const m = /\b((?:OP|ASS)\s?\d+(?:\.\d+)?)\b/i.exec(String(n.titulo || ''));
      if (!m || !W.negocioAberto(n)) { principais.push(n); return; }
      const k = (n.clienteId || nrm(n.clienteNome)) + '|' + m[1].toUpperCase().replace(/\s/g, ''); (grupos[k] = grupos[k] || []).push(n);
    });
    Object.values(grupos).forEach(g => { g.sort((a, b) => (b.principal === true) - (a.principal === true) || String(b.atualizadoEm || b.criadoEm || '').localeCompare(String(a.atualizadoEm || a.criadoEm || ''))); principais.push(g[0]); alternativas.push(...g.slice(1)); });
    return { principais, simulacoes, alternativas };
  }

  /* ---------- Avaliação da importação (o cliente responde; a nota é só interna) ---------- */
  const AVALIACAO = [
    { k: 'prazo', peso: 20, p: 'A carga chegou quando combinamos?', r: [['antes', 'Antes do previsto', 1], ['prazo', 'No prazo', 1], ['pouco', 'Atrasou até 15 dias', .5], ['muito', 'Atrasou mais de 15 dias', 0]] },
    { k: 'avisos', peso: 20, p: 'Durante o caminho, você sabia o que estava acontecendo?', r: [['sempre', 'Sempre, sem precisar perguntar', 1], ['quase', 'Quase sempre', .7], ['perguntei', 'Só quando eu perguntava', .3], ['nao', 'Fiquei sem resposta', 0]] },
    { k: 'custo', peso: 15, p: 'O valor final foi o que você esperava?', r: [['igual', 'Sim', 1], ['avisado', 'Mudou, mas fui avisado antes', .8], ['surpresa', 'Mudou e só soube na hora de pagar', .2], ['confuso', 'Não entendi a conta', 0]] },
    { k: 'produto', peso: 25, p: 'Como a mercadoria chegou?', r: [['perfeita', 'Tudo certo', 1], ['ajuste', 'Com um detalhe, já resolvido', .7], ['aberto', 'Com problema ainda em aberto', .2], ['ruim', 'Diferente do que comprei', 0]] },
    { k: 'documentos', peso: 10, p: 'Notas e documentos chegaram direito?', r: [['tudo', 'Recebi tudo sem pedir', 1], ['pedi', 'Precisei pedir', .5], ['falta', 'Ainda falta documento', 0]] },
    { k: 'valeu', peso: 10, p: 'Comparando com comprar no Brasil, valeu a pena?', r: [['muito', 'Muito', 1], ['sim', 'Sim', .8], ['igual', 'Ficou parecido', .3], ['nao', 'Não', 0]] },
    { k: 'recompra', peso: 0, p: 'Quando você pretende importar de novo?', r: [['3m', 'Nos próximos 3 meses'], ['6m', 'Em até 6 meses'], ['ano', 'Mais para frente'], ['nao', 'Não pretendo']] },
    { k: 'indica', peso: 0, p: 'Conhece alguém que também deveria importar?', r: [['sim', 'Sim, posso indicar'], ['talvez', 'Talvez'], ['nao', 'Agora não']] }
  ];
  const perguntasDoCliente = () => AVALIACAO.map(q => ({ k: q.k, p: q.p, r: q.r.map(([k, l]) => ({ k, l })) }));
  function notaAvaliacao(resp) {
    let pts = 0, max = 0; const pilares = {}, criticos = [];
    AVALIACAO.filter(q => q.peso).forEach(q => { const r = q.r.find(x => x[0] === (resp || {})[q.k]); if (!r) return; max += q.peso; pts += q.peso * r[2]; pilares[q.k] = Math.round(r[2] * 100); if (r[2] <= .3) criticos.push(q.k); });
    const nota = max ? Math.round(pts / max * 100) : null;
    return { nota, pilares, criticos, faixa: nota == null ? '' : criticos.includes('produto') || nota < 65 ? 'recuperar' : nota >= 85 ? 'encantado' : 'satisfeito' };
  }
  /** Limpa o que veio do formulário público: só respostas previstas e textos curtos. */
  function lerAvaliacao(b) {
    const r = {}, x = (b && b.respostas) || {};
    AVALIACAO.forEach(q => { if (q.r.some(o => o[0] === x[q.k])) r[q.k] = x[q.k]; });
    const faltam = AVALIACAO.filter(q => q.peso && !r[q.k]).map(q => q.k), t = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').trim().slice(0, n);
    return { respostas: r, faltam, melhorar: t(b && b.melhorar, 1000), gostou: t(b && b.gostou, 1000), indicado: t(b && b.indicado, 200), depoimento: !!(b && b.depoimento === true) };
  }
  function painelAvaliacoes(db) {
    const xs = lista(db.hubAvaliacoes).map(a => Object.assign({}, a, notaAvaliacao(a.respostas))).sort((a, b) => String(b.em).localeCompare(String(a.em)));
    const med = {}; AVALIACAO.filter(q => q.peso).forEach(q => { const v = xs.map(x => x.pilares[q.k]).filter(n => n != null); med[q.k] = v.length ? Math.round(v.reduce((a, n) => a + n, 0) / v.length) : null; });
    const com = new Set(xs.map(x => x.op));
    return { avaliacoes: xs, media: xs.length ? Math.round(xs.reduce((a, x) => a + (x.nota || 0), 0) / xs.length) : null, pilares: med,
      aguardando: lista(db.ops).filter(o => o.id && !W.ehMae(o) && ['entregue', 'concluida'].includes(o.status) && tipoDaOp(o.id) === 'trading' && !com.has(o.id)).map(o => ({ op: o.id, cliente: o.cliente || '', entrega: dataEntrega(db, o) })) };
  }

  /* ---------- Portal do cliente ----------
     Linguagem simples, nada interno. A descrição do lançamento (desc) é anotação
     da equipe e NUNCA sai daqui: só descCliente ou "Nª parcela". */
  const ETAPAS_CLIENTE = [
    { k: 'contrato', l: 'Pedido confirmado', t: 'Contrato assinado. Estamos fechando o pedido com a fábrica.' },
    { k: 'producao', l: 'Em produção', t: 'A fábrica está produzindo. Mandamos fotos e vídeos quando chegarem.' },
    { k: 'preparacao_embarque', l: 'Pronto na fábrica', t: 'Produção concluída. Conferimos a carga e reservamos o navio.' },
    { k: 'embarcado', l: 'A caminho do Brasil', t: 'Sua carga está viajando. A previsão pode mudar por clima ou escala; avisamos aqui.' },
    { k: 'chegada', l: 'Liberação no porto', t: 'A carga chegou. Estamos cuidando da liberação e dos impostos.' },
    { k: 'logistica', l: 'A caminho de você', t: 'Carga liberada. Vamos combinar o dia e o local da entrega.' },
    { k: 'entregue', l: 'Entregue', t: 'Importação concluída. Conte para nós como foi.' }
  ];
  const PARA_CLIENTE = { cotacao: 'contrato', contrato: 'contrato', producao: 'producao', preparacao_embarque: 'preparacao_embarque', container_enviado_porto: 'preparacao_embarque', embarcado: 'embarcado', chegada: 'chegada', logistica: 'logistica', documentacao: 'chegada', entregue: 'entregue', concluida: 'entregue' };
  const VALIDADE_CLIENTE = 300;   // dias: cobre a operação inteira e o pós-venda (60 dias venciam no meio da viagem)
  function portalCliente(db, o, hoje) {
    const travada = o.status === 'travada';
    const k = PARA_CLIENTE[travada ? o.statusAntes || 'chegada' : o.status] || 'contrato', atual = ETAPAS_CLIENTE.findIndex(e => e.k === k), plano = o.plano || {};
    const hist = lista(db.opStatusHist).filter(x => x.op === o.id && x.tipo !== 'correcao');
    const quando = e => { const d = hist.filter(x => PARA_CLIENTE[x.para] === e.k).map(x => W.soData(x.em)).filter(W.ehISO).sort()[0]; return d || (e.k === 'contrato' && W.ehISO(o.contratoEm) ? W.soData(o.contratoEm) : ''); };
    const prev = e => e.k === 'embarcado' ? (W.ehISO(o.embarque) ? W.soData(o.embarque) : '') : e.k === 'chegada' ? (W.ehISO(o.eta) ? W.soData(o.eta) : '') : W.ehISO(plano[e.k]) ? W.soData(plano[e.k]) : '';
    const viajou = atual >= ETAPAS_CLIENTE.findIndex(e => e.k === 'embarcado');
    const d = W.desembolsoOp(db, o.id, hoje);
    const parcelas = d.parcelas.map((l, i) => ({ desc: String(l.descCliente || '').trim() || `${i + 1}ª parcela`, data: W.soData(W.realizado(l) ? l.liquidadoEm || W.vencDe(l) : W.vencDe(l)), valor: W.valorDe(l), pago: W.realizado(l) }));
    const prox = parcelas.find(p => !p.pago) || null;
    const nov = lista(o.portalNovidades).slice().sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 20).map(n => ({ em: n.em, texto: String(n.texto || ''), fotos: lista(n.fotos).filter(u => /^https:\/\//.test(u)).slice(0, 6) }));
    const av = lista(db.hubAvaliacoes).find(a => a.op === o.id);
    return { op: o.id, produto: o.produtoCliente || o.nome || '', cliente: o.cliente || '', etapaK: k, agora: { titulo: ETAPAS_CLIENTE[atual].l, texto: ETAPAS_CLIENTE[atual].t },
      etapas: ETAPAS_CLIENTE.map((e, i) => ({ k: e.k, l: e.l, sit: i < atual || (i === atual && k === 'entregue') ? 'feito' : i === atual ? 'agora' : 'depois', data: i <= atual ? quando(e) : '', previsao: i > atual ? prev(e) : '' })),
      previsaoChegada: k === 'entregue' ? '' : W.ehISO(o.eta) ? W.soData(o.eta) : '', previsaoMudou: W.ehISO(o.etaAnterior) && W.soData(o.etaAnterior) !== W.soData(o.eta) ? { de: W.soData(o.etaAnterior), motivo: String(o.etaMotivoCliente || '') } : null,
      viagem: viajou ? { navio: o.navio || '', origem: o.origemPorto || '', destino: o.destinoPorto || '', embarque: W.ehISO(o.embarque) ? W.soData(o.embarque) : '', conteineres: lista(o.containers).map(c => c.numero).filter(Boolean) } : null,
      suaVez: prox ? { titulo: prox.desc, data: prox.data, valor: prox.valor } : null,
      documentos: lista(db.docs).filter(x => x.op === o.id && x.liberadoCliente && x.link).map(x => ({ nome: x.nome || x.grupo || 'Documento', link: x.link })),
      financeiro: { total: W.r2(d.total), recebido: W.r2(d.recebido), aReceber: W.r2(d.aReceber), parcelas }, novidades: nov,
      avaliacao: k === 'entregue' ? { respondida: !!av, perguntas: av ? null : perguntasDoCliente() } : null };
  }
  /** Relação esfriando: quantos dias o cliente está sem notícia (mudança de etapa ou novidade publicada). */
  const LIMITE_SEM_NOTICIA = 7;
  function semNoticia(db, hoje) {
    const h = hoje || W.hojeISO();
    return lista(db.ops).filter(o => o.id && o.cliente && W.ativa(o) && !['cotacao', 'travada'].includes(o.status) && tipoDaOp(o.id) !== 'frete').map(o => {
      const u = lista(o.portalNovidades).map(n => W.soData(n.em)).concat(lista(db.opStatusHist).filter(x => x.op === o.id && x.tipo !== 'correcao').map(x => W.soData(x.em))).filter(W.ehISO).sort().pop() || inicioOp(db, o);
      return { op: o.id, cliente: o.cliente, etapa: W.stMeta(o.status).l, ultima: u, dias: u ? W.diasEntre(u, h) : null };
    }).sort((a, b) => (b.dias == null ? 999 : b.dias) - (a.dias == null ? 999 : a.dias));
  }

  /* ---------- Radar de prospecção (Logcomex) ---------- */
  const RADAR_STATUS = [['novo', 'Novo'], ['pesquisado', 'Pesquisado'], ['contatado', 'Contatado'], ['reuniao', 'Reunião'], ['proposta', 'Virou negócio'], ['descartado', 'Descartado']];
  const RADAR_COLUNAS = { empresa: /raz[aã]o|empresa|importador/i, cnpj: /cnpj/i, uf: /^uf$|estado/i, ncm: /ncm/i, fobUSD: /fob/i, qtdOps: /opera/i, origem: /pa[ií]s/i };
  const valorBR = s => { const t = String(s || '').replace(/[^\d.,-]/g, ''); return +(/,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')) || 0; };
  /** Tabela copiada da Logcomex (colunas separadas por tabulação, ponto e vírgula ou barra). */
  function lerTabelaRadar(txt) {
    const ls = String(txt || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean); if (ls.length < 2) return { itens: [], erro: 'Cole a tabela com a linha de títulos.' };
    const sep = ['\t', ';', '|'].map(s => [s, ls[0].split(s).length]).sort((a, b) => b[1] - a[1])[0][0], cab = ls[0].split(sep).map(s => s.trim());
    const pos = {}; Object.entries(RADAR_COLUNAS).forEach(([k, re]) => { const i = cab.findIndex(c => re.test(c)); if (i >= 0) pos[k] = i; });
    if (pos.empresa == null) return { itens: [], erro: 'Não achei a coluna com o nome da empresa.' };
    const itens = ls.slice(1).map(l => l.split(sep).map(s => s.trim())).filter(c => c[pos.empresa]).map(c => ({ empresa: c[pos.empresa].slice(0, 120), cnpj: pos.cnpj != null ? String(c[pos.cnpj] || '').replace(/\D/g, '').slice(0, 14) : '', uf: pos.uf != null ? String(c[pos.uf] || '').toUpperCase().slice(0, 2) : '', ncm: pos.ncm != null ? String(c[pos.ncm] || '').replace(/\D/g, '').slice(0, 8) : '', fobUSD: pos.fobUSD != null ? valorBR(c[pos.fobUSD]) : 0, qtdOps: pos.qtdOps != null ? parseInt(String(c[pos.qtdOps]).replace(/\D/g, ''), 10) || 0 : 0, origem: pos.origem != null ? String(c[pos.origem] || '').slice(0, 40) : '' }));
    return { itens };
  }
  const chaveRadar = x => (String(x.cnpj || '').slice(0, 8) || nrm(x.empresa)) + '|' + (x.ncm || '');
  function novosDoRadar(db, itens) {
    const ja = new Set(lista(db.hubRadar).filter(x => x.tipo !== 'uso').map(chaveRadar)), out = [];
    itens.forEach(i => { const k = chaveRadar(i); if (ja.has(k) || String(i.cnpj || '').startsWith('58762606')) return; ja.add(k); out.push(i); });
    return out;
  }
  /* Uma tarefa curta por pessoa e por dia da semana: é o que faz a assinatura virar rotina. */
  const MISSOES = {
    Samir: ['Escolher as 5 empresas-alvo da semana', 'Ver quem importou autobetoneira no mês', 'Ler o dossiê das reuniões da semana', 'Conferir o preço FOB médio das cotações abertas', 'Ver o retorno do mês e decidir o que muda'],
    Valdir: ['Marcar na lista quem você conhece', 'Ligar para 2 conhecidos da lista', 'Pedir uma apresentação a um conhecido', 'Marcar 1 visita da semana que vem', 'Contar o que ouviu de 2 empresas'],
    Davi: ['Comparar o FOB de cada cotação aberta com o mercado', 'Achar 2 fábricas que já exportam para o Brasil', 'Checar NCM e tributos usados por concorrentes', 'Buscar fornecedor alternativo para 1 produto', 'Atualizar a tabela de FOB de referência'],
    'Ívina': ['Montar o dossiê dos leads novos', 'Descobrir se o lead já importa e de quem', 'Preencher cidade, UF e setor de 3 clientes', 'Montar o dossiê das reuniões marcadas', 'Registrar no CRM quem respondeu'],
    Matheus: ['Ver por qual porto o mercado traz cada produto', 'Comparar armadores usados na rota da semana', 'Listar 2 agentes de carga novos para cotar', 'Conferir tempo de trânsito real da rota', 'Mostrar uma economia de frete possível'],
    Comercial: ['Contatar 4 empresas da lista', 'Contatar 4 empresas da lista', 'Contatar 4 empresas da lista', 'Contatar 4 empresas da lista', 'Fechar a semana: quem avança e quem sai']
  };
  function missaoDoDia(nome, dia) {
    const d = new Date(String(dia || W.hojeISO()).slice(0, 10) + 'T12:00:00').getDay(), k = Object.keys(MISSOES).find(x => nrm(x) === nrm(nome).split(' ')[0]);
    return !k || d === 0 || d === 6 ? null : { pessoa: k, texto: MISSOES[k][d - 1] };
  }
  /** Quanto a Logcomex custou e trouxe: só conta negócio ganho com origem "Logcomex". */
  function retornoRadar(db, hoje, cfg) {
    const c = Object.assign({ mensal: 4000, desde: '2027-01' }, ((db.hubPainel || {})._radar) || {}, cfg || {}), h = String(hoje || W.hojeISO()).slice(0, 7);
    const meses = h < c.desde ? 0 : (+h.slice(0, 4) - +c.desde.slice(0, 4)) * 12 + (+h.slice(5) - +c.desde.slice(5)) + 1;
    const ganhos = lista(db.crmOps).filter(n => n.origem === 'Logcomex' && W.faseDe(n) === 'ganho');
    const margem = soma(ganhos.filter(n => n.opId), n => { const ls = lista(db.fin).filter(l => l.op === n.opId && !W.transferencia(l)); return soma(ls.filter(W.ehReceita), W.valorDe) - soma(ls.filter(l => !W.ehReceita(l)), W.valorDe); });
    const alvos = lista(db.hubRadar).filter(x => x.tipo !== 'uso');
    return { meses, custo: meses * c.mensal, ganhos: ganhos.length, margem, saldo: W.r2(margem - meses * c.mensal), alvos: alvos.length, contatados: alvos.filter(x => ['contatado', 'reuniao', 'proposta'].includes(x.status)).length };
  }

  /* ---------- Metas e bônus ----------
     Bônus do trimestre = 5% da margem que passar da meta. Metade é do time (partes iguais), metade segue o placar de
     cada um. Quem fica abaixo de 60% do placar não recebe a parte individual; o que sobra volta para a empresa. */
  const METAS_2027 = [
    { nome: 'Samir', metas: [['vendas', 'Importações fechadas no mês', 2], ['reuniao', 'Reunião semanal feita', 4]] },
    { nome: 'Valdir', metas: [['vendas', 'Importações fechadas no mês', 1], ['visitas', 'Reuniões presenciais com empresários', 4]] },
    { nome: 'Davi', metas: [['fiscal', 'Falhas fiscais', 0, 'max'], ['surpresas', 'Custos surpresa em operações', 0, 'max'], ['melhorias', 'Melhorias entregues no Hub', 4]] },
    { nome: 'Ívina', metas: [['vendas', 'Importação fechada ou encaminhada', 1], ['documentos', 'Documentos em dia (%)', 100], ['posvenda', 'Entregas com pós-venda feito (%)', 100]] },
    { nome: 'Matheus', metas: [['demurrage', 'Contêineres com multa', 0, 'max'], ['dados', 'Portos e contêineres preenchidos (%)', 100], ['economia', 'Negociações com economia no frete', 2]] }
  ];
  function metasDe(db, nome) { const ed = (((db.hubPainel || {})._metas2027) || {})[nome]; const m = METAS_2027.find(x => nrm(x.nome) === nrm(nome).split(' ')[0]); return Array.isArray(ed) ? ed : m ? m.metas : []; }
  const pctMeta = (v, alvo, tipo) => v == null ? null : tipo === 'max' ? (v <= alvo ? 1 : 0) : alvo ? Math.max(0, Math.min(1, v / alvo)) : 1;
  /** O que o Hub consegue medir sozinho; o resto é informado na tela. */
  function medirMeta(db, nome, k, mes, hoje) {
    const p = nrm(nome).split(' ')[0], dela = n => nrm(n.fechadoPor || n.indicadoPor || n.resp).split(' ')[0] === p;
    if (k === 'vendas') return lista(db.crmOps).filter(n => W.faseDe(n) === 'ganho' && !ehSimulacao(n) && String(n.fechadoEm || '').slice(0, 7) === mes && dela(n)).length;
    if (k === 'documentos') { const cs = lista(db.ops).filter(o => W.ativa(o) && o.id).map(o => W.completudeDocs ? W.completudeDocs(db, o) : null).filter(Boolean); const t = cs.reduce((a, c) => a + (c.exigidos || 0), 0); return t ? Math.round((t - cs.reduce((a, c) => a + lista(c.faltam).length, 0)) / t * 100) : null; }
    if (k === 'posvenda') { const es = lista(db.ops).filter(o => o.id && !W.ehMae(o) && dataEntrega(db, o).slice(0, 7) === mes), a = new Set(lista(db.hubAvaliacoes).map(x => x.op)); return es.length ? Math.round(es.filter(o => a.has(o.id) || o.posVendaEm).length / es.length * 100) : null; }
    if (k === 'demurrage') return W.conteineres ? W.conteineres(db, hoje).filter(c => c.excedidos > 0 && String(c.limite || '').slice(0, 7) <= mes && (!W.ehISO(c.c.devolucao) || W.soData(c.c.devolucao).slice(0, 7) >= mes)).length : null;
    if (k === 'dados') { const xs = lista(db.ops).filter(o => o.id && !W.ehMae(o) && W.ativa(o) && tipoDaOp(o.id) === 'trading' && o.status !== 'cotacao').map(o => completudeOp(db, o)); const q = xs.reduce((a, x) => a + x.exigidos, 0); return q ? Math.round((q - xs.reduce((a, x) => a + x.faltam.length, 0)) / q * 100) : null; }
    return null;
  }
  function placar(db, nome, mes, hoje) {
    const man = ((((db.hubPainel || {})._metasValores) || {})[mes] || {})[nome] || {};
    const itens = metasDe(db, nome).map(([k, l, alvo, tipo]) => { const auto = medirMeta(db, nome, k, mes, hoje), v = man[k] != null && man[k] !== '' ? +man[k] : auto; return { k, l, alvo, tipo: tipo || 'min', valor: v, auto: man[k] == null || man[k] === '' ? auto != null : false, pct: pctMeta(v, alvo, tipo) }; });
    const med = itens.filter(i => i.pct != null);
    return { nome, itens, medidas: med.length, pct: med.length ? med.reduce((a, i) => a + i.pct, 0) / med.length : null };
  }
  const BONUS_REGRA = { pct: 0.05, corte: 0.6, pessoas: ['Davi', 'Ívina', 'Matheus'] };
  /** Margem de contribuição das operações que terminaram no trimestre e já foram recebidas por inteiro. */
  function margemDoTrimestre(db, tri) {
    const ms = W.mesesDoTrimestre(tri), out = [];
    lista(db.ops).filter(o => o.id && !W.ehMae(o) && ms.includes(dataEntrega(db, o).slice(0, 7))).forEach(o => {
      const ls = lista(db.fin).filter(l => l.op === o.id && !W.transferencia(l)); if (!ls.length) return;
      const aberto = ls.filter(l => !W.realizado(l)).length; out.push({ op: o.id, margem: W.r2(soma(ls.filter(W.ehReceita), W.valorDe) - soma(ls.filter(l => !W.ehReceita(l)), W.valorDe)), aberto });
    });
    const prontas = out.filter(x => !x.aberto);
    return { tri, margem: soma(prontas, x => x.margem), prontas, pendentes: out.filter(x => x.aberto) };
  }
  function bonusTrimestre({ margem, meta, placares, regra }) {
    const r = Object.assign({}, BONUS_REGRA, regra || {}), ps = lista(placares), n = ps.length, bolo = W.r2(Math.max(0, num(margem) - num(meta)) * r.pct);
    const parte = n ? bolo / n / 2 : 0;
    const pessoas = ps.map(p => ({ nome: p.nome, pct: p.pct, time: W.r2(parte), individual: p.pct != null && p.pct >= r.corte ? W.r2(parte * p.pct) : 0 })).map(p => Object.assign(p, { total: W.r2(p.time + p.individual) }));
    const pago = soma(pessoas, p => p.total);
    return { bolo, pessoas, pago, volta: W.r2(bolo - pago) };
  }

  return { inicioOp, TIPOS_RECEITA, tipoDaOp, receitasSeparadas, META_PRAZO, metasPrazo, modalDaOp, dataEntrega, prazoTotal, painelPrazos, lerRota, CAMPOS_OP, completudeOp, qualidadeDados, temComprovante, comprovantesDoMes,
    SEGMENTOS, resumoCliente, carteira, PERFIL_CAMPOS, ehSimulacao, funilLimpo, AVALIACAO, perguntasDoCliente, notaAvaliacao, lerAvaliacao, painelAvaliacoes, ETAPAS_CLIENTE, VALIDADE_CLIENTE, portalCliente, LIMITE_SEM_NOTICIA, semNoticia,
    RADAR_STATUS, lerTabelaRadar, novosDoRadar, MISSOES, missaoDoDia, retornoRadar, METAS_2027, metasDe, medirMeta, placar, BONUS_REGRA, margemDoTrimestre, bonusTrimestre };
});
