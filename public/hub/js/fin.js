/* Hub 2.0 — Financeiro: painel do mês, DRE, contas, lançamentos e resultado por operação. */
(function () {
  const H = window.HUB, W = H.W, esc = H.esc;
  const F = { mes: W.hojeISO().slice(0, 7), empresa: 'todas', q: '', tipo: '', status: '', op: '', vencidos: false };
  /* Atalho das telas novas (Caixa do mês, Torre do Matheus): Lançamentos já filtrado em "vencidos sem baixa". */
  H.lancVencidos = () => { Object.assign(F, { vencidos: true, q: '', status: '', tipo: '', op: '' }); H.ir('lanc'); };
  H.finEmpresa = () => F.empresa;
  H.setFinEmpresa = e => { F.empresa = e; };
  const CATEGORIAS = ['', 'Empréstimo', 'Estudo impo', 'Imposto geral', 'Imposto importação', 'Transferência'];
  const mesExt = m => { const [a, b] = m.split('-'); return ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+b - 1] + '/' + a; };

  function filtrosTopo() {
    return `<div class="btns"><input class="inp" type="month" id="fMes" value="${F.mes}" aria-label="Mês">
      <div class="seg">${[['todas', 'SF + JeT'], ['WindGate', 'WindGate/SF'], ['JeT', 'JeT']].map(([k, l]) => `<button data-emp="${k}" class="${F.empresa === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${H.pode('fin.lancar') ? '<button class="btn blue" data-comp>Enviar comprovante</button>' : ''}<button class="btn pri" data-novo>+ Lançamento</button></div>`;
  }
  function ligarTopo(el) {
    const m = el.querySelector('#fMes'); if (m) m.onchange = () => { F.mes = m.value || F.mes; H.render(); };
    el.querySelectorAll('[data-emp]').forEach(b => b.onclick = () => { F.empresa = b.dataset.emp; H.render(); });
    el.querySelectorAll('[data-novo]').forEach(b => b.onclick = () => editarLanc(null, {}));
    el.querySelectorAll('[data-comp]').forEach(b => b.onclick = () => H.enviarComprovante && H.enviarComprovante({}));
  }

  /* ================= PAINEL & DRE ================= */
  H.telas.fin = function (el) {
    if (!H.podeFin()) { el.innerHTML = '<div class="banner">Acesso restrito ao Financeiro.</div>'; return; }
    const db = H.db, hoje = W.hojeISO();
    const p = W.painelMes(db, F.mes, F.empresa, hoje);
    const d = W.dre(db, F.mes, F.empresa);
    const ant = W.dre(db, W.mesSoma(F.mes, -1), F.empresa);
    const fluxo = W.fluxoSemanal(db, hoje, 8, F.empresa, true);
    const maxF = Math.max(1, ...fluxo.map(s => Math.max(s.entra, s.sai)));
    let saldo = 0;
    const L = d.linhas, A = ant.linhas, t = x => x.prev + x.real;
    const linha = (rot, cur, prev, cls) => `<tr class="${cls || ''}"><td>${rot}</td><td class="num">${W.fmtBRL(cur)}</td><td class="num note">${W.fmtBRL(prev)}</td></tr>`;

    el.innerHTML = `
      <div class="head"><div><span class="lbl">Restrito · ${esc(H.nomeUsuario(H.userKey))}</span><h1>Painel financeiro · ${mesExt(F.mes)}</h1><p class="sub">Contas do mês por vencimento; transferências entre SF e JeT ficam fora.</p></div>${filtrosTopo()}</div>
      <div class="kpis">
        <button class="kpi" data-ir="contas"><span class="lbl">A receber no mês</span><span class="v">${W.fmtBRL(p.receber)}</span><span class="d">${p.qtdReceber} conta(s)</span></button>
        <div class="kpi"><span class="lbl">Já recebido</span><span class="v pos">${W.fmtBRL(p.recebido)}</span><span class="d">${p.receber + p.recebido ? Math.round(p.recebido / (p.receber + p.recebido) * 100) : 0}% do mês</span></div>
        <button class="kpi" data-ir="contas"><span class="lbl">A pagar no mês</span><span class="v">${W.fmtBRL(p.pagar)}</span><span class="d">${p.qtdPagar} conta(s)</span></button>
        <div class="kpi"><span class="lbl">Já pago</span><span class="v">${W.fmtBRL(p.pago)}</span><span class="d">${p.pagar + p.pago ? Math.round(p.pago / (p.pagar + p.pago) * 100) : 0}% do mês</span></div>
        <div class="kpi"><span class="lbl">Resultado de caixa do mês</span><span class="v ${p.resultadoPrevisto < 0 ? 'neg' : 'pos'}">${W.fmtBRL(p.resultadoPrevisto)}</span><span class="d">realizado até agora ${W.fmtBRL(p.resultadoRealizado)}</span></div>
        <button class="kpi" data-ir="contas"><span class="lbl">Vencido sem baixa</span><span class="v ${p.vencidoReceber + p.vencidoPagar ? 'neg' : ''}">${W.fmtBRL(p.vencidoReceber + p.vencidoPagar)}</span><span class="d ${p.vencidoReceber ? 'bad' : ''}">receber ${W.fmtBRL(p.vencidoReceber)} · pagar ${W.fmtBRL(p.vencidoPagar)}</span></button>
      </div>
      <div class="g2">
        <div class="box"><div class="box-h"><h2>DRE gerencial · ${mesExt(F.mes)}</h2><span class="note">competência = vencimento · ${Math.round(d.realizadoPct * 100)}% da receita já realizada</span></div>
          <div class="tw"><table><thead><tr><th>Linha</th><th class="num">${mesExt(F.mes)}</th><th class="num">${mesExt(W.mesSoma(F.mes, -1))}</th></tr></thead><tbody>
            ${linha('Receita das operações', t(L.receitaOps), t(A.receitaOps))}
            ${linha('Outras receitas (serviços, estudos, sem operação)', t(L.receitaOutras), t(A.receitaOutras))}
            ${linha('(−) Impostos das operações', -t(L.impostosOps), -t(A.impostosOps))}
            ${linha('(−) Custos das operações (fábrica, frete, porto, despachante)', -t(L.custoOps), -t(A.custoOps))}
            ${linha('<b>Lucro bruto</b>', d.lucroBruto, ant.lucroBruto, 'sub')}
            ${linha('(−) Despesas fixas da empresa', -t(L.despesasFixas), -t(A.despesasFixas))}
            ${linha('(−) Impostos gerais', -t(L.impostosGerais), -t(A.impostosGerais))}
            ${linha('<b>Lucro antes do IR</b>', d.lair, ant.lair, 'sub')}
            ${linha('Por sócio (lucro antes do IR ÷ 2)', d.porSocio, ant.porSocio)}
          </tbody><tfoot><tr><td colspan="3" class="note">Fora do resultado: empréstimos recebidos ${W.fmtBRL(t(L.emprestimosEntrada))} · pagos ${W.fmtBRL(t(L.emprestimosSaida))}. A contabilidade oficial continua com os contadores.</td></tr></tfoot></table></div></div>
        <div class="box"><div class="box-h"><h2>Fluxo projetado · 8 semanas</h2><span class="note">contas em aberto, a partir de hoje</span></div><div class="box-b">
          ${fluxo.map(s => { saldo += s.entra - s.sai; return `<div style="display:grid;grid-template-columns:70px minmax(0,1fr) 92px;gap:8px;align-items:center;padding:4px 0;font-size:12.5px">
            <span class="mono ${s.vencido ? 'neg' : 'note'}">${s.vencido ? 'Vencidos' : W.dataBR(s.de).slice(0, 5)}</span>
            <span><span style="display:block;height:7px;border-radius:3px;background:var(--ok);width:${s.entra / maxF * 100}%;margin-bottom:2px"></span><span style="display:block;height:7px;border-radius:3px;background:var(--crit);opacity:.8;width:${s.sai / maxF * 100}%"></span></span>
            <span class="num ${saldo < 0 ? 'neg' : ''}" title="saldo acumulado">${W.fmtBRL(saldo)}</span></div>`; }).join('')}
          <p class="note" style="margin-top:8px">Verde: entradas · vermelho: saídas · à direita, o acumulado das contas em aberto.</p></div></div>
      </div>`;
    ligarTopo(el);
    el.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => H.ir(b.dataset.ir));
  };

  /* ================= CONTAS A PAGAR E RECEBER ================= */
  let abaContas = 'pagar';
  H.telas.contas = function (el, param) {
    if (param === 'receber' || param === 'pagar') { abaContas = param; H.estado.param = null; }
    if (!H.podeFin()) { el.innerHTML = '<div class="banner">Acesso restrito ao Financeiro.</div>'; return; }
    const db = H.db, hoje = W.hojeISO();
    const ate = W.mesSoma(F.mes, 0) + '-31';
    const tipo = abaContas === 'pagar' ? 'Despesa' : 'Receita';
    const lista = W.contasAbertas(db, tipo, ate, F.empresa);
    const venc = lista.filter(l => W.vencDe(l) < hoje), hojeL = lista.filter(l => W.vencDe(l) === hoje);
    const semana = new Date(hoje + 'T12:00:00'); semana.setDate(semana.getDate() + 7);
    const prox7 = lista.filter(l => W.vencDe(l) > hoje && W.vencDe(l) <= semana.toISOString().slice(0, 10));
    const soma = a => a.reduce((s, l) => s + (+l.valor || 0), 0);
    const aguardando = abaContas === 'pagar' ? lista.filter(l => !l.autorizadoEm) : [];
    el.innerHTML = `
      <div class="head"><div><h1>Contas a ${abaContas}</h1><p class="sub">Em aberto até o fim de ${mesExt(F.mes)}, incluindo as vencidas.</p></div>${filtrosTopo()}</div>
      <div class="tabs" role="tablist"><button role="tab" aria-selected="${abaContas === 'pagar'}" data-c="pagar">A pagar</button><button role="tab" aria-selected="${abaContas === 'receber'}" data-c="receber">A receber</button></div>
      <div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">
        <div class="kpi"><span class="lbl">Vencidas</span><span class="v ${venc.length ? 'neg' : ''}">${W.fmtBRL(soma(venc))}</span><span class="d">${venc.length} conta(s)</span></div>
        <div class="kpi"><span class="lbl">Vencem hoje</span><span class="v">${W.fmtBRL(soma(hojeL))}</span><span class="d">${hojeL.length} conta(s)</span></div>
        <div class="kpi"><span class="lbl">Próximos 7 dias</span><span class="v">${W.fmtBRL(soma(prox7))}</span><span class="d">${prox7.length} conta(s)</span></div>
        <div class="kpi"><span class="lbl">${abaContas === 'pagar' ? 'Aguardando autorização' : 'Total em aberto'}</span><span class="v">${abaContas === 'pagar' ? aguardando.length : W.fmtBRL(soma(lista))}</span><span class="d">${abaContas === 'pagar' ? 'Davi prepara · Samir autoriza' : lista.length + ' conta(s)'}</span></div>
      </div>
      <div id="bevt"></div><div id="bcamb"></div>
      <div class="box">${tabelaLanc(lista, { contas: true })}</div>`;
    ligarTopo(el); ligarLanc(el);
    if (abaContas === 'receber') { blocoEventos(el.querySelector('#bevt'), hoje); blocoCambio(el.querySelector('#bcamb'), hoje); }
    el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { abaContas = b.dataset.c; H.render(); });
  };

  /* Correção cambial das parcelas: o sistema calcula e mostra; quem confirma é uma pessoa com fin.lancar. */
  const ptaxesDia = {};
  async function buscarPtaxes(datas) {
    for (const d of datas) {
      if (ptaxesDia[d]) continue;
      try { const j = await (await H.api('/api/cambio/ptax/' + d)).json(); if (j.success && j.ptax) ptaxesDia[d] = j.ptax.venda; } catch (e) { /* tenta de novo ao voltar à tela */ }
    }
  }
  /* Padrão por evento: reajustes calculados aguardando o Samir e operações sem a regra completa. */
  async function blocoEventos(box, hoje) {
    if (!box) return;
    const ativas = (H.db.ops || []).filter(o => o && W.emAndamento(o)), ops = ativas.filter(o => W.regraDaOp(o));
    /* Aditivos: o mesmo motor, cada um com a sua regra e as suas parcelas. */
    const ads = ativas.flatMap(o => W.aditivosDaOp(o).filter(a => W.regraDaOp(a)).map(a => ({ o, a })));
    const datas = [...new Set(ops.flatMap(o => W.eventosDaOp(H.db, o, {}).map(e => e.dataRef)).concat(ads.flatMap(x => W.eventosDaOp(H.db, W.vistaDoAditivo(x.o, x.a), {}).map(e => e.dataRef))).filter(d => d && d <= hoje))];
    const px = H.ptaxDosDias ? await H.ptaxDosDias(datas) : {};
    if (!box.isConnected) return;
    if (ops.reduce((a, o) => a + W.registrarDentroDaFaixa(H.db, o, px), 0) + ads.reduce((a, x) => a + W.noAditivo(x.o, x.a.id, v => W.registrarDentroDaFaixa(H.db, v, px)), 0)) H.salvar();
    const pend = ops.flatMap(o => W.eventosDaOp(H.db, o, px).filter(e => e.status === 'aguardando-samir').map(e => Object.assign(e, { o, ad: '' })))
      .concat(ads.flatMap(x => W.eventosDaOp(H.db, W.vistaDoAditivo(x.o, x.a), px).filter(e => e.status === 'aguardando-samir').map(e => Object.assign(e, { o: x.o, ad: x.a.id, rotulo: x.a.rotulo + ' · ' + e.rotulo }))));
    const falta = W.opsSemRegraCambial(H.db), aprova = H.pode('fin.autorizar'), n = v => (+v || 0).toFixed(4).replace('.', ',');
    if (!pend.length && !falta.length) { box.innerHTML = ''; return; }
    box.innerHTML = `${pend.length ? `<div class="box"><div class="box-h"><h2>Reajuste cambial aguardando o Samir</h2><span class="note">nada muda na parcela antes da aprovação</span></div><div class="tw"><table><thead><tr><th>Operação</th><th>Evento</th><th>PTAX</th><th class="num">Reajuste</th><th class="num">Parcela</th><th></th></tr></thead><tbody>
      ${pend.map(e => `<tr><td><b class="mono">${esc(e.o.id)}</b><br><small class="note">${esc(e.o.cliente || '')}</small></td><td>${esc(e.rotulo)}${e.dataCredito ? `<br><small class="note">crédito ${W.dataBR(e.dataCredito)}</small>` : ''}</td>
        <td class="mono">${n(e.calculo.ptax)}<br><small class="note">${W.dataBR(e.dataRef)} · ${e.calculo.sentido === 'alta' ? 'teto' : 'piso'} ${n(e.calculo.limite)}</small></td><td class="num"><b>${W.fmtBRL(e.calculo.valor)}</b></td>
        <td class="num">${e.alvo ? `${W.numeroNaOp(H.db, e.alvo)}ª: ${W.fmtBRL(e.alvo.valor)} → <b>${W.fmtBRL(e.novoValor)}</b>${e.conflito ? `<br><small style="color:#b45309">⚠ já tem reajuste gravado (${W.fmtBRL(e.conflito.valor)}): substituindo, fica ${W.fmtBRL(e.novoValorSubstituindo)}</small>` : ''}` : '<span class="note">sem parcela em aberto</span>'}</td>
        <td>${aprova && e.alvo ? `<button class="btn pri sm" data-evok="${esc(e.o.id)}|${esc(e.k)}|${esc(e.ad)}">Aprovar</button>` : ''} <button class="btn ghost sm" data-evap="${esc(e.o.id)}|${esc(e.k)}|${esc(e.ad)}">Apuração</button> <button class="btn ghost sm" data-evop="${esc(e.o.id)}">Abrir</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}
      ${falta.length ? `<div class="box"><div class="box-h"><h2>Completar regra de câmbio</h2><span class="note">${falta.length} operação(ões) · nenhum valor muda sozinho</span></div><div class="tw"><table><tbody>
      ${falta.map(f => `<tr><td><b class="mono">${esc(f.o.id)}</b>${f.aditivo ? ' · ' + esc(f.aditivo.rotulo) : ''} ${esc(f.o.cliente || '')}</td><td class="note">${esc(f.faltas.slice(0, 2).join(' '))}</td><td><button class="btn ghost sm" data-evop="${esc(f.o.id)}">Completar</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
    box.querySelectorAll('[data-evop]').forEach(b => b.onclick = () => H.ir('ficha', b.dataset.evop));
    box.querySelectorAll('[data-evap]').forEach(b => b.onclick = () => { const [opId, k, ad] = b.dataset.evap.split('|'); if (H.apuracaoModal) H.apuracaoModal(opId, k, px, ad || ''); });
    box.querySelectorAll('[data-evok]').forEach(b => b.onclick = () => {
      const [opId, k, ad] = b.dataset.evok.split('|'), o = H.db.ops.find(x => x && x.id === opId), por = H.nomeUsuario(H.userKey);
      const aprovar = opc => (ad ? W.noAditivo(o, ad, v => W.aprovarReajusteEvento(H.db, v, k, px, por, null, opc)) : W.aprovarReajusteEvento(H.db, o, k, px, por, null, opc));
      let r = o ? aprovar() : { ok: false, msg: 'Operação não encontrada.' };
      if (!r.ok && r.conflito && confirm(`A parcela já tem um reajuste gravado antes (${r.conflito.obs}: ${W.fmtBRL(r.conflito.valor)}).\n\nSubstituir pelo reajuste deste evento? O anterior fica no histórico da parcela. Cancelar não muda nada.`))
        r = aprovar({ substituir: true });
      if (!r.ok) return H.toast(esc(r.msg));
      H.salvar(); H.toast(`Reajuste aprovado: ${W.fmtBRL(r.calculo.valor)} na parcela seguinte.`); H.render();
    });
  }
  async function blocoCambio(box, hoje) {
    if (!box) return;
    const lista = W.parcelasComCambio(H.db, hoje).filter(p => p.pendente || p.chegou);
    if (!lista.length) { box.innerHTML = ''; return; }
    await buscarPtaxes([...new Set(lista.flatMap(p => p.datas))]);
    if (!box.isConnected) return;
    const n = v => (+v || 0).toFixed(4).replace('.', ','), pode = H.pode('fin.lancar');
    box.innerHTML = `<div class="box"><div class="box-h"><h2>Correção cambial das parcelas</h2><span class="note">confira e confirme: o sistema não altera a parcela sozinho</span></div><div class="tw"><table><thead><tr><th>Parcela</th><th>PTAX</th><th class="num">Referência</th><th class="num">Valor</th><th class="num">Ajuste</th><th class="num">Corrigido</th><th></th></tr></thead><tbody>
      ${lista.map(p => { const c = W.calcularAjusteLancamento(H.db, p.l, ptaxesDia, hoje), rot = `<b class="mono">${esc(p.o.id)}</b> ${p.n}ª parcela<br><small class="note">${esc(p.o.cliente || '')}</small>`;
        if (c.erro) return `<tr><td>${rot}</td><td colspan="6" class="note">${esc(c.erro)}</td></tr>`;
        return `<tr><td>${rot}</td><td class="mono">${n(c.ptax)}<br><small class="note">${W.dataBR(c.data)}${c.atraso ? ' · maior PTAX, em atraso' : ''}</small></td><td class="num">${n(c.referencia)}</td><td class="num">${W.fmtBRL(c.valorOriginal)}</td><td class="num">${c.dentro ? 'na faixa' : W.fmtBRL(c.ajuste)}</td><td class="num"><b>${W.fmtBRL(c.corrigido)}</b></td><td>${pode ? `<button class="btn sm" data-ajc="${esc(p.l._id)}">Confirmar</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div></div>`;
    box.querySelectorAll('[data-ajc]').forEach(b => b.onclick = () => {
      const l = H.db.fin.find(x => x && x._id === b.dataset.ajc); if (!l) return;
      const r = W.confirmarAjusteCambial(l, W.calcularAjusteLancamento(H.db, l, ptaxesDia, hoje), H.nomeUsuario(H.userKey));
      if (!r.ok) return H.toast(esc(r.msg));
      H.salvar(); H.toast('Parcela corrigida.'); H.render();
    });
  }

  /* ================= LANÇAMENTOS ================= */
  H.telas.lanc = function (el) {
    if (!H.pode('fin.lancar')) { el.innerHTML = '<div class="banner">Acesso restrito ao Financeiro.</div>'; return; }
    const db = H.db;
    const q = F.q.trim().toLowerCase();
    const hj = W.hojeISO();
    const lista = db.fin.filter(l => l && (F.empresa === 'todas' || (l.empresa || 'WindGate') === F.empresa)
      && (F.vencidos ? (!W.realizado(l) && !W.transferencia(l) && W.vencDe(l) < hj) : q ? W.lancBatePesquisa(db, l, q) : W.mesDe(W.vencDe(l)) === F.mes)
      && (!F.tipo || l.tipo === F.tipo) && (!F.status || l.status === F.status) && (!F.op || l.op === F.op))
      .sort((a, b) => W.vencDe(a).localeCompare(W.vencDe(b)));
    const ops = [...new Set(db.fin.map(l => l && l.op).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }));
    const ent = lista.filter(W.ehReceita).reduce((s, l) => s + (+l.valor || 0), 0), sai = lista.filter(l => !W.ehReceita(l)).reduce((s, l) => s + (+l.valor || 0), 0);
    el.innerHTML = `
      <div class="head"><div><h1>Lançamentos</h1><p class="sub">${F.vencidos ? 'Vencidos sem baixa, de todos os meses <button class="btn ghost sm" id="lvx">✕ tirar filtro</button>' : q ? 'Busca em todos os meses' : 'Vencimentos de ' + mesExt(F.mes)}${H.pode('fin.ver') ? ` · entradas ${W.fmtBRL(ent)} · saídas ${W.fmtBRL(sai)}` : ''}</p></div>${filtrosTopo()}</div>
      <div class="box"><div class="filters">
        <input type="search" id="lq" placeholder="Buscar em todos os meses: descrição, operação, valor…" value="${esc(F.q)}">
        <select id="lt" class="inp"><option value="">Receitas e despesas</option><option ${F.tipo === 'Receita' ? 'selected' : ''}>Receita</option><option ${F.tipo === 'Despesa' ? 'selected' : ''}>Despesa</option></select>
        <select id="ls" class="inp"><option value="">Previsto e realizado</option><option ${F.status === 'Previsto' ? 'selected' : ''}>Previsto</option><option ${F.status === 'Realizado' ? 'selected' : ''}>Realizado</option></select>
        <select id="lo" class="inp"><option value="">Todas as operações</option>${ops.map(o => `<option ${F.op === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>
        <span class="note">${lista.length} lançamento(s)</span></div>
        ${tabelaLanc(lista)}</div>`;
    ligarTopo(el); ligarLanc(el);
    const lq = el.querySelector('#lq');
    lq.addEventListener('input', () => { F.q = lq.value; clearTimeout(lq._t); lq._t = setTimeout(() => { H.render(); const n = document.querySelector('#lq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 300); });
    el.querySelector('#lt').onchange = e => { F.tipo = e.target.value; H.render(); };
    el.querySelector('#ls').onchange = e => { F.status = e.target.value; H.render(); };
    el.querySelector('#lo').onchange = e => { F.op = e.target.value; H.render(); };
    const lvx = el.querySelector('#lvx'); if (lvx) lvx.onclick = () => { F.vencidos = false; H.render(); };
  };

  /* ================= RESULTADO POR OPERAÇÃO ================= */
  H.telas.resop = function (el) {
    if (!H.podeFin()) { el.innerHTML = '<div class="banner">Acesso restrito ao Financeiro.</div>'; return; }
    /* Mesma regra da Carteira: contêiner compartilhado = uma linha da mãe com o total; ▸ abre as filhas. */
    const cart = W.carteiraOps(H.db, F.empresa, 'todas', W.hojeISO()), ops = Object.fromEntries((H.db.ops || []).filter(o => o && o.id).map(o => [o.id, o]));
    /* Filtro Em andamento / Concluídas / Todas: andamento = etapa que não é Concluída nem Entregue (sem cadastro = concluída). */
    const fRes = H.resopFiltro = H.resopFiltro || 'todas', andando = r => W.emCarteira(ops[r.op]);
    const rs = cart.linhas.filter(r => fRes === 'todas' || (fRes === 'andamento') === andando(r)).sort((a, b) => String(b.op).localeCompare(String(a.op), 'pt-BR', { numeric: true }));
    const r2 = v => Math.round((+v + Number.EPSILON) * 100) / 100, soma = (xs, k) => r2(xs.reduce((a, r) => a + (r[k] || 0), 0));
    const tot = { rec: soma(rs, 'receita'), desp: soma(rs, 'custo'), res: soma(rs, 'lucro'), sr: soma(rs, 'faltaReceber') };
    const lucAnd = cart.total.lucroAberto, lucTot = cart.total.lucro, lucConc = r2(lucTot - lucAnd);
    const abertas = H.resopAbertas = H.resopAbertas || {};
    const linha = (r, filha) => `<tr class="click" data-op="${esc(r.op)}"><td class="mono">${filha ? '&nbsp;&nbsp;↳ ' : ''}${r.filhas ? `<button class="btn ghost sm" data-abre="${esc(r.op)}" aria-label="Abrir clientes" style="padding:0 6px">${abertas[r.op] ? '▾' : '▸'}</button> ` : ''}<b>${esc(r.op)}</b><br><small class="note">${esc(r.cliente || '')}</small></td><td>${r.status ? H.pillStatus(r.status) : '<span class="note">—</span>'}</td>
        <td class="num">${W.fmtBRL(r.receita)}</td><td class="num">${W.fmtBRL(r.custo)}</td><td class="num ${r.lucro < 0 ? 'neg' : 'pos'}"><b>${W.fmtBRL(r.lucro)}</b></td>
        <td class="num">${r.margem == null ? '—' : (r.margem * 100).toFixed(1) + '%'}</td><td class="num">${W.fmtBRL(r.faltaReceber)}</td><td class="num ${r.caixa < 0 ? 'neg' : ''}">${W.fmtBRL(r.caixa)}</td></tr>`;
    el.innerHTML = `
      <div class="head"><div><h1>Resultado por operação</h1><p class="sub">Operação inteira, todos os meses: receita, custos, margem e o que ainda falta receber. Contêiner compartilhado numa linha só (▸ abre os clientes).</p></div>${filtrosTopo()}</div>
      <div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin-bottom:12px">
        <div class="kpi"><span class="lbl">Lucro total</span><span class="v">${W.fmtBRL(lucTot)}</span><span class="d">${cart.linhas.length} operação(ões)</span></div>
        <div class="kpi"><span class="lbl">Lucro das operações em andamento</span><span class="v">${W.fmtBRL(lucAnd)}</span><span class="d">= lucro em carteira</span></div>
        <div class="kpi"><span class="lbl">Lucro das concluídas</span><span class="v">${W.fmtBRL(lucConc)}</span><span class="d">Concluída, Entregue ou sem etapa</span></div></div>
      <div class="btns" style="margin-bottom:10px"><div class="seg">${[['andamento', 'Em andamento'], ['concluidas', 'Concluídas'], ['todas', 'Todas']].map(([v, l]) => `<button data-resf="${v}" class="${fRes === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="box"><div class="tw"><table><thead><tr><th>Operação</th><th>Etapa</th><th class="num">Receita</th><th class="num">Custos</th><th class="num">Resultado</th><th class="num">Margem s/ receita</th><th class="num">Falta receber</th><th class="num">Caixa hoje</th></tr></thead><tbody>
      ${rs.map(r => linha(r) + (r.filhas && abertas[r.op] ? r.filhas.map(f => linha(f, true)).join('') : '')).join('')}
      </tbody><tfoot><tr><td colspan="2">Total</td><td class="num">${W.fmtBRL(tot.rec)}</td><td class="num">${W.fmtBRL(tot.desp)}</td><td class="num">${W.fmtBRL(tot.res)}</td><td class="num">${tot.rec ? (tot.res / tot.rec * 100).toFixed(1) + '%' : '—'}</td><td class="num">${W.fmtBRL(tot.sr)}</td><td></td></tr></tfoot></table></div></div>`;
    ligarTopo(el);
    el.querySelectorAll('[data-resf]').forEach(b => b.onclick = () => { H.resopFiltro = b.dataset.resf; H.render(); });
    el.querySelectorAll('[data-abre]').forEach(b => b.onclick = e => { e.stopPropagation(); abertas[b.dataset.abre] = !abertas[b.dataset.abre]; H.render(); });
    el.querySelectorAll('[data-op]').forEach(x => x.onclick = () => H.ir('ficha', x.dataset.op));
  };

  /* ================= Tabela e edição de lançamento ================= */
  function tabelaLanc(lista, opt) {
    if (!lista.length) return '<p class="empty">Nenhum lançamento aqui.</p>';
    const hoje = W.hojeISO(), contas = opt && opt.contas, aprova = H.aprova();
    return `<div class="tw"><table><thead><tr><th>Vencimento</th><th>Descrição</th><th>Operação</th><th>Empresa</th><th>Tipo</th><th class="num">Valor</th><th>Situação</th>${contas ? '<th>Autorização</th>' : ''}<th></th></tr></thead><tbody>
      ${lista.map(l => { const v = W.vencDe(l), venc = !W.realizado(l) && v < hoje;
        const sit = W.realizado(l) ? `<span class="pill ok">${W.ehReceita(l) ? 'Recebido' : 'Pago'} ${W.dataBR(l.liquidadoEm).slice(0, 5)}</span>` : venc ? '<span class="pill crit">Vencido</span>' : v === hoje ? '<span class="pill warn">Vence hoje</span>' : '<span class="pill info">Previsto</span>';
        const aut = contas ? '<td>' + (l.autorizadoEm ? `<span class="pill ok">Autorizado · ${esc(l.autorizadoPor || '')}</span>` : W.ehReceita(l) ? '<span class="note">—</span>' : aprova ? `<button class="btn sm blue" data-aut="${esc(l._id)}">Autorizar</button>` : '<span class="pill warn">Aguardando Samir</span>') + '</td>' : '';
        return `<tr><td class="mono">${W.dataBR(v)}</td><td>${esc(l.desc || '—')}${l.recId ? ` <span class="note">(fixa ${l.recIdx}/${l.recTot})</span>` : ''}${l.categoria ? `<br><small class="note">${esc(l.categoria)}</small>` : ''}${W.partesDeComprovante(l).map(t => `<br><small class="note">${esc(t)}</small>`).join('')}${l.baixaParcial ? `<br><small class="note">baixa parcial de ${W.fmtBRL(l.baixaParcial.valorOriginal)}</small>` : ''}</td>
          <td class="mono">${esc(l.op || '—')}</td><td>${esc(l.empresa || 'WindGate')}</td><td><span class="pill ${W.ehReceita(l) ? 'ok' : 'crit'}">${esc(l.tipo || 'Despesa')}</span></td>
          <td class="num"><b>${W.fmtBRL(l.valor)}</b></td><td>${sit}${W.realizado(l) ? (() => { const s = W.situacaoLanc(l), falta = [!s.classificado && 'classificação', !s.contraparte && 'contraparte', !s.nota && 'nota', !s.comprovante && 'comprovante'].filter(Boolean); return falta.length ? `<br><small class="note" title="Para o fechamento do trimestre">falta: ${falta.join(', ')}</small>` : ''; })() : ''}</td>${aut}
          <td class="num" style="white-space:nowrap">${W.linkPerdido(l.comp) ? `<span class="pill crit" title="O arquivo ficou no disco do servidor e foi apagado numa publicação. Envie de novo.">comprovante perdido</span>` : l.comp ? `<a class="btn ghost sm" href="${esc(l.comp)}" target="_blank" rel="noopener">Comprovante</a>` : ''}${!W.realizado(l) ? `<button class="btn sm blue" data-bcomp="${esc(l._id)}" title="Envie o comprovante: a IA lê e o Hub confere antes de baixar">Baixar com comprovante</button><button class="btn sm" data-baixa="${esc(l._id)}">Dar baixa</button>` : ''}<button class="btn ghost sm" data-ed="${esc(l._id)}">Editar</button></td></tr>`; }).join('')}
    </tbody></table></div>`;
  }
  H.tabelaLanc = tabelaLanc;

  function ligarLanc(el) {
    const achar = id => H.db.fin.find(l => l && l._id === id);
    el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => editarLanc(achar(b.dataset.ed)));
    el.querySelectorAll('[data-baixa]').forEach(b => b.onclick = () => darBaixa(achar(b.dataset.baixa)));
    el.querySelectorAll('[data-bcomp]').forEach(b => b.onclick = () => baixarComComprovante(achar(b.dataset.bcomp)));
    el.querySelectorAll('[data-aut]').forEach(b => b.onclick = () => {
      const l = achar(b.dataset.aut); if (!l) return H.render();
      l.autorizadoEm = new Date().toISOString(); l.autorizadoPor = H.nomeUsuario(H.userKey);
      H.salvar(); H.toast('Pagamento autorizado'); H.render();
    });
  }
  H.ligarLanc = ligarLanc;

  function darBaixa(l) {
    if (!l) return;
    const rec = W.ehReceita(l);
    const tv = !rec ? W.travaFabrica(H.db, l) : null;
    if (tv && tv.bloqueia) {
      const samir = H.pode('fin.autorizar');
      const mt = H.modal('Pagamento à fábrica travado', `<p>A cota destas filhas ainda não foi recebida. Pagar agora é adiantar <b>${W.fmtBRL(tv.descoberto)}</b> pelo cliente.</p>
        <div class="list" style="margin-top:8px">${tv.abertas.map(f => `<div class="row"><span><b>${esc(f.op)}</b> ${esc(f.cliente)}<br><small class="note">cota ${W.fmtBRL(f.cota)} · recebido ${W.fmtBRL(f.recebido)}</small></span><span class="num">${W.fmtBRL(f.descoberto)}</span></div>`).join('')}</div>
        ${samir ? '' : '<p class="note" style="margin-top:8px">Só o Samir libera este pagamento.</p>'}`,
        `<button class="btn" data-x>Fechar</button>${samir ? '<button class="btn pri" id="lbf">Liberar mesmo assim</button>' : ''}`);
      const lb = mt.querySelector('#lbf'); if (lb) lb.onclick = () => { W.liberarFabrica(H.db, l._id, H.nomeUsuario(H.userKey)); H.salvar(); H.fecharModal(); darBaixa(H.db.fin.find(x => x && x._id === l._id)); };
      return;
    }
    /* 06/12 · Bloco 3: consumo de conta de crédito (conta gráfica de ICMS, crédito na Ágil) não sai de banco: pede o documento e respeita o saldo. */
    if (W.ehConsumoCredito(H.db, l)) return baixaCredito(l);
    const contas = W.contasAtivas(H.db).filter(c => (c.empresa || 'WindGate') === (l.empresa || 'WindGate') && !W.ehContaCredito(c));
    const linha = (i, v) => `<div class="fields" data-cp="${i}" style="border-top:1px solid var(--line);padding-top:8px;margin-top:8px">
        <div class="f"><label class="lbl">Valor (R$)</label><input data-k="valor" type="number" step="0.01" value="${v != null ? (+v).toFixed(2) : ''}"></div>
        <div class="f"><label class="lbl">Data</label><input data-k="data" type="date" value="${W.hojeISO()}"></div>
        <div class="f w2"><label class="lbl">Arquivo do comprovante</label><input data-k="arquivo" type="file" accept=".pdf,image/*"></div>
        <div class="f w2"><label class="lbl">ou link (Pix, TED, extrato, contrato de câmbio)</label><input data-k="link" type="url" placeholder="https://…" value="${i === 0 ? esc(l.comp || '') : ''}"></div>
        <div class="f"><label class="lbl">ID da transação</label><input data-k="idTransacao" placeholder="end-to-end / autenticação"></div>
        <div class="f"><label class="lbl">Valor total do comprovante</label><input data-k="valorTotal" type="number" step="0.01" placeholder="se pagou vários lançamentos"></div>
        <div class="f w4"><label class="lbl">Observação</label><input data-k="obs" placeholder="referente a…"></div></div>`;
    const m = H.modal(`${rec ? 'Receber' : 'Pagar'} · ${l.desc || l.op || ''}`, `<p class="note">Previsto: <b>${W.fmtBRL(+l.valor || 0)}</b>. <b>Sem comprovante não há baixa.</b> Vários comprovantes: a baixa é total quando a soma fecha o valor; com menos, a baixa é parcial e o saldo fica em aberto.</p>
      <div class="fields" style="margin-top:6px"><div class="f w2"><label class="lbl" for="bcta">Conta</label><select id="bcta"><option value="">— conta de ${rec ? 'entrada' : 'saída'} —</option>${contas.map(c => `<option value="${esc(c.id)}" ${l.contaId === c.id ? 'selected' : ''}>${esc((c.empresa === 'JeT' ? 'JeT' : 'SF') + ' · ' + (c.banco || '') + ' ' + (c.nome || ''))}</option>`).join('')}</select></div></div>
      <div id="bcps">${linha(0, +l.valor || 0)}</div>
      <p style="margin-top:8px"><button class="btn sm" id="bmais" type="button">+ outro comprovante</button>${/duimp|imposto|tributo|\bii\b|\bipi\b/i.test(`${l.desc || ''} ${l.categoria || ''}`) && l.op ? ' <button class="btn sm" id="bduimp" type="button">Um comprovante da DUIMP para os tributos</button>' : ''}</p>
      ${!rec && !l.autorizadoEm ? '<p class="banner" style="margin-top:12px">Este pagamento ainda não foi autorizado pelo Samir.</p>' : ''}`,
      `<button class="btn" data-x>Cancelar</button><button class="btn blue" id="bok">Confirmar ${rec ? 'recebimento' : 'pagamento'}</button>`);
    let n = 1;
    m.querySelector('#bmais').onclick = () => { m.querySelector('#bcps').insertAdjacentHTML('beforeend', linha(n++, null)); };
    const bd = m.querySelector('#bduimp'); if (bd) bd.onclick = () => { H.fecharModal(); alocarDuimp(l); };
    m.querySelector('#bok').onclick = async e => {
      l = H.db.fin.find(x => x && x._id === l._id);
      if (!l) { H.fecharModal(); H.toast('Este lançamento foi removido por outra pessoa. Nada foi gravado.'); H.render(); return; }
      const btn = e.target; btn.disabled = true;
      try {
        const cps = [];
        for (const box of m.querySelectorAll('[data-cp]')) {
          const g = k => box.querySelector(`[data-k="${k}"]`), arq = g('arquivo').files[0];
          let link = g('link').value.trim(); if (arq) link = await subirArquivo(arq);
          const valor = +g('valor').value || 0; if (!(valor > 0) && !link) continue;
          cps.push({ valor, data: g('data').value, link, idTransacao: g('idTransacao').value.trim(), obs: g('obs').value.trim(), valorTotal: +g('valorTotal').value > 0 ? +g('valorTotal').value : valor, contaId: m.querySelector('#bcta').value, tipo: arq || link ? 'arquivo' : 'outro' });
        }
        if (!cps.length || cps.some(c => !c.link)) { btn.disabled = false; return H.toast('⛔ Anexe o comprovante (arquivo ou link) de cada valor: sem comprovante a baixa fica travada.'); }
        aplicarComprovantes(l, cps, false, btn);
      } catch (x) { btn.disabled = false; H.toast('Não consegui enviar o comprovante: ' + esc(x.message)); }
    };
  }
  async function subirArquivo(f) {
    const fd = new FormData(); fd.append('arquivo', f);
    const r = await H.api('/api/upload', { method: 'POST', body: fd }); const j = await r.json().catch(() => ({}));
    if (!j.success) throw new Error(j.message || 'falha no envio'); return H.linkDoUpload(j);
  }
  /** Grava os comprovantes (total, parcial ou com valor ajustado) e avisa. */
  function aplicarComprovantes(l, cps, ajustar, btn) {
    const quem = H.nomeUsuario(H.userKey), r = W.registrarComprovantes(H.db, l._id, cps, { quem, ajustarValor: !!ajustar });
    if (r.erro) {
      if (btn) btn.disabled = false;
      if (r.maior) { const mm = H.modal('Comprovante maior que o lançamento', `<p>${esc(r.erro)}</p>`, '<button class="btn" data-x>Cancelar</button><button class="btn pri" id="ajv">Ajustar valor e dar baixa</button>');
        mm.querySelector('#ajv').onclick = () => { H.fecharModal(); aplicarComprovantes(H.db.fin.find(x => x && x._id === l._id), cps, true); }; return; }
      return H.toast('⛔ ' + esc(r.erro));
    }
    H.salvar(); H.fecharModal();
    H.toast(r.total ? `Baixado: ${esc(r.lanc.desc || r.lanc.op || '')} — <b>${W.fmtBRL(r.lanc.valor)}</b> em ${W.dataBR(r.lanc.liquidadoEm).slice(0, 5)}` : `Baixa parcial de <b>${W.fmtBRL(r.lanc.valor)}</b>; saldo de <b>${W.fmtBRL(r.saldo.valor)}</b> continua em aberto.`);
    H.render();
  }
  /** 3.7 Um comprovante da DUIMP para vários tributos: sugere a divisão pelos tributos em aberto (CBS e IBS fora). */
  function alocarDuimp(l) {
    const sug = W.sugerirDivisaoDuimp(H.db, l.op, 0);
    const m = H.modal(`Comprovante da DUIMP · ${esc(l.op)}`, `<div class="fields"><div class="f"><label class="lbl" for="dv">Valor do comprovante (R$)</label><input id="dv" type="number" step="0.01" value="${sug.soma.toFixed(2)}"></div>
      <div class="f"><label class="lbl" for="dd">Data</label><input id="dd" type="date" value="${W.hojeISO()}"></div><div class="f w2"><label class="lbl" for="di">ID da transação</label><input id="di"></div>
      <div class="f w2"><label class="lbl" for="da">Arquivo</label><input id="da" type="file" accept=".pdf,image/*"></div><div class="f w2"><label class="lbl" for="dl">ou link</label><input id="dl" type="url"></div></div>
      <div class="tw" style="margin-top:8px"><table class="mini"><thead><tr><th>Tributo</th><th class="num">Alocar (R$)</th></tr></thead><tbody>${sug.alocacoes.map(a => `<tr><td>${esc(a.desc)}</td><td class="num"><input class="inp" style="width:120px;text-align:right" data-al="${esc(a.lancId)}" type="number" step="0.01" value="${a.valor.toFixed(2)}"></td></tr>`).join('') || '<tr><td colspan="2" class="empty">Nenhum tributo em aberto nesta operação.</td></tr>'}</tbody></table></div>
      <p class="note" id="dsoma" style="margin-top:6px"></p>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="dok">Alocar e dar baixa</button>');
    const soma = () => { const s = [...m.querySelectorAll('[data-al]')].reduce((a, i) => a + (+i.value || 0), 0), v = +m.querySelector('#dv').value || 0; m.querySelector('#dsoma').innerHTML = `Alocado ${W.fmtBRL(s)} de ${W.fmtBRL(v)}${s > v + 0.005 ? ' — <b>acima do comprovante: bloqueado</b>' : v - s > 0.005 ? ` · sobra ${W.fmtBRL(v - s)} do comprovante para alocar depois` : ' · confere'}`; };
    m.querySelectorAll('input').forEach(i => i.addEventListener('input', soma)); soma();
    m.querySelector('#dok').onclick = async () => {
      let link = m.querySelector('#dl').value.trim(); const arq = m.querySelector('#da').files[0];
      try { if (arq) link = await subirArquivo(arq); } catch (x) { return H.toast('Não consegui enviar: ' + esc(x.message)); }
      if (!link) return H.toast('⛔ Anexe o comprovante da DUIMP.');
      const als = [...m.querySelectorAll('[data-al]')].map(i => ({ lancId: i.dataset.al, valor: +i.value || 0 }));
      const r = W.alocarComprovante(H.db, { valor: +m.querySelector('#dv').value, data: m.querySelector('#dd').value, idTransacao: m.querySelector('#di').value.trim(), link, tipo: 'extrato' }, als, { quem: H.nomeUsuario(H.userKey) });
      if (r.erro) return H.toast('⛔ ' + esc(r.erro));
      H.salvar(); H.fecharModal(); H.toast(`Comprovante alocado em ${r.resultados.length} tributo(s)${r.saldoComprovante > 0.005 ? `; sobra ${W.fmtBRL(r.saldoComprovante)} para alocar` : ''}.`); H.render();
    };
  }
  /** 3.4 Consumo de conta de crédito: documento no lugar do comprovante bancário, dentro do saldo. */
  function baixaCredito(l) {
    const c = W.contaCreditoDe(H.db, l), s = W.saldoContaCredito(H.db, c.id, l._id), icms = /gr[aá]fica/i.test(`${c.banco} ${c.nome}`);
    const m = H.modal(`Consumir crédito · ${esc(c.nome || c.banco)}`, `<p>Saldo da conta: <b>${W.fmtBRL(s.saldo)}</b> (aportes ${W.fmtBRL(s.aportes)} − consumos ${W.fmtBRL(s.consumos)}).</p>
      <div class="fields" style="margin-top:8px"><div class="f"><label class="lbl" for="kv">Valor (R$)</label><input id="kv" type="number" step="0.01" value="${(+l.valor || 0).toFixed(2)}"></div><div class="f"><label class="lbl" for="kd">Data</label><input id="kd" type="date" value="${W.hojeISO()}"></div>
      <div class="f w2"><label class="lbl" for="ka">${icms ? 'Extrato da conta gráfica ou valor apurado pela Gil (opcional se a NF de entrada estiver vinculada)' : 'Prestação de contas ou nota de débito da Ágil'}</label><input id="ka" type="file" accept=".pdf,image/*"></div>
      <div class="f w4"><label class="lbl" for="kl">ou link do documento</label><input id="kl" type="url"></div></div>
      ${icms ? `<p class="note" style="margin-top:6px">${(l.notas || []).length ? '✓ NF de entrada vinculada.' : 'Vincule a NF de entrada da operação em <b>Editar → Dados fiscais</b>, ou anexe o extrato da conta gráfica.'}</p>` : ''}`,
      '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="kok">Consumir</button>');
    m.querySelector('#kok').onclick = async () => {
      let link = m.querySelector('#kl').value.trim(); const arq = m.querySelector('#ka').files[0];
      try { if (arq) link = await subirArquivo(arq); } catch (x) { return H.toast('Não consegui enviar: ' + esc(x.message)); }
      const v = +m.querySelector('#kv').value || 0, trava = W.travaBaixa(H.db, l, { valor: v, docCredito: link || null });
      if (trava) return H.toast('⛔ ' + esc(trava));
      const x = H.db.fin.find(y => y && y._id === l._id); if (!x) return H.fecharModal();
      if (link) x.docCredito = { link, em: new Date().toISOString(), por: H.nomeUsuario(H.userKey) };
      W.realizar(x, v, m.querySelector('#kd').value); x.baixaPor = H.nomeUsuario(H.userKey);
      x.alteracoes = (x.alteracoes || []).concat([{ em: new Date().toISOString(), por: x.baixaPor, acao: `consumo de crédito (${c.nome || c.banco})` }]);
      H.salvar(); H.fecharModal(); H.toast(`Crédito consumido: <b>${W.fmtBRL(v)}</b>. Saldo: ${W.fmtBRL(W.saldoContaCredito(H.db, c.id).saldo)}.`); H.render();
    };
  }
  /** 3.5 "Baixar com comprovante": envia o arquivo, a IA lê e o Hub confere. Tudo bate → baixa; senão, 3 opções. */
  function baixarComComprovante(l) {
    if (!l) return;
    if (W.ehConsumoCredito(H.db, l)) return baixaCredito(l);
    const m = H.modal(`Baixar com comprovante · ${esc(l.desc || l.op || '')}`, `<p class="note">Previsto ${W.fmtBRL(+l.valor || 0)}, vencimento ${W.dataBR(W.vencDe(l))}. A IA lê o comprovante e o Hub confere valor, CNPJ, data, ID e se não é agendamento.</p>
      <div class="fields" style="margin-top:8px"><div class="f w4"><label class="lbl" for="kc">Comprovante (PDF ou imagem)</label><input id="kc" type="file" accept=".pdf,image/*"></div></div><p class="note" id="kst"></p>`,
      '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="kler">Ler e conferir</button>');
    m.querySelector('#kler').onclick = async e => {
      const f = m.querySelector('#kc').files[0]; if (!f) return H.toast('Escolha o comprovante.');
      e.target.disabled = true; const st = m.querySelector('#kst'); st.textContent = 'Enviando e lendo…';
      try {
        const link = await subirArquivo(f);
        const b64 = await new Promise((ok, erro) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = erro; fr.readAsDataURL(f); });
        const r = await H.api('/api/ia/comprovante', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ arquivo: { nome: f.name, mime: f.type || 'application/pdf', base64: b64 }, empresa: l.empresa || 'WindGate' }) });
        const j = await r.json().catch(() => ({}));
        if (!j.success) { H.fecharModal(); H.toast(esc(j.message || 'Não consegui ler: use Dar baixa e preencha à mão.')); return darBaixa(l); }
        const cf = W.conferirComprovanteBaixa(H.db, H.db.fin.find(x => x && x._id === l._id), j.sugestao.leitura);
        const cp = Object.assign({}, cf.comprovante, { link, lidoPorIA: true, contaId: l.contaId || '' });
        H.fecharModal();
        if (cf.bloqueado) return H.modal('Baixa bloqueada', `<p>${cf.bloqueios.map(esc).join('<br>')}</p><p class="note" style="margin-top:6px">Nada foi gravado.</p>`, '<button class="btn" data-x>Fechar</button>');
        if (cf.ok) return aplicarComprovantes(l, [cp], false);
        const md = H.modal('Comprovante não confere', `<p>Nada foi gravado.</p><div class="list" style="margin-top:8px">${cf.divergencias.map(d => `<div class="row"><span>⚠ ${esc(d.msg)}</span></div>`).join('')}</div>
          <p class="note" style="margin-top:8px">Previsto ${W.fmtBRL(+l.valor || 0)} em ${W.dataBR(W.vencDe(l))} × comprovante ${cf.leitura.valor ? W.fmtBRL(cf.leitura.valor) : '—'} em ${cf.leitura.data ? W.dataBR(cf.leitura.data) : '—'}.</p>`,
          `<button class="btn" data-x>Cancelar</button>${cf.leitura.valor && cf.leitura.data && cf.leitura.valor < (+l.valor || 0) ? '<button class="btn" id="kpar">Baixa parcial</button>' : ''}${cf.leitura.valor && cf.leitura.data ? '<button class="btn pri" id="kaj">Ajustar valor e dar baixa</button>' : ''}`);
        const par = md.querySelector('#kpar'); if (par) par.onclick = () => aplicarComprovantes(l, [cp], false);
        const aj = md.querySelector('#kaj'); if (aj) aj.onclick = () => {
          const x = H.db.fin.find(y => y && y._id === l._id); if (!x) return H.fecharModal();
          if (cp.valor < (+x.valor || 0)) { x.alteracoes = (x.alteracoes || []).concat([{ em: new Date().toISOString(), por: H.nomeUsuario(H.userKey), acao: `valor ajustado de ${W.fmtBRL(x.valor)} para ${W.fmtBRL(cp.valor)} pelo comprovante` }]); x.valorAntesDoAjuste = x.valor; x.valor = cp.valor; }
          aplicarComprovantes(x, [cp], true);
        };
      } catch (x) { e.target.disabled = false; st.textContent = ''; H.toast('Não consegui enviar: ' + esc(x.message)); }
    };
  }

  function editarLanc(l, base) {
    const novo = !l, d = l || Object.assign({ tipo: 'Despesa', status: 'Previsto', empresa: 'WindGate', vencimento: W.hojeISO(), op: '' }, base || {});
    const ops = H.db.ops.map(o => o.id).sort((a, b) => String(b).localeCompare(String(a), 'pt-BR', { numeric: true }));
    const sel = (a, b) => a === b ? 'selected' : '';
    const m = H.modal(novo ? 'Novo lançamento' : 'Editar lançamento', `<div class="fields">
      <div class="f"><label class="lbl" for="et">Tipo</label><select id="et"><option ${sel(d.tipo, 'Despesa')}>Despesa</option><option ${sel(d.tipo, 'Receita')}>Receita</option></select></div>
      <div class="f"><label class="lbl" for="ev">Valor previsto (R$)</label><input id="ev" type="number" step="0.01" value="${d.valorPrevisto != null ? d.valorPrevisto : d.valor || ''}"></div>
      <div class="f"><label class="lbl" for="ed">Vencimento</label><input id="ed" type="date" value="${W.soData(d.vencimento || d.data)}"></div>
      <div class="f"><label class="lbl" for="ee">Empresa</label><select id="ee"><option value="WindGate" ${sel(d.empresa, 'WindGate')}>WindGate / SF</option><option value="JeT" ${sel(d.empresa, 'JeT')}>JeT</option></select></div>
      <div class="f w2"><label class="lbl" for="eo">Operação</label><select id="eo"><option value="WindGate">Sem operação (despesa da empresa)</option>${ops.map(o => `<option ${sel(d.op, o)}>${esc(o)}</option>`).join('')}</select></div>
      <div class="f w2"><label class="lbl" for="ec">Categoria</label><select id="ec">${CATEGORIAS.map(c => `<option value="${esc(c)}" ${sel(d.categoria || '', c)}>${esc(c || 'Sem categoria')}</option>`).join('')}</select></div>
      <div class="f w4"><label class="lbl" for="ex">Descrição interna</label><input id="ex" value="${esc(d.desc || '')}"></div>
      <div class="f w2" data-classe><label class="lbl" for="ecl">Classe de custo <small class="note">(obrigatória em despesa de operação)</small></label><select id="ecl"><option value="">— escolha —</option>${(W.CLASSES || []).map(([k, r]) => `<option value="${k}" ${d.custo === k ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select><small class="note" id="eclsug"></small></div>
      ${(d.tipo || 'Despesa') === 'Receita' || novo ? `<div class="f w4"><label class="lbl" for="exc">Descrição para o cliente (desembolso e portal)</label><input id="exc" value="${esc(d.descCliente || '')}" placeholder="Vazio: nº da parcela, pela ordem"></div>
        <div class="f w4"><label class="lbl" for="exs">Linha de apoio para o cliente (opcional)</label><input id="exs" value="${esc(d.subCliente || '')}" placeholder="ex.: Embarque previsto 25/11/2026 · transit time 45 dias"></div>
        <div class="f w4"><label class="lbl" for="exl">O que este pagamento libera (aviso do próximo pagamento)</label><input id="exl" value="${esc(d.liberaCliente || '')}" placeholder="Vazio: texto padrão da parcela"></div>` : ''}
      <div class="f w2"><label class="lbl" for="es">Situação</label><select id="es"><option ${sel(d.status, 'Previsto')}>Previsto</option><option ${sel(d.status, 'Realizado')}>Realizado</option></select></div>
      <div class="f w2"><label class="lbl" for="eac">Conta</label><select id="eac"><option value="">— não definida —</option>${(((H.db.hubPainel || {})._fiscal || {}).contas || []).filter(c => c && c.ativa !== false).map(c => `<option value="${esc(c.id)}" ${d.contaId === c.id ? 'selected' : ''}>${esc((c.empresa === 'JeT' ? 'JeT' : 'SF') + ' · ' + (c.banco || '') + ' ' + (c.nome || ''))}</option>`).join('')}</select>${d.contaAutomatica ? '<small class="note">preenchida automaticamente: confira</small>' : ''}</div>
      <div class="f w2" data-real><label class="lbl" for="ebd">Data do pagamento</label><input id="ebd" type="date" value="${W.soData(d.liquidadoEm || '')}"></div>
      <div class="f w2" data-real><label class="lbl" for="ebv">Valor pago (R$)</label><input id="ebv" type="number" step="0.01" value="${d.valorPago != null ? d.valorPago : (W.realizado(d) ? d.valor || '' : '')}"><small class="note" id="ebdif"></small></div>
      <div class="f w2"><label class="lbl" for="ecp">Link do comprovante</label><input id="ecp" type="url" value="${esc(d.comp || '')}"></div>
      ${novo ? `<div class="f w4"><label class="lbl"><input type="checkbox" id="efx" style="width:auto"> Conta fixa mensal (gera 12 meses)</label></div>` : ''}
      ${blocoFiscal(d)}
      ${l && l.recId ? '<p class="note f w4">Lançamento de conta fixa: esta edição muda só este mês (o vencimento continua dentro do mês dele).</p>' : ''}</div>`,
      `${!novo && H.pode('fin.excluir') ? '<button class="btn" id="edel" style="margin-right:auto;color:var(--crit)">Excluir</button>' : ''}<button class="btn" data-x>Cancelar</button><button class="btn blue" id="eok">Salvar</button>`);
    /* Data e valor do pagamento só aparecem quando está realizado; a diferença para o previsto aparece na hora. */
    const real = () => m.querySelector('#es').value === 'Realizado';
    const mostrarReal = () => { m.querySelectorAll('[data-real]').forEach(x => { x.style.display = real() ? '' : 'none'; }); const p = +m.querySelector('#ev').value || 0, v = +m.querySelector('#ebv').value || 0, dif = Math.round((v - p) * 100) / 100;
      m.querySelector('#ebdif').textContent = real() && v && p && Math.abs(dif) >= 0.005 ? (dif > 0 ? 'juros/multa de ' : 'desconto de ') + W.fmtBRL(Math.abs(dif)) + ' sobre o previsto' : ''; };
    ['#es', '#ev', '#ebv'].forEach(s => m.querySelector(s).addEventListener('input', mostrarReal)); m.querySelector('#es').addEventListener('change', () => { if (real() && !m.querySelector('#ebd').value) m.querySelector('#ebd').value = W.hojeISO(); if (real() && !m.querySelector('#ebv').value) m.querySelector('#ebv').value = m.querySelector('#ev').value; mostrarReal(); });
    mostrarReal();
    /* 06/12 · 4.6: classe de custo só em despesa de operação. A descrição sugere; quem lança escolhe. */
    const opDe = () => m.querySelector('#eo').value, ehOpReal = () => (H.db.ops || []).some(o => o && o.id === opDe());
    const mostrarClasse = () => {
      const vis = m.querySelector('#et').value === 'Despesa' && ehOpReal(); m.querySelector('[data-classe]').style.display = vis ? '' : 'none';
      const sug = W.sugerirClasse ? W.sugerirClasse({ desc: m.querySelector('#ex').value, categoria: m.querySelector('#ec').value }) : '', el = m.querySelector('#eclsug');
      el.innerHTML = vis && sug && m.querySelector('#ecl').value !== sug ? `sugestão pela descrição: <a href="#" data-usa="${sug}">${esc(W.CLASSE_ROTULO[sug])}</a>` : '';
      const a = el.querySelector('[data-usa]'); if (a) a.onclick = e => { e.preventDefault(); m.querySelector('#ecl').value = a.dataset.usa; mostrarClasse(); };
    };
    ['#et', '#eo', '#ec', '#ecl'].forEach(s => m.querySelector(s).addEventListener('change', mostrarClasse)); m.querySelector('#ex').addEventListener('input', mostrarClasse); mostrarClasse();
    // Quem só lança não altera o que outra pessoa já baixou: só anexa o comprovante.
    const restrito = !novo && !H.pode('fin.excluir') && W.realizado(l) && l.por !== H.nomeUsuario(H.userKey);
    const fisc = ligarFiscal(m, d);
    if (restrito) { m.querySelectorAll('input,select,button').forEach(x => { if (x.id !== 'ecp' && !x.closest('[data-fiscal]') && x.tagName !== 'BUTTON') x.disabled = true; }); m.querySelector('.box-b').insertAdjacentHTML('afterbegin', '<p class="banner" style="margin-bottom:10px">Lançamento já baixado por outra pessoa: você pode anexar o comprovante e completar os dados fiscais. Outras mudanças, peça ao Davi.</p>'); }
    m.querySelector('#eok').onclick = () => {
      if (restrito) {
        const atual = H.db.fin.find(x => x && x._id === l._id); if (!atual) { H.fecharModal(); H.render(); return; }
        atual.comp = m.querySelector('#ecp').value.trim(); fisc.gravar(atual); H.salvar(); H.fecharModal(); H.toast('Comprovante e dados fiscais gravados'); H.render(); return;
      }
      if (!novo) { l = H.db.fin.find(x => x && x._id === l._id); if (!l) { H.fecharModal(); H.toast('Este lançamento foi removido por outra pessoa. Nada foi gravado.'); H.render(); return; } }
      const valor = +m.querySelector('#ev').value;
      if (!(valor > 0)) { H.toast('Informe um valor maior que zero'); return; }
      let venc = m.querySelector('#ed').value || W.hojeISO();
      // Conta fixa: o vencimento fica no próprio mês. A data do pagamento não tem essa trava.
      if (l && l.recId && l.mesRef) {
        const vf = W.vencimentoDaFixa(l.mesRef, venc);
        if (vf.ajustado) return H.toast(`Esta conta fixa é de ${l.mesRef.split('-').reverse().join('/')}: o vencimento tem de ser nesse mês (ficaria ${W.dataBR(vf.venc)}). Se o pagamento foi em outro mês, deixe o vencimento no mês dela e use <b>Data do pagamento</b>.`);
        venc = vf.venc;
      }
      const status = m.querySelector('#es').value;
      const pago = +m.querySelector('#ebv').value || 0, dataPg = m.querySelector('#ebd').value;
      if (status === 'Realizado' && dataPg && !W.ehISO(dataPg)) return H.toast('Data do pagamento inválida.');
      const campos = { tipo: m.querySelector('#et').value, valor, vencimento: venc, data: (l && l.data) || venc, empresa: m.querySelector('#ee').value,
        op: m.querySelector('#eo').value || 'WindGate', categoria: m.querySelector('#ec').value, desc: m.querySelector('#ex').value.trim(), descCliente: m.querySelector('#exc') ? m.querySelector('#exc').value.trim() : (l && l.descCliente) || '', subCliente: m.querySelector('#exs') ? m.querySelector('#exs').value.trim() : (l && l.subCliente) || '', liberaCliente: m.querySelector('#exl') ? m.querySelector('#exl').value.trim() : (l && l.liberaCliente) || '', status,
        comp: m.querySelector('#ecp').value.trim(), contaId: m.querySelector('#eac').value || '', liquidadoEm: status === 'Realizado' ? (dataPg || (l && l.liquidadoEm) || venc) : null };
      if (campos.contaId !== ((l && l.contaId) || '')) campos.contaAutomatica = false;
      const classe = m.querySelector('#ecl').value;
      if (W.exigeClasse && W.exigeClasse(H.db, campos)) { if (!classe) return H.toast('Escolha a <b>classe de custo</b>: despesa de operação precisa dela (a descrição só sugere).'); campos.custo = classe; }
      else if (classe && campos.tipo === 'Despesa') campos.custo = classe;
      /* 06/12 · 3.2: virar Realizado pelo Editar também exige comprovante (baixa antiga já realizada não é cobrada). */
      if (status === 'Realizado') {
        const trava = W.travaBaixa(H.db, Object.assign({}, l || {}, campos, { _id: l && l._id }), { jaRealizado: !!(l && W.realizado(l)), valor: pago > 0 ? pago : valor, link: campos.comp || null, docCredito: campos.comp || null });
        if (trava) return H.toast('⛔ ' + esc(trava));
      }
      /* Realizado: o valor do lançamento é o pago; o previsto e a diferença ficam guardados. */
      if (status === 'Realizado') { const pg = pago > 0 ? pago : valor, dif = Math.round((pg - valor) * 100) / 100; Object.assign(campos, { valor: pg, valorPago: pg, valorPrevisto: Math.abs(dif) >= 0.005 ? valor : null, diferencaBaixa: Math.abs(dif) >= 0.005 ? { tipo: dif > 0 ? 'juros' : 'desconto', valor: Math.abs(dif) } : null }); }
      else Object.assign(campos, { valorPago: null, valorPrevisto: null, diferencaBaixa: null });
      const eu = H.nomeUsuario(H.userKey);
      if (novo && m.querySelector('#efx') && m.querySelector('#efx').checked) {
        const s = W.novaSerie(H.db, Object.assign({ por: eu }, campos), 12, status === 'Realizado');
        H.salvar(); H.fecharModal(); H.toast(`Conta fixa criada: <b>${s.total} meses</b>`); H.render(); return;
      }
      if (W.lancBloqueadoNaMae(H.db, campos.op) && (novo || (l.op || '') !== campos.op)) return H.toast('O contêiner não recebe lançamento. Lance na filha ou use <b>Pagamento do contêiner</b>, no Custeio dele.');
      if (novo) { const nl = Object.assign({ _id: W.novoId(), por: eu, fixo: false, nf: '', criadoEm: new Date().toISOString() }, campos); fisc.gravar(nl); H.db.fin.unshift(nl); }
      else {
        // Pagamento autorizado que muda de valor, vencimento ou destino volta para autorização.
        if (l.autorizadoEm && (+l.valor !== +campos.valor || W.vencDe(l) !== campos.vencimento || (l.op || '') !== campos.op)) { campos.autorizadoEm = null; campos.autorizadoPor = null; H.toast('Valor ou vencimento mudou: o pagamento volta para autorização do Samir.'); } if (l.recId) { campos.fixo = true; campos.data = venc; } Object.assign(l, campos); fisc.gravar(l); if (status !== 'Realizado') { l.valorPago = null; l.valorPrevisto = null; } }
      H.salvar(); H.fecharModal(); H.toast(novo ? 'Lançamento registrado' : 'Lançamento atualizado'); H.render();
    };
    const del = m.querySelector('#edel');
    if (del) del.onclick = () => {
      if (del.dataset.ok !== '1') { del.dataset.ok = '1'; del.textContent = 'Clique de novo para excluir'; return; }
      H.db.fin = H.db.fin.filter(x => !(x && x._id === l._id));
      H.salvar(); H.fecharModal(); H.toast('Lançamento excluído (dá para recuperar pelo histórico do banco)'); H.render();
    };
  }
  H.editarLanc = editarLanc;
  H.darBaixa = l => darBaixa(l);

  /* ---------- Dados fiscais do lançamento (fechamento trimestral) ----------
     Contraparte, notas vinculadas (uma nota pode cobrir várias parcelas) ou o
     motivo de não ter nota, natureza e conta bancária. Tudo em campos novos. */
  function blocoFiscal(d) {
    const cp = d.contraparte || {}, cli = (() => { const o = (H.db.ops || []).find(x => x && x.id === d.op); return o ? (H.db.crm || []).find(c => c && (c.empresa === o.cliente || c.nome === o.cliente)) : null; })();
    const nome = cp.nome || (cli && W.ehReceita(d) ? cli.empresa || cli.nome : ''), doc = cp.documento || (cli && W.ehReceita(d) ? String(cli.cnpj || '').replace(/\D/g, '') : '');
    const sel = (a, b) => String(a || '') === String(b) ? 'selected' : '';
    const contas = W.contasAtivas(H.db).filter(c => (c.empresa || 'WindGate') === (d.empresa || 'WindGate'));
    return `<div class="f w4" data-fiscal><h3 class="h3" style="margin-top:6px">Dados fiscais <small class="note">(para o fechamento do trimestre)</small></h3></div>
      <div class="f w2" data-fiscal><label class="lbl" for="fcn">Cliente/fornecedor</label><input id="fcn" value="${esc(nome)}"></div>
      <div class="f" data-fiscal><label class="lbl" for="fcd">CNPJ/CPF</label><input id="fcd" value="${esc(doc)}"></div>
      <div class="f" data-fiscal><label class="lbl" for="fct">Tipo</label><select id="fct">${W.TIPOS_CONTRAPARTE.map(([k, l]) => `<option value="${k}" ${sel(cp.tipo || (W.ehReceita(d) ? 'cliente' : 'fornecedor'), k)}>${esc(l)}</option>`).join('')}</select></div>
      <div class="f w2" data-fiscal><label class="lbl" for="fnz">Natureza (despesa da empresa)</label><select id="fnz"><option value="">—</option>${W.naturezas(H.db).map(n => `<option ${sel(d.naturezaContabil, n)}>${esc(n)}</option>`).join('')}</select></div>
      ${contas.length > 1 ? `<div class="f w2" data-fiscal><label class="lbl" for="fcc">Conta bancária</label><select id="fcc"><option value="">—</option>${contas.map(c => `<option value="${esc(c.id)}" ${sel(d.contaId, c.id)}>${esc(c.banco + ' ' + (c.nome || ''))}</option>`).join('')}</select></div>` : ''}
      <div class="f w4" data-fiscal><label class="lbl">Notas fiscais vinculadas</label><div id="fnl" class="list"></div>
        <div style="display:flex;gap:6px;margin-top:6px"><select id="fna" class="inp" style="flex:1"></select><input id="fnv" type="number" step="0.01" placeholder="valor" style="width:120px"><button class="btn sm" id="fnb" type="button">Vincular</button></div>
        ${d.nf && !(d.notas || []).length ? `<p class="note" style="margin-top:4px">Nota anexada (link): <a href="${esc(d.nf)}" target="_blank" rel="noopener">abrir</a> — vincule ao registro da nota acima.</p>` : ''}</div>
      <div class="f w2" data-fiscal><label class="lbl" for="fsm">Sem nota? (motivo)</label><select id="fsm"><option value="">—</option>${W.motivosSemNota(H.db).map(([k, l]) => `<option value="${esc(k)}" ${sel((d.semNota || {}).motivo, k)}>${esc(l)}</option>`).join('')}</select></div>
      <div class="f w2" data-fiscal><label class="lbl" for="fso">Complemento do motivo</label><input id="fso" value="${esc((d.semNota || {}).obs || '')}" placeholder="obrigatório em câmbio e outro"></div>`;
  }
  function ligarFiscal(m, d) {
    const notas = (d.notas || []).map(n => Object.assign({}, n)), g = id => m.querySelector(id);
    const todas = () => (H.db.hubNotas || []).filter(n => n && (n.empresa || 'WindGate') === (g('#ee') ? g('#ee').value : d.empresa || 'WindGate') && !notas.some(x => x.notaId === n._id));
    const desenhar = () => {
      g('#fnl').innerHTML = notas.map((n, i) => `<div class="row"><span>NF ${esc(n.numero || '')} ${n.chave ? '<small class="note mono">' + esc(n.chave.slice(0, 10)) + '…</small>' : ''}</span><span>${W.fmtBRL(n.valorVinculado)} <button class="btn ghost sm" data-rmn="${i}" type="button">Tirar</button></span></div>`).join('') || '<p class="note">Nenhuma nota vinculada.</p>';
      g('#fnl').querySelectorAll('[data-rmn]').forEach(b => b.onclick = () => { notas.splice(+b.dataset.rmn, 1); desenhar(); });
      const base = Object.assign({}, d, { notas, contraparte: { documento: g('#fcd').value.replace(/\D/g, '') }, op: g('#eo') ? g('#eo').value : d.op, valor: +(g('#ev') ? g('#ev').value : d.valor) || d.valor });
      const sug = W.sugerirNotas(H.db, base).map(x => x.nota), ids = new Set(sug.map(n => n._id));
      g('#fna').innerHTML = '<option value="">Escolha a nota…</option>' + sug.map(n => `<option value="${esc(n._id)}">★ sugerida · NF ${esc(n.numero || '')} · ${esc(n.emitente || n.destinatario || '')} · ${W.fmtBRL(n.valor)} · ${W.dataBR(n.data)}</option>`).join('')
        + todas().filter(n => !ids.has(n._id)).slice(0, 200).map(n => `<option value="${esc(n._id)}">NF ${esc(n.numero || n.arquivo || '')} · ${esc(n.emitente || '')} → ${esc(n.destinatario || '')} · ${W.fmtBRL(n.valor)} · ${W.dataBR(n.data)}</option>`).join('');
    };
    desenhar();
    g('#fnb').onclick = () => {
      const n = (H.db.hubNotas || []).find(x => x && x._id === g('#fna').value); if (!n) { H.toast('Escolha a nota'); return; }
      const v = +g('#fnv').value || Math.min(+n.valor || 0, +(g('#ev') ? g('#ev').value : d.valor) || 0);
      notas.push({ notaId: n._id, chave: n.chave || '', numero: n.numero || '', valorVinculado: Math.round(v * 100) / 100 }); g('#fnv').value = ''; desenhar();
    };
    return { gravar(l) {
      const antes = JSON.stringify([l.contraparte, l.notas, l.semNota, l.naturezaContabil, l.contaId]);
      const cn = g('#fcn').value.trim(), cd = g('#fcd').value.replace(/\D/g, '');
      if (cn || cd) l.contraparte = { nome: cn, documento: cd, tipo: g('#fct').value };
      if (notas.length || (l.notas || []).length) l.notas = notas;
      if (g('#fsm').value) l.semNota = { motivo: g('#fsm').value, obs: g('#fso').value.trim() }; else delete l.semNota;
      if (g('#fnz').value) l.naturezaContabil = g('#fnz').value; else delete l.naturezaContabil;
      if (g('#fcc')) { if (g('#fcc').value) l.contaId = g('#fcc').value; else delete l.contaId; }
      if (JSON.stringify([l.contraparte, l.notas, l.semNota, l.naturezaContabil, l.contaId]) !== antes) l.alteracoes = (l.alteracoes || []).concat([{ em: new Date().toISOString(), por: H.nomeUsuario(H.userKey), acao: 'dados fiscais' }]);
    } };
  }
})();
