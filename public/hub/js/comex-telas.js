/* Hub 2.0 — telas de comércio exterior: custeio & margem, câmbio & dólar,
   contêineres (free time), conta-corrente do cliente, motor tributário e
   transição 2027–2033, contratos, compliance, catálogo NCM, crédito,
   portais externos e a fila de exceções da Torre. */
(function () {
  const H = window.HUB, W = H.W, esc = H.esc;
  const hoje = () => W.hojeISO();
  const n2 = v => (+v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const n4 = v => v ? (+v).toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 }) : '—';
  const usd = v => 'US$ ' + Math.round(+v || 0).toLocaleString('pt-BR');
  /* 06/12 · 4.4: efeito do dólar por componente, contra a taxa da cotação. Os lançamentos não mudam; só o Projetado. */
  const efeitoDolarHtml = c => {
    const e = c.efeitoDolar; if (!e) return '';
    if (!e.componentes.length) return `<p class="note">Efeito do dólar: ${esc(e.motivo || '—')}.</p>`;
    const sinal = v => (v > 0 ? '+' : '') + W.fmtBRL(v);
    return `<h3 class="h3" style="margin-top:10px">Efeito do dólar no Projetado <small class="note">PTAX ${n4(e.ptax)} × taxa da cotação</small></h3><div class="tw"><table class="mini"><thead><tr><th>Componente</th><th class="num">US$</th><th class="num">Taxa da cotação</th><th class="num">Taxa de hoje</th><th class="num">Efeito</th><th>Situação</th></tr></thead><tbody>
      ${e.componentes.map(x => `<tr><td>${esc(x.rot)}</td><td class="num">${x.usd ? usd(x.usd) : '—'}</td><td class="num">${n4(x.taxaCotacao)}</td><td class="num">${x.fixo || !x.taxa ? '—' : n4(x.taxa)}</td><td class="num" style="color:${x.efeito > 0 ? COR.vencido : x.efeito < 0 ? COR.ok : 'inherit'}">${x.fixo ? 'fixado' : sinal(x.efeito)}</td><td class="note">${esc(x.motivo)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="4"><b>Total</b></td><td class="num"><b>${sinal(e.total)}</b></td><td class="note">já somado na coluna Projetado</td></tr></tfoot></table></div>`;
  };
  const pct = v => v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1).replace('.', ',') + '%';
  const eu = () => H.nomeUsuario(H.userKey);
  const garantir = k => { if (!Array.isArray(H.db[k])) H.db[k] = []; return H.db[k]; };
  const painel = k => { H.db.hubPainel = H.db.hubPainel || {}; H.db.hubPainel[k] = H.db.hubPainel[k] || {}; return H.db.hubPainel[k]; };
  const opsAtivas = () => (H.db.ops || []).filter(o => o && o.id && W.ativa(o));
  const opById = id => (H.db.ops || []).find(o => o && o.id === id);
  const optOps = (sel, todas) => (todas ? (H.db.ops || []).filter(o => o && o.id) : opsAtivas()).map(o => `<option value="${esc(o.id)}" ${o.id === sel ? 'selected' : ''}>${esc(o.id)} · ${esc(o.cliente || '')}</option>`).join('');
  const val = (m, s) => { const x = m.querySelector(s); return x ? x.value.trim() : ''; };
  const numIn = (m, s) => { const t = val(m, s).replace(/\s/g, ''); if (!t) return 0; return /,/.test(t) ? +t.replace(/\./g, '').replace(',', '.') || 0 : +t || 0; };
  const cab = (titulo, sub, btns, lbl) => `<div class="head"><div>${lbl ? `<span class="lbl">${lbl}</span>` : ''}<h1>${titulo}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>${btns ? `<div class="btns">${btns}</div>` : ''}</div>`;
  const kpi = (l, v, d, cls) => `<div class="kpi"><span class="lbl">${l}</span><span class="v ${cls || ''}">${v}</span>${d ? `<span class="d">${d}</span>` : ''}</div>`;
  const pill = (t, cor) => `<span class="pill" style="background:${cor}1A;color:${cor}">${esc(t)}</span>`;
  const COR = { ok: '#0E8A5F', atencao: '#B7791F', vencido: '#C53030', info: '#1F4FB4', cinza: '#6B7280' };

  /* ---------- Dólar do dia (PTAX) ---------- */
  H.ptax = null; let ptaxCarregando = false;
  H.carregarPtax = function () {
    if (H.ptax || ptaxCarregando) return Promise.resolve(H.ptax);
    ptaxCarregando = true;
    return H.api('/api/cambio/ptax').then(r => r.json()).then(j => { if (j.success) { H.ptax = j; if (['cambio', 'custeio', 'torre', 'ficha'].includes(H.estado.tela)) H.render(); } return H.ptax; }).catch(() => null).finally(() => { ptaxCarregando = false; });
  };
  const ptaxV = () => H.ptax && H.ptax.venda ? +H.ptax.venda : null;

  /* ---------- Torre: fila de exceções ---------- */
  H.torreExtra = H.torreExtra || {};
  H.torreExtra.excecoes = function (c) {
    if (!H.ptax) H.carregarPtax();
    const xs = W.excecoes(c.db, c.k || H.userKey, c.hoje, { ptax: ptaxV() });
    const cor = n => n >= 3 ? COR.vencido : n === 2 ? COR.atencao : COR.info;
    const linhas = xs.slice(0, 14).map(x => `<div class="row"><div><span class="dot-n" style="background:${cor(x.nivel)}"></span><b>${esc(x.titulo)}</b><br><small class="note">${esc(x.detalhe || '')}</small></div><button class="btn sm" data-irp="${esc(x.ir[0])}|${esc(x.ir[1] || '')}">Resolver</button></div>`);
    return { acoes: `<span class="note">${xs.length ? xs.length + ' item(ns) · só o que pede ação' : 'tudo em ordem'}</span>`, corpo: `<div class="box-b list">${linhas.length ? linhas.join('') + (xs.length > 14 ? `<p class="note" style="padding:6px 14px">+ ${xs.length - 14} item(ns)</p>` : '') : '<p class="empty">Nada fora do previsto agora.</p>'}</div>` };
  };

  /* ---------- Custeio & margem ---------- */
  H.telas.custeio = function (el, opId) {
    if (!H.pode('fin.resultado')) { el.innerHTML = '<div class="banner">Custeio e margem são da diretoria e do financeiro.</div>'; return; }
    if (!H.ptax) H.carregarPtax();
    const p = ptaxV();
    if (!opId) {
      const linhas = opsAtivas().map(o => ({ o, c: W.custeioOp(H.db, o.id, { ptax: p }) }));
      const conts = (H.db.ops || []).filter(o => W.ehMae(o) && W.emAndamento(o)).map(m => W.custeioConsolidado(H.db, m.id, { ptax: p }));
      el.innerHTML = cab('Custeio & margem', 'Custo de cada operação em três momentos: simulado na cotação, previsto aprovado e realizado no Financeiro. O dólar ainda sem câmbio fechado é recalculado pela PTAX do dia.', p ? `<span class="pill">PTAX ${n4(p)}</span>` : '') +
        `<div class="box"><div class="tw"><table><thead><tr><th>Operação</th><th>Modalidade</th><th class="num">Receita</th><th class="num">Previsto</th><th class="num">Projetado</th><th class="num">Desvio</th><th class="num">Margem prevista</th><th class="num">Margem projetada</th><th class="num">US$ sem câmbio</th><th class="num">Efeito do dólar hoje</th></tr></thead><tbody>
        ${linhas.map(({ o, c }) => `<tr data-op="${esc(o.id)}" class="clic"><td><b class="mono">${esc(o.id)}</b> <span class="note">${esc(o.cliente || '')}</span>${c.previstoAprovado ? '' : c.temCotacao ? ' ' + pill('previsto da cotação', COR.info) : ' ' + pill('sem previsto', COR.cinza)}</td><td>${esc(o.modalidade || '—')}</td>
          <td class="num">${W.fmtBRL(c.receita)}</td><td class="num">${W.fmtBRL(c.previsto)}</td><td class="num">${W.fmtBRL(c.projetado)}</td>
          <td class="num" style="color:${c.desvio > 0.05 ? COR.vencido : c.desvio < -0.02 ? COR.ok : 'inherit'}">${pct(c.desvio)}</td><td class="num">${pct(c.margemPrevista)}</td>
          <td class="num" style="color:${c.margemProjetada != null && c.margemProjetada < 0.10 ? COR.vencido : 'inherit'}"><b>${pct(c.margemProjetada)}</b></td><td class="num">${c.usdAberto ? usd(c.usdAberto) : '—'}</td>
          <td class="num" style="color:${c.impactoAberto > 0 ? COR.vencido : c.impactoAberto < 0 ? COR.ok : 'inherit'}">${c.impactoAberto ? (c.impactoAberto > 0 ? '+' : '') + W.fmtBRL(c.impactoAberto) : '—'}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">Nenhuma operação ativa.</td></tr>'}</tbody></table></div></div>
        <p class="note">Projetado = já pago + a pagar lançado + efeito do dólar sem contrato. Desvio acima de 5% e margem abaixo de 10% aparecem na Torre.</p>${conts.length ? `
        <div class="box"><div class="box-h"><h2>Contêineres compartilhados</h2><span class="note">margem do contêiner: a soma das filhas</span></div><div class="tw"><table><thead><tr><th>Contêiner</th><th>Clientes</th><th class="num">Receita</th><th class="num">Projetado</th><th class="num">Margem</th></tr></thead><tbody>
        ${conts.map(x => `<tr data-op="${esc(x.mae.id)}" class="clic"><td><b class="mono">${esc(x.mae.id)}</b></td><td>${x.filhas.map(f => esc(f.op.cliente || f.op.id)).join(' + ')}</td><td class="num">${W.fmtBRL(x.receita)}</td><td class="num">${W.fmtBRL(x.projetado)}</td><td class="num"><b>${pct(x.margem)}</b></td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
      el.querySelectorAll('[data-op]').forEach(t => t.onclick = () => H.ir('custeio', t.dataset.op));
      return;
    }
    const o = opById(opId); if (!o) { el.innerHTML = '<div class="banner">Operação não encontrada.</div>'; return; }
    if (W.ehMae(o)) return custeioDaMae(el, o, p);
    const c = W.custeioOp(H.db, o.id, { ptax: p }), av = W.avisosTributarios(H.db, o.eta || hoje());
    el.innerHTML = cab(`Custeio · ${esc(o.id)} · ${esc(o.cliente || '')}`, `${esc(o.nome || '')}${c.cotacao ? ' · cotação vinculada' : ' · sem cotação vinculada (o simulado fica zerado)'}${c.previstoAprovado ? ` · previsto aprovado por ${esc(c.aprovadoPor)} em ${W.dataBR(c.aprovadoEm)}` : ''}`,
      `<button class="btn" data-irp="ficha|${esc(o.id)}">Abrir operação</button>${H.aprova() ? '<button class="btn blue" id="aprov">Aprovar previsto</button>' : ''}`, '<a href="#custeio" data-volta>Custeio</a>') +
      `<div class="kpis">${kpi('Receita da operação', W.fmtBRL(c.receita), W.fmtBRL(c.receitaRecebida) + ' recebido')}${kpi('Custo previsto', W.fmtBRL(c.previsto), 'simulado ' + W.fmtBRL(c.simulado))}
        ${kpi('Custo projetado', W.fmtBRL(c.projetado), 'desvio ' + pct(c.desvio), c.desvio > 0.05 ? 'neg' : '')}${kpi('Margem', pct(c.margemProjetada), 'prevista ' + pct(c.margemPrevista) + (c.margemSimulada != null ? ' · cotada ' + pct(c.margemSimulada) : ''), c.margemProjetada != null && c.margemProjetada < 0.10 ? 'neg' : '')}
        ${kpi('Lucro antes do IR projetado', c.lucroLiquido == null ? '—' : W.fmtBRL(c.lucroLiquido), 'sem IRPJ/CSLL · ' + (c.lucroLiquido ? W.fmtBRL(c.lucroLiquido / 2) + ' por sócio' : ''))}</div>
      ${av.length ? `<div class="banner">${av.map(esc).join(' ')}</div>` : ''}
      ${o.maeId ? `<div class="banner">Esta é a margem do cliente. Inclui a parte dele no contêiner <b>${esc(o.maeId)}</b>: ${Object.keys(c.rateioDaMae).filter(k => c.rateioDaMae[k]).map(k => esc(W.CLASSE_ROTULO[k]) + ' ' + W.fmtBRL(c.rateioDaMae[k])).join(' · ') || 'nada lançado ainda'}. <a href="#" data-irp="custeio|${esc(o.maeId)}">Ver o contêiner</a></div>` : ''}
      ${c.duimp && W.conferirDuimpCotacao ? (dc => dc.length ? `<div class="banner"><b>DUIMP ${esc(c.duimp.numero)} × cotação:</b> ${dc.map(esc).join(' ')}</div>` : '')(W.conferirDuimpCotacao(H.db, c.op.id)) : ''}
      <div class="g2"><div class="box"><div class="box-h"><h2>Custo por classe</h2><span class="note">R$</span></div><div class="tw"><table><thead><tr><th>Classe</th><th class="num">Simulado</th><th class="num">Previsto</th><th class="num">Pago</th><th class="num">A pagar</th><th class="num">Projetado</th><th class="num">Desvio</th></tr></thead><tbody>
        ${c.linhas.filter(l => l.simulado || l.previsto || l.realizado || l.aPagar).map(l => `<tr><td>${esc(l.l)}</td><td class="num">${n2(l.simulado)}</td><td class="num">${n2(l.previsto)}</td><td class="num">${n2(l.realizado)}${l.origem === 'duimp' ? '<br><small class="note">federais da DUIMP</small>' : ''}</td><td class="num">${n2(l.aPagar)}</td><td class="num"><b>${n2(l.projetado)}</b>${l.semLancamento ? '<br><small class="note">ainda pelo previsto</small>' : ''}</td><td class="num" style="color:${l.desvio > 0.05 ? COR.vencido : 'inherit'}">${pct(l.desvio)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Sem custos lançados nem cotação vinculada.</td></tr>'}
        <tr><td><b>Total</b></td><td class="num"><b>${n2(c.simulado)}</b></td><td class="num"><b>${n2(c.previsto)}</b></td><td class="num"><b>${n2(c.realizado)}</b></td><td class="num"><b>${n2(c.aPagar)}</b></td><td class="num"><b>${n2(c.projetado - c.impactoAberto)}</b></td><td></td></tr></tbody></table></div></div>
      <div class="box"><div class="box-h"><h2>Câmbio da operação</h2><span class="btns"><select class="inp" id="agcarga" title="Agente de carga: o frete em dólar leva o spread dele (NSL e Suntrans +2,5%; Fontime e Next +2%)"><option value="">Agente de carga: ${esc(c.efeitoDolar && c.efeitoDolar.agente ? c.efeitoDolar.agente + ' (identificado)' : 'não definido')}</option>${Object.entries(H.db.agentes || {}).filter(([, a]) => !a || !a.tipo || /agente/i.test(a.tipo)).map(([n]) => `<option value="${esc(n)}" ${o.agente === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select><button class="btn sm" id="defusd">Dólar previsto</button></span></div><div class="box-b">
        <div class="kpis" style="grid-template-columns:repeat(2,minmax(0,1fr))">${kpi('Dólar da operação', usd(c.usdTotal), 'FOB ' + usd(c.fobUSD) + ' + frete ' + usd(c.freteUSD))}${kpi('Taxa prevista', n4(c.taxaPrevista), 'usada no previsto')}
        ${kpi('Câmbio fechado', usd(c.usdFechado), c.taxaMedia ? 'taxa média ' + n4(c.taxaMedia) + ' · variação ' + W.fmtBRL(c.variacaoCambial) : 'nenhum contrato', c.variacaoCambial > 0 ? 'neg' : '')}${kpi('Sem câmbio', usd(c.usdAberto), p ? 'pela PTAX ' + n4(p) + ': ' + (c.impactoAberto >= 0 ? '+' : '') + W.fmtBRL(c.impactoAberto) : 'PTAX indisponível', c.impactoAberto > 0 ? 'neg' : '')}</div>
        <p class="note">Cada R$ 0,10 no dólar muda o custo desta operação em ${W.fmtBRL(c.usdAberto * 0.1)} enquanto o câmbio não for fechado.</p>
        ${efeitoDolarHtml(c)}
        <div class="btns"><button class="btn sm" data-irp="cambio|">Contratos de câmbio</button><button class="btn sm" data-irp="contacorrente|${esc(o.id)}">Conta-corrente do cliente</button></div></div></div></div>
      ${(sc => sc.length ? `<div class="banner"><b>${sc.length} lançamento(s) sem classe de custo.</b> Até alguém escolher, cada um conta pela sugestão da descrição (marcada abaixo como "sugestão"). Escolha a classe na tabela.</div>` : '')(W.semClasseNaOp(H.db, o.id))}
      ${(ambs => ambs.length ? `<div class="banner"><b>${ambs.length} lançamento(s) com mais de uma classe na descrição.</b> Escolha a classe ou divida o lançamento abaixo: enquanto isso, o valor inteiro conta numa classe só e a margem por classe pode estar errada.</div>` : '')((H.db.fin || []).filter(l => l && l.op === o.id && l.tipo !== 'Receita' && !W.transferencia(l) && W.classesAmbiguas(l).length))}
      <div class="box"><div class="box-h"><h2>Lançamentos da operação por classe de custo</h2><span class="note">corrija a classe quando o sistema errar: o realizado se ajusta</span></div><div class="tw"><table><thead><tr><th>Vencimento</th><th>Descrição</th><th>Situação</th><th class="num">Valor</th><th>Classe</th></tr></thead><tbody>
        ${(H.db.fin || []).filter(l => l && l.op === o.id && l.tipo !== 'Receita' && !W.transferencia(l)).sort((a, b) => W.vencDe(a).localeCompare(W.vencDe(b))).map(l => `<tr><td class="mono">${W.dataBR(W.vencDe(l))}</td><td>${esc(l.desc || l.descricao || '—')}${W.classesAmbiguas(l).length ? `<br>${pill('mais de uma classe', COR.atencao)}${W.realizado(l) ? '' : ` <button class="btn sm" data-div="${esc(l._id)}">Dividir</button>`}` : ''}</td><td>${W.realizado(l) ? pill('pago', COR.ok) : pill('a pagar', COR.cinza)}</td><td class="num">${n2(l.valor)}</td>
          <td><select class="inp" data-cl="${esc(l._id)}">${W.temClasse(l) ? '' : '<option value="" selected>— sem classe —</option>'}${W.CLASSES.map(([k, t]) => `<option value="${k}" ${W.temClasse(l) && l.custo === k ? 'selected' : ''}>${esc(t)}${!W.temClasse(l) && W.classeDe(l) === k ? ' (sugestão)' : ''}</option>`).join('')}</select></td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nenhum custo lançado.</td></tr>'}</tbody></table></div></div>`;
    el.querySelector('[data-volta]').onclick = e => { e.preventDefault(); H.ir('custeio'); };
    el.querySelectorAll('[data-irp]').forEach(b => b.onclick = () => { const [t, x] = b.dataset.irp.split('|'); H.ir(t, x || null); });
    const agc = el.querySelector('#agcarga'); if (agc) agc.onchange = () => { const op = (H.db.ops || []).find(x => x && x.id === o.id); if (!op) return; if (agc.value) op.agente = agc.value; else delete op.agente; H.salvar(); H.render(); };
    el.querySelectorAll('[data-cl]').forEach(s => s.onchange = () => { const l = (H.db.fin || []).find(x => x && x._id === s.dataset.cl); if (!l || !s.value) return; l.custo = s.value; H.salvar(); H.render(); });
    el.querySelectorAll('[data-div]').forEach(b => b.onclick = () => {
      const l = (H.db.fin || []).find(x => x && x._id === b.dataset.div); if (!l) return;
      const cs = W.classesAmbiguas(l);
      const m = H.modal('Dividir lançamento', `<p>${esc(l.desc || '')}: <b>${W.fmtBRL(+l.valor || 0)}</b>. Informe quanto é de cada classe. A soma precisa dar o total.</p><div class="fields">${W.CLASSES.filter(([k]) => cs.includes(k) || ['frete', 'seguro', 'impostos', 'porto'].includes(k)).map(([k, t]) => `<div class="f"><label class="lbl" for="dv_${k}">${esc(t)}</label><input id="dv_${k}" data-dv="${k}" inputmode="decimal"></div>`).join('')}</div>`,
        '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="dvok">Dividir</button>');
      m.querySelector('#dvok').onclick = () => {
        const partes = [...m.querySelectorAll('[data-dv]')].map(i => ({ custo: i.dataset.dv, valor: +String(i.value).replace(/\./g, '').replace(',', '.') || 0 }));
        const r = W.dividirLancamento(H.db, l._id, partes); if (!r.ok) return H.toast(esc(r.msg));
        H.salvar(); H.fecharModal(); H.toast('Lançamento dividido.'); H.render();
      };
    });
    el.querySelector('#defusd').onclick = () => {
      const m = H.modal('Dólar previsto da operação', `<div class="fields"><div class="f"><label class="lbl" for="fu">FOB (US$)</label><input id="fu" inputmode="decimal" value="${c.fobUSD || ''}"></div><div class="f"><label class="lbl" for="fr">Frete (US$)</label><input id="fr" inputmode="decimal" value="${c.freteUSD || ''}"></div><div class="f"><label class="lbl" for="tx">Taxa prevista (R$/US$)</label><input id="tx" inputmode="decimal" value="${c.taxaPrevista || (p || '')}"></div></div><p class="note">Sem cotação vinculada, informe aqui. Com cotação, estes campos substituem os dela.</p>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Salvar</button>');
      m.querySelector('#ok').onclick = () => { const oa = opById(o.id); oa.custeio = Object.assign({}, oa.custeio || {}, { fobUSD: numIn(m, '#fu'), freteUSD: numIn(m, '#fr'), taxaPrevista: numIn(m, '#tx') }); H.salvar(); H.fecharModal(); H.render(); };
    };
    const ap = el.querySelector('#aprov'); if (ap) ap.onclick = () => {
      const base = c.previstoAprovado ? Object.fromEntries(c.linhas.map(l => [l.k, l.previsto])) : Object.fromEntries(c.linhas.map(l => [l.k, l.simulado]));
      const m = H.modal('Aprovar o custo previsto', `<p class="note">Vem preenchido com ${c.previstoAprovado ? 'o previsto atual' : 'o simulado da cotação'}. É a régua contra a qual o realizado é medido.</p><div class="fields">${W.CLASSES.filter(([k]) => k !== 'cambio').map(([k, l]) => `<div class="f"><label class="lbl" for="pv_${k}">${esc(l)}</label><input id="pv_${k}" inputmode="decimal" value="${base[k] ? (+base[k]).toFixed(2) : ''}"></div>`).join('')}<div class="f"><label class="lbl" for="pv_rec">Receita prevista (R$)</label><input id="pv_rec" inputmode="decimal" value="${c.receita ? c.receita.toFixed(2) : ''}"></div></div>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Aprovar</button>');
      m.querySelector('#ok').onclick = () => { const v = {}; W.CLASSES.forEach(([k]) => { if (k !== 'cambio') v[k] = numIn(m, '#pv_' + k); });
        W.aprovarPrevisto(H.db, o.id, v, { receitaPrevista: numIn(m, '#pv_rec'), taxaPrevista: c.taxaPrevista, fobUSD: c.fobUSD, freteUSD: c.freteUSD }, eu()); H.salvar(); H.fecharModal(); H.toast('Previsto aprovado'); H.render(); };
    };
  };

  /* Mãe: margem do contêiner, ocupação, rateio editável e alocação da fábrica. */
  function custeioDaMae(el, o, p) {
    const x = W.custeioConsolidado(H.db, o.id, { ptax: p }), oc = x.ocupacao, fs = x.filhas, edita = H.pode('fin.autorizar');
    el.innerHTML = cab(`Custeio · contêiner ${esc(o.id)}`, fs.map(f => esc(f.op.cliente || f.op.id)).join(' + ') || 'sem filhas', `<button class="btn" data-irp="ficha|${esc(o.id)}">Abrir operação</button>${H.pode('fin.lancar') ? '<button class="btn blue" id="pgct">Pagamento do contêiner</button>' : ''}`, '<a href="#custeio" data-volta>Custeio</a>') +
      `<div class="kpis">${kpi('Receita do contêiner', W.fmtBRL(x.receita), W.fmtBRL(x.recebido) + ' recebido')}${kpi('Custo projetado', W.fmtBRL(x.projetado), 'previsto ' + W.fmtBRL(x.previsto))}${kpi('Margem do contêiner', pct(x.margem), 'prevista ' + pct(x.margemPrevista), x.margem != null && x.margem < 0.10 ? 'neg' : '')}${kpi('Ocupação', oc.capM3 ? (oc.m3 / oc.capM3 * 100).toFixed(0).replace('.', ',') + '%' : '—', oc.capM3 ? `${oc.m3.toLocaleString('pt-BR')} de ${oc.capM3.toLocaleString('pt-BR')} m³` : 'capacidade não informada', oc.excedeu ? 'neg' : '')}</div>
      ${(dg => !dg.total ? '' : `<div class="banner crit"><b>Este contêiner tem ${dg.total} lançamento(s) na mãe${dg.duplicados.length ? ', e o custo está contado em dobro' : ''}.</b> A mãe não recebe lançamento. ${dg.duplicados.length ? `${dg.duplicados.length} previsto(s) da cotação (${W.fmtBRL(dg.valorDuplicado)}) saem. ` : ''}${dg.realizados.length ? `${dg.realizados.length} pagamento(s) (${W.fmtBRL(dg.valorRealizado)}) são divididos entre as filhas. ` : ''}${dg.manuais.length ? `${dg.manuais.length} lançado(s) à mão (${W.fmtBRL(dg.valorManual)}) ficam para você decidir. ` : ''}${H.pode('fin.excluir') && (dg.duplicados.length || dg.realizados.length) ? '<button class="btn pri sm" id="repmae">Corrigir</button>' : ''}</div>`)(W.diagnosticoMae(H.db, o.id))}
      ${(cc => `<div class="box"><div class="box-h"><h2>Custo do contêiner</h2>${edita ? '<button class="btn sm" id="ccmodo">Trocar</button>' : ''}</div><div class="box-b"><p>${cc.modo === 'absorve' ? `<b>Cliente principal absorve (espaço morto):</b> frete internacional, seguro, porto/agente/despachante e demurrage ficam 100% na <b>${esc(cc.filha)}</b>. As outras filhas ficam só com os custos próprios (FOB e câmbio, impostos, imposto de venda, taxas).` : '<b>Rateio por m³</b> (padrão): os custos do contêiner se dividem pelo espaço de cada filha.'}</p></div></div>`)(W.custoConteinerDe(H.db, o))}
      ${x.rateio.avisos.length ? `<div class="banner">${x.rateio.avisos.map(esc).join(' ')}</div>` : ''}
      ${x.rateio.receitaNaMae ? `<div class="banner">Há <b>${W.fmtBRL(x.rateio.receitaNaMae)}</b> de recebimento lançado no contêiner. Recebimento é do cliente: mova para a filha, senão a margem de cada um fica errada.</div>` : ''}
      <div class="box"><div class="box-h"><h2>Margem por cliente</h2></div><div class="tw"><table><thead><tr><th>Filha</th><th>Cliente</th><th class="num">Receita</th><th class="num">Recebido</th><th class="num">Projetado</th><th class="num">Margem</th></tr></thead><tbody>
      ${fs.map(f => `<tr data-fi="${esc(f.op.id)}" class="clic"><td><b class="mono">${esc(f.op.id)}</b></td><td>${esc(f.op.cliente || '')}</td><td class="num">${W.fmtBRL(f.receita)}</td><td class="num">${W.fmtBRL(f.receitaRecebida)}</td><td class="num">${W.fmtBRL(f.projetado)}</td><td class="num"><b>${pct(f.margemProjetada)}</b></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Sem filhas.</td></tr>'}</tbody></table></div></div>
      <div class="box"><div class="box-h"><h2>Custos comuns e a parte de cada filha</h2><span class="note">${x.rateio.confere ? 'a soma das filhas bate com o contêiner' : 'a soma das filhas NÃO bate com o contêiner'}</span></div><div class="tw"><table><thead><tr><th>Classe</th><th>Critério</th><th class="num">Total</th>${fs.map(f => `<th class="num">${esc(f.op.id)}</th>`).join('')}${edita ? '<th></th>' : ''}</tr></thead><tbody>
      ${x.rateio.classes.map(c => `<tr><td>${esc(c.rot)}</td><td>${esc({ m3: 'm³', fob: 'FOB', manual: 'manual', cotacao: 'da cotação', duimp: 'itens da DUIMP', igual: 'partes iguais' }[c.criterio] || c.criterio)}</td><td class="num">${n2(c.total)}</td>${fs.map(f => { const q = c.porFilha[f.op.id] || { realizado: 0, aPagar: 0 }; return `<td class="num">${n2(q.realizado + q.aPagar)}</td>`; }).join('')}${edita ? `<td><button class="btn sm" data-rt="${esc(c.k)}">Editar</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="${fs.length + 4}" class="empty">Nada lançado no contêiner ainda.</td></tr>`}</tbody></table></div></div>`;
    el.querySelector('[data-volta]').onclick = e => { e.preventDefault(); H.ir('custeio'); };
    el.querySelectorAll('[data-irp]').forEach(b => b.onclick = () => { const [t, y] = b.dataset.irp.split('|'); H.ir(t, y || null); });
    el.querySelectorAll('[data-fi]').forEach(r => r.onclick = () => H.ir('custeio', r.dataset.fi));
    /* 06/12 · 2.3: trocar o modo mostra antes/depois por filha e só grava com confirmação. Lançamentos não são recalculados. */
    const ccb = el.querySelector('#ccmodo'); if (ccb) ccb.onclick = () => {
      const atual = W.custoConteinerDe(H.db, o), filhas = W.filhasDe(H.db, o.id);
      const m = H.modal('Custo do contêiner', `<div class="fields"><div class="f w2"><label class="lbl" for="ccm">Modo</label><select id="ccm"><option value="m3" ${atual.modo === 'm3' ? 'selected' : ''}>Rateio por m³</option><option value="absorve" ${atual.modo === 'absorve' ? 'selected' : ''}>Cliente principal absorve (espaço morto)</option></select></div>
        <div class="f w2" id="ccfw"><label class="lbl" for="ccf">Filha que absorve</label><select id="ccf">${filhas.map(f => `<option value="${esc(f.id)}" ${atual.filha === f.id ? 'selected' : ''}>${esc(f.id + ' · ' + (f.cliente || ''))}</option>`).join('')}</select></div></div><div id="ccprev"></div>`,
        '<button class="btn" data-x>Cancelar</button><button class="btn pri" id="ccok">Confirmar e gravar</button>');
      const ler = () => ({ modo: m.querySelector('#ccm').value, filha: m.querySelector('#ccf').value });
      const prev = () => {
        const v = ler(); m.querySelector('#ccfw').style.display = v.modo === 'absorve' ? '' : 'none';
        const s = W.simularCustoConteiner(H.db, o.id, v.modo, v.filha, { ptax: p }); if (!s) return;
        m.querySelector('#ccprev').innerHTML = `<div class="tw" style="margin-top:8px"><table class="mini"><thead><tr><th>Filha</th><th class="num">Lucro hoje</th><th class="num">Lucro no modo escolhido</th><th class="num">Diferença</th></tr></thead><tbody>
          ${s.filhas.map(f => `<tr><td>${esc(f.op)} <small class="note">${esc(f.cliente)}</small></td><td class="num">${W.fmtBRL(f.antes.lucro)}</td><td class="num">${W.fmtBRL(f.depois.lucro)}</td><td class="num">${W.fmtBRL(f.depois.lucro - f.antes.lucro)}</td></tr>`).join('')}
          </tbody><tfoot><tr><td><b>Contêiner</b></td><td class="num"><b>${W.fmtBRL(s.total.antes)}</b></td><td class="num"><b>${W.fmtBRL(s.total.depois)}</b></td><td class="num">${W.fmtBRL(s.total.depois - s.total.antes)}</td></tr></tfoot></table></div>
          <p class="note">Lucro pelo Custeio (projetado). Pelos lançamentos do Financeiro o contêiner soma <b>${W.fmtBRL(s.total.lancadoAntes)}</b> nos dois modos: trocar o modo não recalcula nenhum lançamento.${Math.abs(s.total.depois - s.total.antes) > 0.01 ? ' A diferença no projetado vem de custo de contêiner já lançado numa filha e ainda previsto na outra (contado duas vezes num dos modos).' : ''}</p>`;
      };
      ['#ccm', '#ccf'].forEach(s => m.querySelector(s).addEventListener('change', prev)); prev();
      m.querySelector('#ccok').onclick = () => { const v = ler(); const r = W.definirCustoConteiner(H.db, o.id, v.modo, v.filha, eu()); if (!r.ok) return H.toast(esc(r.msg)); H.salvar(); H.fecharModal(); H.toast('Custo do contêiner gravado. Nenhum lançamento foi recalculado.'); H.render(); };
    };
    const rep = el.querySelector('#repmae'); if (rep) rep.onclick = () => {
      const dg = W.diagnosticoMae(H.db, o.id), lin = l => `<div class="row"><span>${esc(l.desc || '')}<br><small class="note">${esc(l.status || '')} · ${W.dataBR(W.vencDe(l))}</small></span><span class="num">${W.fmtBRL(+l.valor || 0)}</span></div>`;
      const m = H.modal('Corrigir custos duplicados', `<p>Confira antes de confirmar. Fica registrado no histórico da operação.</p>
        ${dg.duplicados.length ? `<h3 class="h3" style="margin-top:10px">Saem da mãe (previstos da cotação)</h3><div class="list">${dg.duplicados.map(lin).join('')}</div>` : ''}
        ${dg.realizados.length ? `<h3 class="h3" style="margin-top:10px">Divididos entre as filhas (já pagos)</h3><div class="list">${dg.realizados.map(lin).join('')}</div>` : ''}
        ${dg.manuais.length ? `<h3 class="h3" style="margin-top:10px">Ficam, para você decidir</h3><div class="list">${dg.manuais.map(lin).join('')}</div>` : ''}`, '<button class="btn" data-x>Cancelar</button><button class="btn pri" id="repok">Corrigir</button>');
      m.querySelector('#repok').onclick = () => { const r = W.repararMae(H.db, o.id, eu()); if (!r.ok) return H.toast(esc(r.msg)); H.salvar(); H.fecharModal(); H.toast(`${r.removidos} previsto(s) removido(s) e ${r.divididos} pagamento(s) dividido(s).`); H.render(); };
    };
    /* Pagamento real de uma vez: vira um lançamento por filha, e o previsto daquela classe é baixado. */
    const pg = el.querySelector('#pgct'); if (pg) pg.onclick = () => {
      const m = H.modal('Pagamento do contêiner', `<div class="fields"><div class="f"><label class="lbl" for="pgc">Classe</label><select id="pgc">${W.CLASSES.filter(([k]) => !['cambio', 'outros'].includes(k)).map(([k, t]) => `<option value="${k}" ${k === 'frete' ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="f"><label class="lbl" for="pgv">Valor (R$)</label><input id="pgv" inputmode="decimal"></div><div class="f"><label class="lbl" for="pgd">Data do pagamento</label><input id="pgd" type="date" value="${hoje()}"></div>
        <div class="f w4"><label class="lbl" for="pgt">Descrição</label><input id="pgt" placeholder="Ex.: frete real, DI, despachante"></div>
        <div class="f w2"><label class="lbl" for="pga">Comprovante (obrigatório)</label><input id="pga" type="file" accept=".pdf,image/*"></div><div class="f w2"><label class="lbl" for="pgl">ou link</label><input id="pgl" type="url"></div></div><p class="note">Divide entre as filhas pela regra do rateio. Nada fica lançado na mãe.</p>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="pgok">Lançar</button>');
      m.querySelector('#pgok').onclick = async () => {
        let comp = val(m, '#pgl').trim(); const arq = m.querySelector('#pga').files[0];
        if (arq) { try { const fd = new FormData(); fd.append('arquivo', arq); const j = await (await H.api('/api/upload', { method: 'POST', body: fd })).json(); comp = H.linkDoUpload(j); } catch (x) { return H.toast('Não consegui enviar o comprovante: ' + esc(x.message)); } }
        const r = W.lancarPagamentoConteiner(H.db, o.id, { classe: val(m, '#pgc'), valor: numIn(m, '#pgv'), data: val(m, '#pgd'), desc: val(m, '#pgt'), comp, exigeComprovante: true }, eu());
        if (!r.ok) return H.toast(esc(r.msg));
        H.salvar(); H.fecharModal(); H.toast(`Lançado em ${r.lancamentos.length} filha(s).`); H.render();
      };
    };
    el.querySelectorAll('[data-rt]').forEach(b => b.onclick = () => {
      const k = b.dataset.rt, fabrica = k === 'fob', atual = fabrica ? (o.alocacaoFabrica || {}) : ((o.rateio || {})[k] || {});
      const m = H.modal(fabrica ? 'Alocação do pagamento à fábrica' : 'Rateio: ' + esc(W.CLASSE_ROTULO[k]), `<div class="f"><label class="lbl" for="rtc">Critério</label><select id="rtc">${fabrica ? '<option value="padrao">Pelo FOB de cada filha</option><option value="manual">Manual (%)</option>' : '<option value="padrao">Padrão</option>' + W.CRITERIOS_MAE.map(([v, t]) => `<option value="${v}" ${atual.criterio === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="fields" style="margin-top:8px">${fs.map(f => `<div class="f"><label class="lbl" for="rt_${esc(f.op.id)}">${esc(f.op.id)} (%)</label><input id="rt_${esc(f.op.id)}" data-rtp="${esc(f.op.id)}" inputmode="decimal" value="${(atual.pct || {})[f.op.id] != null ? (+atual.pct[f.op.id]).toFixed(2) : ''}"></div>`).join('')}</div><p class="note">Os percentuais só valem no critério manual, e precisam somar 100%.</p>`,
        '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="rtok">Salvar</button>');
      if (fabrica && atual.pct) m.querySelector('#rtc').value = 'manual';
      m.querySelector('#rtok').onclick = () => {
        const cr = m.querySelector('#rtc').value, pc = {}; m.querySelectorAll('[data-rtp]').forEach(i => { pc[i.dataset.rtp] = +String(i.value).replace(',', '.') || 0; });
        const r = fabrica ? W.definirAlocacaoFabrica(H.db, o.id, cr === 'manual' ? pc : null) : W.definirRateioMae(H.db, o.id, k, cr, pc);
        if (!r.ok) return H.toast(esc(r.msg));
        H.salvar(); H.fecharModal(); H.toast('Rateio atualizado.'); H.render();
      };
    });
  }

  /* ---------- Câmbio & dólar ---------- */
  H.telas.cambio = function (el) {
    if (!H.pode('fin.ver')) { el.innerHTML = '<div class="banner">Câmbio é da diretoria e do financeiro.</div>'; return; }
    if (!H.ptax) H.carregarPtax();
    const p = ptaxV(), ex = W.exposicaoCambio(H.db, p, hoje()), banda = +((painel('_comex').bandaCambio) || 3);
    const cs = (H.db.hubCambio || []).filter(Boolean).sort((a, b) => String(b.liquidacao || b.dataFechamento || '').localeCompare(String(a.liquidacao || a.dataFechamento || '')));
    const alerta = p && ex.taxaMediaPrevista && (p - ex.taxaMediaPrevista) / ex.taxaMediaPrevista > banda / 100;
    el.innerHTML = cab('Câmbio & dólar', 'Contratos de câmbio de cada operação, dólar a pagar ainda sem câmbio e o efeito da PTAX do dia no custo. A taxa que vale é a do contrato fechado; a PTAX é a referência.', '<button class="btn blue" id="novo">+ Contrato de câmbio</button>') +
      `<div class="kpis">${kpi('PTAX venda (Banco Central)', p ? n4(p) : '…', H.ptax ? `${H.ptax.variacao != null ? (H.ptax.variacao >= 0 ? '+' : '') + (H.ptax.variacao * 100).toFixed(2).replace('.', ',') + '% no dia · ' : ''}${W.dataBR(H.ptax.em)}` : 'carregando', H.ptax && H.ptax.variacao > 0 ? 'neg' : '')}
        ${kpi('A pagar com câmbio previsto', usd(ex.usd), ex.taxaMediaPrevista ? 'taxa média prevista ' + n4(ex.taxaMediaPrevista) : '')}${kpi('Efeito da PTAX de hoje', ex.impacto == null ? '—' : (ex.impacto >= 0 ? '+' : '') + W.fmtBRL(ex.impacto), 'sobre o previsto', ex.impacto > 0 ? 'neg' : '')}
        ${kpi('Dólar sem previsão de câmbio', usd(ex.usdSemContrato), ex.impactoSemContrato == null ? '' : 'efeito ' + (ex.impactoSemContrato >= 0 ? '+' : '') + W.fmtBRL(ex.impactoSemContrato), ex.usdSemContrato ? 'neg' : '')}</div>
      ${alerta ? `<div class="banner">A PTAX está ${(((p - ex.taxaMediaPrevista) / ex.taxaMediaPrevista) * 100).toFixed(1).replace('.', ',')}% acima da taxa média prevista (alerta a partir de ${banda}%). Avalie fechar o câmbio das próximas semanas.</div>` : ''}
      ${(rs => rs.length ? `<div class="box"><div class="box-h"><h2>Remessas à fábrica</h2><span class="note">aberta: US$ × PTAX de hoje × (1 + spread) · fechada: o valor real pago</span></div><div class="tw"><table><thead><tr><th>Operação</th><th>Remessa</th><th class="num">US$</th><th>Câmbio</th><th class="num">Custo</th></tr></thead><tbody>${rs.map(r => `<tr><td class="mono"><b>${esc(r.op)}</b></td><td>${esc(r.rotulo || r.id)}</td><td class="num">${usd(r.usd)}</td><td>${r.fechada ? pill('fechado' + (r.ptax ? ' · PTAX ' + n4(r.ptax) : ''), COR.ok) : pill('aberto', COR.atencao)}</td><td class="num">${r.custo == null ? '—' : W.fmtBRL(r.custo)}${r.fechada ? '' : `<br><small class="note">spread ${(r.spread * 100).toLocaleString('pt-BR')}%</small>`}</td></tr>`).join('')}</tbody></table></div></div>` : '')((H.db.ops || []).filter(o => o && o.clausulaCambial && W.emAndamento(o)).flatMap(o => W.remessasDaOp(H.db, o.id, p).map(r => Object.assign({ op: o.id }, r))))}
      <div class="g2"><div class="box"><div class="box-h"><h2>Dólar a pagar por semana</h2></div>${ex.semanas.length ? `<div class="box-b">${H.grafico ? H.grafico.barras(ex.semanas.map(s => W.dataBR(s.semana).slice(0, 5)), [{ nome: 'US$', valores: ex.semanas.map(s => s.usd), cor: 'var(--blue)' }], { h: 180, fmt: v => 'US$ ' + Math.round(v / 1000) + ' mil', dica: v => 'US$ ' + (+v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }) : ''}</div>` : '<p class="empty">Nenhum câmbio previsto.</p>'}</div>
        <div class="box"><div class="box-h"><h2>Operações com dólar sem previsão de câmbio</h2></div><div class="tw"><table><thead><tr><th>Operação</th><th class="num">US$</th><th class="num">Taxa prevista</th><th></th></tr></thead><tbody>${ex.semContrato.map(x => `<tr><td><b class="mono">${esc(x.op)}</b> <span class="note">${esc(x.cliente || '')}</span></td><td class="num">${usd(x.usd)}</td><td class="num">${n4(x.taxaPrevista)}</td><td class="num"><button class="btn sm" data-prever="${esc(x.op)}" data-usd="${x.usd}">Prever câmbio</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">Todo o dólar das operações ativas tem câmbio previsto ou fechado.</td></tr>'}</tbody></table></div></div></div>
      <div class="box"><div class="box-h"><h2>Contratos de câmbio</h2><label class="note">alerta da PTAX acima da prevista: <input id="banda" class="inp" style="width:60px" value="${banda}">%</label></div><div class="tw"><table><thead><tr><th>Operação</th><th>Empresa</th><th>Banco</th><th>Situação</th><th class="num">US$</th><th class="num">Taxa prevista</th><th class="num">Taxa fechada</th><th class="num">Variação</th><th>Pagamento</th><th></th></tr></thead><tbody>
        ${cs.map(x => { const v = x.taxa && x.taxaPrevista ? (+x.valorME) * (+x.taxa - +x.taxaPrevista) : null; return `<tr><td class="mono">${esc(x.op || '—')}</td><td>${esc(x.empresa || '')}</td><td>${esc(x.banco || '')}${x.contrato ? ` <span class="note mono">${esc(x.contrato)}</span>` : ''}</td><td>${pill(x.status || 'previsto', x.status === 'liquidado' ? COR.ok : x.status === 'fechado' ? COR.info : COR.atencao)}</td><td class="num">${usd(x.valorME)}</td><td class="num">${n4(x.taxaPrevista)}</td><td class="num">${n4(x.taxa)}</td><td class="num" style="color:${v > 0 ? COR.vencido : v < 0 ? COR.ok : 'inherit'}">${v == null ? '—' : (v >= 0 ? '+' : '') + W.fmtBRL(v)}</td><td class="mono">${W.dataBR(x.liquidacao)}</td><td class="num"><button class="btn ghost sm" data-ed="${esc(x._id)}">Editar</button></td></tr>`; }).join('') || '<tr><td colspan="10" class="empty">Nenhum contrato registrado.</td></tr>'}</tbody></table></div></div>
      <p class="note">Hedge (NDF) só com política escrita e exposição que justifique. Para 2 a 3 contratos por mês, fechar o câmbio na data certa costuma bastar.</p>`;
    const form = (x) => {
      x = x || { status: 'previsto', empresa: 'WindGate', moeda: 'USD', taxaPrevista: p || '' };
      const m = H.modal(x._id ? 'Contrato de câmbio' : 'Novo contrato de câmbio', `<div class="fields">
        <div class="f w2"><label class="lbl" for="cop">Operação</label><select id="cop"><option value="">—</option>${optOps(x.op, true)}</select></div>
        <div class="f"><label class="lbl" for="cem">Empresa</label><select id="cem">${['WindGate', 'JeT'].map(e => `<option ${x.empresa === e ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
        <div class="f"><label class="lbl" for="cst">Situação</label><select id="cst">${['previsto', 'fechado', 'liquidado'].map(e => `<option ${x.status === e ? 'selected' : ''}>${e}</option>`).join('')}</select></div>
        <div class="f"><label class="lbl" for="cva">Valor (US$)</label><input id="cva" inputmode="decimal" value="${x.valorME || ''}"></div>
        <div class="f"><label class="lbl" for="ctp">Taxa prevista</label><input id="ctp" inputmode="decimal" value="${x.taxaPrevista || ''}"></div>
        <div class="f"><label class="lbl" for="ctx">Taxa fechada</label><input id="ctx" inputmode="decimal" value="${x.taxa || ''}"></div>
        <div class="f"><label class="lbl" for="cdf">Fechamento</label><input id="cdf" type="date" value="${esc(x.dataFechamento || '')}"></div>
        <div class="f"><label class="lbl" for="cli">Pagamento ao fornecedor</label><input id="cli" type="date" value="${esc(x.liquidacao || '')}"></div>
        <div class="f"><label class="lbl" for="cba">Banco / corretora</label><input id="cba" value="${esc(x.banco || '')}"></div>
        <div class="f"><label class="lbl" for="cnu">Nº do contrato</label><input id="cnu" value="${esc(x.contrato || '')}"></div>
        <div class="f w2"><label class="lbl" for="cfo">Fornecedor</label><input id="cfo" value="${esc(x.fornecedor || '')}"></div>
        <div class="f w2"><label class="lbl" for="crm">Remessa da cláusula cambial</label><select id="crm"></select></div>
        <div class="f"><label class="lbl" for="cvb">Valor pago (R$)</label><input id="cvb" inputmode="decimal" value="${x.valorBRL || ''}" placeholder="com o spread do banco"></div></div>
        <div id="cprev" class="note" style="margin-top:8px"></div>`,
        `${x._id ? '<button class="btn ghost" id="del">Excluir</button>' : ''}<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Salvar</button>`);
      /* A remessa vem da cláusula da operação; com ela, o reajuste do cliente sai do câmbio, pela PTAX oficial. */
      const remessas = () => { const o = opById(val(m, '#cop')); return o && o.clausulaCambial ? W.normalizarClausula(o.clausulaCambial).remessas.filter(r => r.quando === 'cambio') : []; };
      const montarRem = () => { const rs = remessas(); m.querySelector('#crm').innerHTML = '<option value="">— nenhuma —</option>' + rs.map(r => `<option value="${esc(r.id)}" ${x.remessaId === r.id ? 'selected' : ''}>${esc(r.rotulo || r.id)} · US$ ${usd(r.usd).replace('US$ ', '')}</option>`).join(''); previa(); };
      const previa = () => {
        const alvo = m.querySelector('#cprev'), rid = val(m, '#crm'), p = ptaxV(); if (!rid) { alvo.innerHTML = ''; return; }
        const pv = p ? W.previaReajuste(H.db, val(m, '#cop'), rid, p) : null;
        alvo.innerHTML = pv ? `<b>Se fechar hoje</b> (PTAX venda ${n4(p)}): a ${pv.parcela}ª parcela do cliente fica <b>${W.fmtBRL(pv.novo)}</b> (${pv.reajuste.dentro ? 'dentro da faixa, sem reajuste' : (pv.reajuste.valor >= 0 ? '+' : '−') + W.fmtBRL(Math.abs(pv.reajuste.valor))}). Custo desta remessa com spread: ${W.fmtBRL(pv.custo)}.` : 'Sem PTAX de hoje ou sem parcela em aberto para a prévia.';
      };
      m.querySelector('#cop').addEventListener('change', montarRem); m.querySelector('#crm').addEventListener('change', previa); montarRem();
      m.querySelector('#ok').onclick = async () => {
        const r = { op: val(m, '#cop'), empresa: val(m, '#cem'), status: val(m, '#cst'), moeda: 'USD', valorME: numIn(m, '#cva'), taxaPrevista: numIn(m, '#ctp'), taxa: numIn(m, '#ctx'), dataFechamento: val(m, '#cdf'), liquidacao: val(m, '#cli'), banco: val(m, '#cba'), contrato: val(m, '#cnu'), fornecedor: val(m, '#cfo'), remessaId: val(m, '#crm'), valorBRL: numIn(m, '#cvb') };
        if (r.remessaId && r.status !== 'previsto') {
          if (!r.dataFechamento) return H.toast('Informe a data do fechamento: é a data da PTAX oficial do reajuste.');
          try { const j = await (await H.api('/api/cambio/ptax/' + r.dataFechamento)).json(); if (j.success && j.ptax) r.ptaxOficial = +j.ptax.venda; } catch (e) { /* segue sem: avisa abaixo */ }
          if (!r.ptaxOficial) return H.toast('Não achei a PTAX de venda do Banco Central nessa data (dia sem PTAX ou Banco Central fora do ar). Confira a data.');
        }
        if (!r.valorME) return H.toast('Informe o valor em dólar.');
        if (r.status !== 'previsto' && !r.taxa) return H.toast('Contrato fechado precisa da taxa.');
        const lista = garantir('hubCambio'), a = x._id && lista.find(y => y._id === x._id);
        let cb = a; if (a) Object.assign(a, r, { atualizadoPor: eu(), atualizadoEm: new Date().toISOString() }); else { cb = Object.assign({ _id: W.novoId(), por: eu(), em: new Date().toISOString() }, r); lista.push(cb); }
        if (cb.remessaId && cb.ptaxOficial) { const ap = W.aplicarReajusteCambio(H.db, cb, cb.ptaxOficial, eu()); if (ap.ok) H.toast(`Reajuste na ${W.numeroNaOp(H.db, ap.parcela)}ª parcela: ${ap.reajuste.dentro ? 'na faixa, sem reajuste' : (ap.reajuste.valor >= 0 ? '+' : '−') + W.fmtBRL(Math.abs(ap.reajuste.valor))} (PTAX ${n4(cb.ptaxOficial)}). Parcela: ${W.fmtBRL(ap.parcela.valor)}.`); else H.toast('Câmbio salvo. Reajuste não aplicado: ' + esc(ap.motivo) + '.'); }
        H.salvar(); H.fecharModal(); H.render();
      };
      const d = m.querySelector('#del'); if (d) d.onclick = () => { H.db.hubCambio = H.db.hubCambio.filter(y => y._id !== x._id); H.salvar(); H.fecharModal(); H.render(); };
    };
    el.querySelector('#novo').onclick = () => form();
    el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form((H.db.hubCambio || []).find(y => y._id === b.dataset.ed)));
    el.querySelectorAll('[data-prever]').forEach(b => b.onclick = () => { const o = opById(b.dataset.prever); form({ op: b.dataset.prever, status: 'previsto', empresa: (o && o.empresa) || 'WindGate', valorME: Math.round(+b.dataset.usd), taxaPrevista: W.custeioOp(H.db, b.dataset.prever).taxaPrevista || p || '', liquidacao: (o && o.embarque) || '' }); });
    el.querySelector('#banda').onchange = e => { painel('_comex').bandaCambio = +String(e.target.value).replace(',', '.') || 3; H.salvar(); H.render(); };
  };

  /* ---------- Contêineres: relógio do free time ---------- */
  const ST_CONT = { vencido: ['em demurrage', COR.vencido], atencao: ['vence em até 2 dias', COR.atencao], ok: ['no prazo', COR.ok], 'sem-descarga': ['aguardando descarga', COR.cinza], devolvido: ['devolvido', COR.ok], 'devolvido-com-custo': ['devolvido com custo', COR.vencido] };
  function editarConteiner(opId, idx) {
    const o0 = opById(opId), o = o0 && o0.maeId ? (opById(o0.maeId) || o0) : o0, c = o && o.containers && o.containers[idx]; if (!c) return;
    opId = o.id;
    const m = H.modal(`Contêiner ${c.numero}`, `<div class="fields">
      <div class="f"><label class="lbl" for="ka">Armador</label><input id="ka" value="${esc(c.armador || o.armador || '')}"></div>
      <div class="f"><label class="lbl" for="kt">Tipo</label><input id="kt" value="${esc(c.tipo || '')}" placeholder="40'HQ, 20'DC, 40'RF"></div>
      <div class="f"><label class="lbl" for="kd">Descarga no porto</label><input id="kd" type="date" value="${esc(W.soData(c.descarga))}"></div>
      <div class="f"><label class="lbl" for="kf">Free time (dias)</label><input id="kf" inputmode="numeric" value="${esc(c.freeTime || '')}" placeholder="padrão ${W.freeTimeDe(H.db, c)}"></div>
      <div class="f"><label class="lbl" for="kv">Diária após o prazo (US$)</label><input id="kv" inputmode="decimal" value="${esc(c.diaria || '')}" placeholder="${/rf|reefer/i.test(c.tipo || '') ? 460 : 75}"></div>
      <div class="f"><label class="lbl" for="kr">Retirada do porto</label><input id="kr" type="date" value="${esc(W.soData(c.retirada))}"></div>
      <div class="f"><label class="lbl" for="kdv">Devolução do vazio</label><input id="kdv" type="date" value="${esc(W.soData(c.devolucao))}"></div>
      <div class="f"><label class="lbl" for="kfa">Fatura do armador (US$)</label><input id="kfa" inputmode="decimal" value="${esc(c.faturaArmador || '')}"></div>
      <div class="f w2"><label class="lbl" for="keir">EIR / comprovante de devolução (link)</label><input id="keir" value="${esc(c.eir || '')}"></div></div>
      <p class="note">Dia 1 do free time = dia da descarga. A ShipsGo preenche a descarga sozinha quando ligada.</p>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Salvar</button>');
    m.querySelector('#ok').onclick = () => { const oa = opById(opId), ca = oa.containers[idx];
      Object.assign(ca, { armador: val(m, '#ka'), tipo: val(m, '#kt'), descarga: val(m, '#kd'), freeTime: +val(m, '#kf') || '', diaria: numIn(m, '#kv') || '', retirada: val(m, '#kr'), devolucao: val(m, '#kdv'), faturaArmador: numIn(m, '#kfa') || '', eir: val(m, '#keir') });
      H.salvar(); H.fecharModal(); H.render(); };
  }
  H.editarConteiner = editarConteiner;
  H.telas.conteineres = function (el) {
    const lista = W.conteineres(H.db, hoje()), ft = painel('_comex').freeTime || {};
    const venc = lista.filter(x => x.status === 'vencido'), aten = lista.filter(x => x.status === 'atencao');
    const custo = lista.reduce((a, x) => a + (x.custoUSD || 0), 0);
    el.innerHTML = cab('Contêineres & free time', 'Prazo grátis de cada contêiner a partir da descarga. Alerta 2 dias antes de vencer; depois disso, cada dia é diária de demurrage cobrada pelo armador.') +
      `<div class="kpis">${kpi('Contêineres acompanhados', lista.length, lista.filter(x => x.status === 'sem-descarga').length + ' aguardando descarga')}${kpi('Vencem em até 2 dias', aten.length, aten.map(x => x.c.numero).slice(0, 3).join(', '), aten.length ? 'neg' : '')}${kpi('Em demurrage', venc.length, venc.length ? 'devolver ou negociar hoje' : 'nenhum', venc.length ? 'neg' : '')}${kpi('Demurrage acumulada', usd(custo), 'estimada pelas diárias')}</div>
      <div class="box"><div class="tw"><table><thead><tr><th>Contêiner</th><th>Operação</th><th>Armador</th><th>Situação</th><th>Descarga</th><th class="num">Free time</th><th>Limite</th><th class="num">Dias</th><th class="num">Custo (US$)</th><th>Fatura × calculado</th><th></th></tr></thead><tbody>
      ${lista.map(x => { const [t, cor] = ST_CONT[x.status]; const fat = +x.c.faturaArmador; const dif = fat && x.custoUSD != null ? fat - x.custoUSD : null;
        return `<tr><td class="mono"><b>${esc(x.c.numero)}</b> <span class="note">${esc(x.c.tipo || '')}</span></td><td><a href="#" data-irp="ficha|${esc(x.op)}" class="mono">${esc(x.op)}</a>${(o => o && H.seloCanal ? ' ' + H.seloCanal(o, ['chegada']) : '')((H.db.ops || []).find(y => y && y.id === x.op))} <span class="note">${esc(x.cliente || '')}</span></td><td>${esc(x.c.armador || '')}</td><td>${pill(t, cor)}</td><td class="mono">${W.dataBR(x.c.descarga)}</td><td class="num">${x.freeTime} d</td><td class="mono">${W.dataBR(x.limite)}</td>
          <td class="num">${x.status === 'sem-descarga' || /devolvido/.test(x.status) ? (x.excedidos ? '+' + x.excedidos : '—') : x.excedidos ? '+' + x.excedidos : x.restantes}</td><td class="num">${x.custoUSD ? usd(x.custoUSD) : '—'}</td><td>${dif == null ? '<span class="note">—</span>' : Math.abs(dif) < 1 ? pill('confere', COR.ok) : pill((dif > 0 ? 'fatura +' : 'fatura ') + usd(dif).replace('US$ ', 'US$ '), COR.vencido)}</td>
          <td class="num"><button class="btn ghost sm" data-ec="${esc(x.op)}|${x.idx}">Atualizar</button></td></tr>`; }).join('') || '<tr><td colspan="11" class="empty">Nenhum contêiner cadastrado nas operações.</td></tr>'}</tbody></table></div></div>
      <div class="box"><div class="box-h"><h2>Free time padrão por armador</h2><button class="btn sm" id="addft">+ Armador</button></div><div class="box-b">
        <p class="note">Sem armador cadastrado vale ${W.FREE_TIME_PADRAO.dry} dias (dry) e ${W.FREE_TIME_PADRAO.reefer} (reefer). Use o free time negociado em cada cotação de frete.</p>
        <div class="tw"><table><tbody>${Object.entries(ft).map(([a, d]) => `<tr><td>${esc(a)}</td><td class="num">${d} dias</td><td class="num"><button class="btn ghost sm" data-delft="${esc(a)}">Remover</button></td></tr>`).join('') || '<tr><td class="empty">Nenhum armador cadastrado.</td></tr>'}</tbody></table></div></div></div>`;
    el.querySelectorAll('[data-irp]').forEach(b => b.onclick = e => { e.preventDefault(); const [t, x] = b.dataset.irp.split('|'); H.ir(t, x); });
    el.querySelectorAll('[data-ec]').forEach(b => b.onclick = () => { const [op, i] = b.dataset.ec.split('|'); editarConteiner(op, +i); });
    el.querySelector('#addft').onclick = () => { const m = H.modal('Free time por armador', '<div class="fields"><div class="f w2"><label class="lbl" for="fa">Armador</label><input id="fa" placeholder="MSC, Maersk, CMA CGM…"></div><div class="f"><label class="lbl" for="fd">Dias</label><input id="fd" inputmode="numeric"></div></div>', '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Salvar</button>');
      m.querySelector('#ok').onclick = () => { const a = val(m, '#fa').toLowerCase(), d = +val(m, '#fd'); if (!a || !d) return H.toast('Informe armador e dias.'); const c = painel('_comex'); c.freeTime = Object.assign({}, c.freeTime || {}, { [a]: d }); H.salvar(); H.fecharModal(); H.render(); }; };
    el.querySelectorAll('[data-delft]').forEach(b => b.onclick = () => { const c = painel('_comex'); const f = Object.assign({}, c.freeTime || {}); delete f[b.dataset.delft]; c.freeTime = f; H.salvar(); H.render(); });
  };

  /* ---------- Conta-corrente do cliente e prestação de contas ---------- */
  let ccOp = null;
  function htmlPrestacao(cc) {
    const o = cc.op, linhas = cc.movimentos.filter(m => m.realizado && (cc.itemizado || m.entrada));
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Prestação de contas ${esc(o.id)}</title><style>body{font:12px/1.45 'IBM Plex Sans',Arial,sans-serif;color:#1d2433;margin:28px}h1{font-size:18px;color:#0B3D91;margin:0}h2{font-size:13px;color:#0B3D91;margin:18px 0 6px}table{width:100%;border-collapse:collapse}th,td{padding:5px 6px;border-bottom:1px solid #e3e7ee;text-align:left}th{background:#0B3D91;color:#fff;font-weight:600}.n{text-align:right;font-variant-numeric:tabular-nums}.t{font-weight:700}.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #CE0058;padding-bottom:8px}.s{color:#5b6475}</style></head><body>
      <div class="top"><div><h1>WindGate · Prestação de contas</h1><div class="s">Operação ${esc(o.id)} · ${esc(o.cliente || '')} · ${esc(o.nome || '')}</div></div><div class="s">Emitida em ${W.dataBR(hoje())}</div></div>
      <h2>${cc.itemizado ? 'Movimentação da conta da operação' : 'Pagamentos recebidos'}</h2><table><thead><tr><th>Data</th><th>Descrição</th><th class="n">Entrada (R$)</th>${cc.itemizado ? '<th class="n">Saída (R$)</th><th class="n">Saldo (R$)</th>' : ''}</tr></thead><tbody>
      ${linhas.map(m => `<tr><td>${W.dataBR(m.data)}</td><td>${esc(m.desc)}</td><td class="n">${m.entrada ? n2(m.entrada) : ''}</td>${cc.itemizado ? `<td class="n">${m.saida ? n2(m.saida) : ''}</td><td class="n">${n2(m.saldo)}</td>` : ''}</tr>`).join('')}</tbody></table>
      <h2>Resumo</h2><table><tbody><tr><td>Recebido do cliente</td><td class="n">${n2(cc.recebido)}</td></tr>${cc.itemizado ? `<tr><td>Pago por conta do cliente</td><td class="n">${n2(cc.pago)}</td></tr><tr><td>A pagar lançado</td><td class="n">${n2(cc.aPagar)}</td></tr>` : ''}<tr><td>A receber</td><td class="n">${n2(cc.aReceber)}</td></tr>
      ${cc.itemizado ? `<tr class="t"><td>Saldo final (${esc(cc.situacao)})</td><td class="n">${n2(Math.abs(cc.saldoFinal))}</td></tr>` : ''}</tbody></table>
      <p class="s" style="margin-top:22px">WindGate Importação & Comércio · SF Trading Ltda · CNPJ 58.762.606/0001-44</p><script>window.onload=()=>window.print()<\/script></body></html>`;
  }
  H.telas.contacorrente = function (el, opId) {
    if (!H.pode('fin.ver')) { el.innerHTML = '<div class="banner">Conta-corrente é do financeiro.</div>'; return; }
    ccOp = opId || ccOp || (opsAtivas()[0] || {}).id;
    const o = opById(ccOp);
    if (!o) { el.innerHTML = cab('Conta-corrente do cliente', 'Nenhuma operação.'); return; }
    const cc = W.contaCorrente(H.db, o.id, hoje());
    el.innerHTML = cab('Conta-corrente do cliente', 'Numerário pedido, recebido e gasto em cada operação, com o saldo a devolver ou cobrar e a prestação de contas para o cliente.', `<select class="inp" id="op">${optOps(o.id, true)}</select><button class="btn" id="num">Solicitar numerário</button><button class="btn blue" id="prest">Prestação de contas</button>`) +
      `${!o.modalidade ? '<div class="banner">Defina a modalidade da operação (na ficha). Em conta e ordem a prestação mostra cada despesa; em encomenda/própria, só o preço e os pagamentos.</div>' : ''}
      <div class="kpis">${kpi('Recebido do cliente', W.fmtBRL(cc.recebido), W.fmtBRL(cc.aReceber) + ' a receber')}${kpi('Pago a terceiros', W.fmtBRL(cc.pago), W.fmtBRL(cc.aPagar) + ' a pagar')}${kpi('Saldo hoje', W.fmtBRL(cc.saldo), cc.saldo < 0 ? 'a WindGate está financiando' : 'dinheiro do cliente em caixa', cc.saldo < 0 ? 'neg' : '')}${kpi('Saldo final previsto', W.fmtBRL(Math.abs(cc.saldoFinal)), cc.situacao, cc.saldoFinal < 0 && cc.itemizado ? 'neg' : '')}</div>
      ${cc.bloqueios.length ? `<div class="banner">Saldo acumulado negativo em ${cc.bloqueios.length} data(s): ${cc.bloqueios.slice(0, 3).map(b => `${W.dataBR(b.ate)} (saem ${W.fmtBRL(b.totalDia)}: ${esc(b.saidas.map(x => x.desc).join(', '))}; faltam ${W.fmtBRL(b.falta)})`).join('; ')}. Peça o numerário antes de pagar.</div>` : ''}
      <div class="box"><div class="tw"><table><thead><tr><th>Data</th><th>Descrição</th><th>Situação</th><th class="num">Entrada</th><th class="num">Saída</th><th class="num">Saldo realizado</th></tr></thead><tbody>
      ${cc.movimentos.map(m => `<tr><td class="mono">${W.dataBR(m.data)}</td><td>${esc(m.desc)}${m.classe ? ` <span class="note">${esc(W.CLASSE_ROTULO[m.classe])}</span>` : ''}</td><td>${m.realizado ? pill(m.entrada ? 'recebido' : 'pago', COR.ok) : pill('previsto', COR.cinza)}</td><td class="num">${m.entrada ? n2(m.entrada) : ''}</td><td class="num">${m.saida ? n2(m.saida) : ''}</td><td class="num">${m.realizado ? n2(m.saldo) : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Sem lançamentos nesta operação.</td></tr>'}</tbody></table></div></div>`;
    el.querySelector('#op').onchange = e => H.ir('contacorrente', e.target.value);
    el.querySelector('#prest').onclick = () => { const w = window.open('', '_blank'); if (!w) return H.toast('O navegador bloqueou a janela. Permita pop-ups para este site.'); w.document.write(htmlPrestacao(cc)); w.document.close(); };
    el.querySelector('#num').onclick = () => {
      const m = H.modal('Solicitar numerário', `<div class="fields"><div class="f w2"><label class="lbl" for="nd">Para quê</label><input id="nd" placeholder="Impostos de nacionalização, frete, saldo da fábrica…"></div><div class="f"><label class="lbl" for="nv">Valor (R$)</label><input id="nv" inputmode="decimal"></div><div class="f"><label class="lbl" for="nvc">Vencimento</label><input id="nvc" type="date" value="${hoje()}"></div></div><p class="note">Cria a cobrança prevista no Financeiro desta operação e prepara a mensagem para o cliente.</p>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Criar</button>');
      m.querySelector('#ok').onclick = () => { const v = numIn(m, '#nv'), d = val(m, '#nd') || 'Numerário'; if (!v) return H.toast('Informe o valor.');
        garantir('fin').push({ _id: W.novoId(), op: o.id, tipo: 'Receita', categoria: 'Numerário', desc: 'Numerário · ' + d, valor: v, status: 'Previsto', vencimento: val(m, '#nvc'), empresa: o.empresa || 'WindGate', cliente: o.cliente || '', por: eu(), criadoEm: new Date().toISOString() });
        H.salvar();
        const txt = `Olá! Para seguirmos com a operação ${o.id} (${o.nome || ''}), precisamos do numerário de ${W.fmtBRL(v)} referente a ${d}, até ${W.dataBR(val(m, '#nvc'))}. Assim que o valor entrar, efetuamos o pagamento. Qualquer dúvida, estamos à disposição. Equipe WindGate`;
        H.modal('Mensagem para o cliente', `<textarea class="inp" rows="6" style="width:100%" id="tx">${esc(txt)}</textarea>`, '<button class="btn blue" id="cp">Copiar</button>').querySelector('#cp').onclick = () => { try { navigator.clipboard.writeText(txt); H.toast('Copiado'); } catch (e) {} };
        H.render(); };
    };
  };

  /* ---------- Tributos: regras por data e transição 2027–2033 ---------- */
  H.telas.tributos = function (el) {
    if (!H.pode('fin.resultado')) { el.innerHTML = '<div class="banner">Motor tributário é da diretoria e do financeiro.</div>'; return; }
    const regras = W.regrasTributarias(H.db), t = W.tributosNaData(H.db, hoje()), t27 = W.tributosNaData(H.db, '2027-03-01');
    const cfg = painel('_transicao'), benef = +cfg.beneficioAnual || 0, marg = +cfg.margemAnual || 0;
    const sim = W.simularTransicao(H.db, benef, marg);
    const edita = H.aprova();
    el.innerHTML = cab('Tributos & transição', 'Toda regra tem início e fim de vigência: a mesma cotação recalcula pelo que vale na data de entrega. CBS de 2027 já fixada: 10,4%, cobrada a partir de 01/03/2027. De 2028 em diante é estimativa; ajuste aqui quando o Senado fixar.', edita ? '<button class="btn" id="padrao">Voltar ao padrão</button>' : '') +
      `<div class="kpis">${kpi('Hoje', 'Regra atual', `PIS/COFINS + ICMS; CBS ${t.cbs.aliq}% e IBS ${t.ibs.aliq}% só informativos na DUIMP`)}${kpi('A partir de 01/03/2027', 'CBS ' + t27.cbs.aliq + '%', 'PIS/COFINS extintos · IPI zerado (fora da ZFM)', 'neg')}${kpi('Benefício de ICMS de AL', '2032', 'vale até 31/12/2032; o IBS não admite incentivo estadual')}${kpi('2033', 'ICMS extinto', 'IBS cheio (estimado ' + W.tributosNaData(H.db, '2033-06-01').ibs.aliq + '%)')}</div>
      <div class="box"><div class="box-h"><h2>Simulador: o que sobra do benefício de AL até 2033</h2><span class="note">valores anuais de hoje, em R$</span></div><div class="box-b">
        <div class="fields"><div class="f"><label class="lbl" for="sb">Ganho anual com o benefício hoje</label><input id="sb" inputmode="decimal" value="${benef || ''}" placeholder="ex.: 600000"></div><div class="f"><label class="lbl" for="sm">Margem anual hoje</label><input id="sm" inputmode="decimal" value="${marg || ''}" placeholder="ex.: 1500000"></div><div class="f"><span class="lbl">&nbsp;</span><button class="btn blue" id="simular">Simular</button></div></div>
        ${benef ? `${H.grafico ? H.grafico.barras(sim.map(s => String(s.ano)), [{ nome: 'Margem', valores: sim.map(s => s.margem), cor: 'var(--blue)' }, { nome: 'Ganho do benefício', valores: sim.map(s => s.ganho), cor: 'var(--mag)' }], { h: 200 }) : ''}
        <div class="tw"><table><thead><tr><th>Ano</th><th class="num">ICMS que vale</th><th class="num">CBS</th><th class="num">IBS</th><th>Benefício AL</th><th class="num">Ganho do benefício</th><th class="num">Margem</th><th class="num">Perda vs hoje</th></tr></thead><tbody>${sim.map(s => `<tr><td>${s.ano}</td><td class="num">${Math.round(s.icmsFator * 100)}%</td><td class="num">${s.cbs}%</td><td class="num">${s.ibs}%</td><td>${s.beneficio ? 'sim' : '<b>não</b>'}</td><td class="num">${W.fmtBRL(s.ganho)}</td><td class="num"><b>${W.fmtBRL(s.margem)}</b></td><td class="num" style="color:${s.perda > 0 ? COR.vencido : 'inherit'}">${s.perda ? '−' + W.fmtBRL(s.perda) : '—'}</td></tr>`).join('')}</tbody></table></div>
        <p class="note">Planejamento, não apuração: o ganho do benefício cai junto com o ICMS (90% em 2029 → 60% em 2032) e zera em 2033. Validar premissas com o Pedro.</p>` : '<p class="note">Informe o ganho anual com o benefício (diferença entre o ICMS cheio e o efetivo em AL) e a margem anual para ver ano a ano.</p>'}</div></div>
      <div class="box"><div class="box-h"><h2>Regras com vigência</h2><span class="note">${edita ? 'clique na alíquota para ajustar' : 'só a diretoria ajusta'}</span></div><div class="tw"><table><thead><tr><th>Tributo</th><th>De</th><th>Até</th><th class="num">Alíquota</th><th>Recolhe?</th><th>Fonte</th></tr></thead><tbody>
        ${regras.map((r, i) => `<tr${t.regras.includes(r) ? ' style="background:var(--blue-soft)"' : ''}><td><b>${esc(r.l)}</b>${r.estimativa ? ' ' + pill('estimativa', COR.atencao) : ''}</td><td class="mono">${W.dataBR(r.de)}</td><td class="mono">${r.ate >= '2099' ? '—' : W.dataBR(r.ate)}</td><td class="num">${r.aliq == null ? '—' : edita && r.aliq != null ? `<input class="inp" style="width:70px;text-align:right" data-al="${i}" value="${String(r.aliq).replace('.', ',')}">` : String(r.aliq).replace('.', ',') + '%'}</td><td>${r.recolhe === false ? 'não (teste)' : r.recolhe ? 'sim' : '—'}</td><td class="note">${esc(r.fonte || '')}</td></tr>`).join('')}</tbody></table></div></div>
      <p class="note">Linha destacada = vale hoje. Na importação vale a data de registro da DUIMP. Conta e ordem: a partir de 01/03/2027 o contribuinte de IBS/CBS na importação é o adquirente (LC 214/2025); confirmar com o Pedro antes de cada contrato novo.</p>`;
    el.querySelector('#simular').onclick = () => { cfg.beneficioAnual = numIn(el, '#sb'); cfg.margemAnual = numIn(el, '#sm'); H.salvar(); H.render(); };
    el.querySelectorAll('[data-al]').forEach(i => i.onchange = () => { const novo = regras.map(r => Object.assign({}, r)); novo[+i.dataset.al].aliq = +String(i.value).replace(',', '.') || 0; novo[+i.dataset.al].editadoPor = eu(); H.db.hubPainel._tributos = novo; H.salvar(); H.render(); });
    const pd = el.querySelector('#padrao'); if (pd) pd.onclick = () => { delete H.db.hubPainel._tributos; H.db.hubPainel._tributos = []; H.salvar(); H.render(); };
  };

  /* ---------- Contratos ---------- */
  H.telas.contratos = function (el) {
    const cs = (H.db.hubContratos || []).filter(c => c && !c.padrao);
    const faltam = opsAtivas().filter(o => ['conta e ordem', 'encomenda'].includes(o.modalidade) && !W.contratoDaOp(H.db, o));
    el.innerHTML = cab('Contratos de compra e venda', 'Contrato padrão de cada operação, sempre importação por conta própria. Conta e ordem e encomenda ficam como exceção, na lista de baixo.', '<button class="btn" id="cfgct">Dados das contratadas</button><button class="btn" id="modelo">Modelo curto (não é o padrão)</button><button class="btn blue" id="novo">+ Contrato</button>') +
      `<div id="ctpadrao"></div>${(dv => dv.length ? `<div class="banner crit"><b>Tipo da operação diferente da cotação aprovada</b> (o favorecido sai pelo tipo; nada foi corrigido sozinho):<br>${dv.map(x => `<b>${esc(x.op)}</b> ${esc(x.cliente)}: cotação ${esc(x.cotacao)}, mas ${esc(x.onde.join('; '))}`).join('<br>')}</div>` : '')(W.tiposDivergentes(H.db))}${faltam.length ? `<div class="banner">${faltam.length} operação(ões) sem contrato: ${faltam.map(o => esc(o.id)).join(', ')}.</div>` : ''}
      <div class="box"><div class="tw"><table><thead><tr><th>Cliente</th><th>Abrangência</th><th>Modalidade</th><th>Assinado</th><th>Vigência</th><th>Reajuste tributário</th><th>Situação</th><th></th></tr></thead><tbody>
      ${cs.map(c => `<tr><td><b>${esc(c.cliente || '')}</b></td><td>${c.tipo === 'guarda-chuva' ? 'todas as operações' : esc(c.op || '')}</td><td>${esc(c.modalidade || '')}</td><td class="mono">${W.dataBR(c.assinadoEm)}</td><td class="mono">${W.dataBR(c.vigencia)}</td><td>${c.clausulaTributaria ? pill('sim', COR.ok) : pill('não', COR.vencido)}</td><td>${pill(c.status || 'rascunho', c.status === 'assinado' ? COR.ok : COR.atencao)}</td><td class="num">${c.link ? `<a class="btn ghost sm" href="${esc(c.link)}" target="_blank" rel="noopener">Arquivo</a>` : ''}<button class="btn ghost sm" data-ed="${esc(c._id)}">Editar</button></td></tr>`).join('') || '<tr><td colspan="8" class="empty">Nenhum contrato registrado.</td></tr>'}</tbody></table></div></div>`;
    const form = c => { c = c || { status: 'rascunho', modalidade: 'conta e ordem', tipo: 'operacao', clausulaTributaria: true };
      const m = H.modal('Contrato', `<div class="fields"><div class="f w2"><label class="lbl" for="kc">Cliente</label><input id="kc" value="${esc(c.cliente || '')}"></div>
        <div class="f"><label class="lbl" for="kt">Abrangência</label><select id="kt"><option value="operacao" ${c.tipo !== 'guarda-chuva' ? 'selected' : ''}>Uma operação</option><option value="guarda-chuva" ${c.tipo === 'guarda-chuva' ? 'selected' : ''}>Guarda-chuva (todas)</option></select></div>
        <div class="f"><label class="lbl" for="ko">Operação</label><select id="ko"><option value="">—</option>${optOps(c.op, true)}</select></div>
        <div class="f"><label class="lbl" for="km">Modalidade</label><select id="km">${W.MODALIDADES.slice(0, 2).map(([k, l]) => `<option value="${k}" ${c.modalidade === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="f"><label class="lbl" for="ks">Situação</label><select id="ks">${['rascunho', 'enviado', 'assinado', 'cancelado'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        <div class="f"><label class="lbl" for="ka">Assinado em</label><input id="ka" type="date" value="${esc(c.assinadoEm || '')}"></div><div class="f"><label class="lbl" for="kv">Vigência até</label><input id="kv" type="date" value="${esc(c.vigencia || '')}"></div>
        <div class="f w2"><label class="lbl" for="kl">Link do arquivo assinado</label><input id="kl" value="${esc(c.link || '')}"></div>
        <div class="f w2"><label class="lbl"><input type="checkbox" id="kr" ${c.clausulaTributaria ? 'checked' : ''}> Tem cláusula de reajuste tributário (CBS/IBS)</label></div></div>`, `${c._id ? '<button class="btn ghost" id="del">Excluir</button>' : ''}<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Salvar</button>`);
      m.querySelector('#ok').onclick = () => { const op = val(m, '#ko'), o = opById(op); const r = { cliente: val(m, '#kc') || (o && o.cliente) || '', tipo: val(m, '#kt'), op, modalidade: val(m, '#km'), status: val(m, '#ks'), assinadoEm: val(m, '#ka'), vigencia: val(m, '#kv'), link: val(m, '#kl'), clausulaTributaria: m.querySelector('#kr').checked };
        if (!r.cliente) return H.toast('Informe o cliente.'); const l = garantir('hubContratos'), a = c._id && l.find(x => x._id === c._id);
        if (a) Object.assign(a, r); else l.push(Object.assign({ _id: W.novoId(), por: eu(), em: new Date().toISOString() }, r)); H.salvar(); H.fecharModal(); H.render(); };
      const d = m.querySelector('#del'); if (d) d.onclick = () => { H.db.hubContratos = H.db.hubContratos.filter(x => x._id !== c._id); H.salvar(); H.fecharModal(); H.render(); };
    };
    el.querySelector('#novo').onclick = () => form();
    el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form(cs.find(x => x._id === b.dataset.ed)));
    blocoContratoPadrao(el);
    el.querySelector('#modelo').onclick = () => {
      const m = H.modal('Modelo de contrato', `<div class="fields"><div class="f w2"><label class="lbl" for="mo">Operação</label><select id="mo">${optOps('', true)}</select></div><div class="f"><label class="lbl" for="mm">Modalidade</label><select id="mm">${W.MODALIDADES.slice(0, 2).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div></div><textarea id="mt" class="inp" rows="14" style="width:100%;margin-top:8px"></textarea>`, '<button class="btn blue" id="cp">Copiar</button>');
      const at = () => { const o = opById(val(m, '#mo')) || {}; m.querySelector('#mt').value = W.modeloContrato({ cliente: o.cliente, op: o.id, produto: o.nome, modalidade: val(m, '#mm'), empresa: o.empresa === 'JeT' ? 'JET IMPORT' : undefined, cnpjEmpresa: o.empresa === 'JeT' ? '[CNPJ JeT]' : undefined }); };
      m.querySelector('#mo').onchange = at; m.querySelector('#mm').onchange = at; at();
      m.querySelector('#cp').onclick = () => { try { navigator.clipboard.writeText(m.querySelector('#mt').value); H.toast('Copiado'); } catch (e) {} };
    };
  };

  /* ---------- Contrato padrão: gerar, revisar por regras e IA, e o Samir libera ---------- */
  const COR_NIVEL = { bloqueante: COR.vencido, atencao: COR.atencao, informativo: COR.info };
  const ROT_NIVEL = { bloqueante: 'Bloqueante', atencao: 'Atenção', informativo: 'Informativo' };
  const postJson = async (u, b) => (await H.api(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
  let modelosCt = null;
  async function blocoContratoPadrao(el) {
    const box = el.querySelector('#ctpadrao'); if (!box) return;
    if (!modelosCt) { try { modelosCt = await (await H.api('/api/contratos/modelos')).json(); } catch (e) { modelosCt = { instalados: {} }; } }
    if (!box.isConnected) return;
    const ins = modelosCt.instalados || {}, ops = opsAtivas().filter(o => !W.ehMae(o));
    box.innerHTML = `${ins.jt && ins.sf ? '' : `<div class="banner"><b>Modelo oficial não instalado${ins.jt || ins.sf ? ' para ' + (ins.jt ? 'SF Trading' : 'J&T Import') : ''}.</b> A geração só libera com o texto de gen.py e gen2.py: as cláusulas não são escritas pelo sistema.</div>`}
      <div class="box"><div class="box-h"><h2>Contrato padrão por operação</h2><span class="note">importação por conta própria</span></div><div class="tw"><table><thead><tr><th>Operação</th><th>Cliente</th><th>Contratada</th><th>Situação</th><th>Revisão</th><th></th></tr></thead><tbody>
      ${ops.map(o => { const q = W.cotacaoDaOp(H.db, o), est = W.estruturaDe(o, q), c = W.contratoPadraoDaOp(H.db, o.id), des = c && W.contratoDesatualizado(H.db, c), al = (c && c.revisao && c.revisao.alertas) || [];
        return `<tr><td><b class="mono">${esc(o.id)}</b></td><td>${esc(o.cliente || '')}</td><td>${esc(W.ESTRUTURAS[est].nome)}</td>
          <td>${!c ? pill('sem contrato', COR.cinza) : des ? pill('desatualizado', COR.vencido) : c.status === 'liberado' ? pill('liberado por ' + (c.liberadoPor || ''), COR.ok) : pill('gerado · v' + c.versao, COR.info)}${c && (c.pendentes || []).length ? ' ' + pill(c.pendentes.length + ' pendente(s)', COR.atencao) : ''}</td>
          <td>${!c || !c.revisao ? '—' : `${pill(al.filter(a => a.nivel === 'bloqueante').length + ' bloqueante(s)', al.some(a => a.nivel === 'bloqueante') ? COR.vencido : COR.ok)} <button class="btn ghost sm" data-ctver="${esc(c._id)}">Ver</button>`}</td>
          <td class="num"><button class="btn sm" data-ctger="${esc(o.id)}" ${q && ins[est] ? '' : 'disabled'}>${c ? 'Gerar de novo' : 'Gerar'}</button>${c ? ` <a class="btn sm" href="${esc(c.link)}" target="_blank" rel="noopener">PDF</a> <a class="btn sm" href="${esc(c.linkDocx)}" target="_blank" rel="noopener">DOCX</a> <button class="btn sm" data-ctrev="${esc(c._id)}">Revisar</button>${H.pode('fin.autorizar') && c.status !== 'liberado' ? ` <button class="btn blue sm" data-ctlib="${esc(c._id)}">Liberar</button>` : ''}` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">Nenhuma operação ativa.</td></tr>'}</tbody></table></div></div>`;
    box.querySelectorAll('[data-ctger]').forEach(b => b.onclick = () => gerarContratoModal(b.dataset.ctger));
    box.querySelectorAll('[data-ctver]').forEach(b => b.onclick = () => verRevisao((H.db.hubContratos || []).find(x => x._id === b.dataset.ctver)));
    box.querySelectorAll('[data-ctrev]').forEach(b => b.onclick = async () => {
      b.disabled = true; b.textContent = 'Revisando…';
      const j = await postJson('/api/contratos/revisar', { id: b.dataset.ctrev }).catch(() => ({}));
      if (!j.success) { H.toast(esc(j.message || 'Não consegui revisar.')); return H.render(); }
      const c = (H.db.hubContratos || []).find(x => x._id === b.dataset.ctrev); if (c) c.revisao = j.revisao;
      verRevisao(c || { revisao: j.revisao });
    });
    box.querySelectorAll('[data-ctlib]').forEach(b => b.onclick = async () => {
      const j = await postJson('/api/contratos/liberar', { id: b.dataset.ctlib }).catch(() => ({}));
      if (!j.success) return H.toast(esc(j.message || 'Não consegui liberar.'));
      const c = (H.db.hubContratos || []).find(x => x._id === b.dataset.ctlib); if (c) Object.assign(c, j.contrato);
      H.toast('Contrato liberado.'); H.render();
    });
    const cfg = el.querySelector('#cfgct'); if (cfg) cfg.onclick = dadosContratadas;
  }
  /* Ao criar a operação: um contrato por operação ou filha. Sem o modelo oficial, não faz nada e não atrapalha. */
  H.gerarContratos = async function (ops) {
    H.salvar();
    const espera = ms => new Promise(ok => setTimeout(ok, ms));
    let feitos = 0;
    for (const op of ops) {
      // A gravação sai alguns instantes depois: enquanto o servidor não conhece a operação, tenta de novo.
      for (let t = 0; t < 5; t++) {
        await espera(1200);
        const j = await postJson('/api/contratos/gerar', { op }).catch(() => ({}));
        if (j.success) feitos++;
        if (j.success || !/não encontrada/.test(j.message || '')) break;
      }
    }
    if (feitos) H.toast(`${feitos} contrato(s) gerado(s) nos documentos da operação. Revise em Contratos.`);
  };
  /* Dados da J&T e da SF ficam no banco, não no código: o repositório é público. */
  function dadosContratadas() {
    const p = painel('_contrato'), campos = [['razao', 'Razão social'], ['cnpj', 'CNPJ'], ['endereco', 'Endereço completo, com CEP'], ['socioNome', 'Sócio administrador'], ['socioCpf', 'CPF do sócio'], ['banco', 'Banco'], ['agencia', 'Agência'], ['conta', 'Conta corrente'], ['pix', 'PIX (chave CNPJ)']];
    const m = H.modal('Dados das contratadas', ['jt', 'sf'].map(e => `<h3 class="h3">${esc(W.ESTRUTURAS[e].nome)}</h3><div class="fields" style="margin-bottom:12px">${campos.map(([k, l]) => `<div class="f"><label class="lbl" for="ct_${e}_${k}">${esc(l)}</label><input id="ct_${e}_${k}" data-e="${e}" data-k="${k}" value="${esc((p[e] || {})[k] || '')}"></div>`).join('')}</div>`).join(''), '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ctok">Salvar</button>');
    m.querySelector('.modal').insertAdjacentHTML('beforeend', '');
    m.querySelector('#ctok').insertAdjacentHTML('beforebegin', '');
    const extra = document.createElement('div'); extra.innerHTML = `<h3 class="h3">Contato no desembolso</h3><div class="fields" style="margin-bottom:12px">${[['nome', 'Responsável'], ['fone', 'Telefone'], ['email', 'E-mail']].map(([k, l]) => `<div class="f"><label class="lbl" for="ctc_${k}">${l}</label><input id="ctc_${k}" data-ctc="${k}" value="${esc((p.contato || {})[k] || '')}"></div>`).join('')}</div>
      <label class="row" style="justify-content:flex-start;gap:8px"><input type="checkbox" id="ctasaas" ${(painel('_asaas').ativo) ? 'checked' : ''}> Conta do Asaas ativa: o desembolso mostra boleto e PIX gerados, em vez dos dados manuais</label>`;
    const corpoCt = m.querySelector('[data-e]').closest('.fields').parentElement; corpoCt.appendChild(extra);
    m.querySelector('#ctok').onclick = () => { m.querySelectorAll('[data-e]').forEach(i => { p[i.dataset.e] = p[i.dataset.e] || {}; p[i.dataset.e][i.dataset.k] = i.value.trim(); }); p.contato = Object.assign({}, p.contato); m.querySelectorAll('[data-ctc]').forEach(i => { p.contato[i.dataset.ctc] = i.value.trim(); }); painel('_asaas').ativo = m.querySelector('#ctasaas').checked; H.salvar(); H.fecharModal(); H.toast('Dados salvos.'); };
  }
  /* Editáveis antes de gerar: o que falta sai como [PENDENTE] em amarelo. */
  function gerarContratoModal(opId) {
    const d = W.dadosDoContrato(H.db, opId), c = d.campos, sim = !d.contribuinte ? '' : `<p class="note w4">Contribuinte: inscrição estadual ativa antes da chegada, com comprovante 5 dias úteis antes da chegada prevista.</p>`;
    const campo = ([k, l]) => (['ieNumero', 'ieComprovanteEm'].includes(k) && !d.contribuinte) ? '' : `<div class="f"><label class="lbl" for="ge_${k}">${esc(l)}</label><input id="ge_${k}" data-ge="${k}" ${k === 'ieComprovanteEm' ? 'type="date"' : ''} value="${esc(c[k] || '')}"></div>`;
    const m = H.modal(`Contrato da ${esc(opId)} · ${esc(W.ESTRUTURAS[d.estrutura].nome)}`, `<div class="fields">${W.CAMPOS_EDITAVEIS.map(campo).join('')}
      <div class="f"><label class="lbl" for="ge_fr">Frete nacional</label><select id="ge_fr"><option value="1" ${c.freteNacional === 'incluso' ? 'selected' : ''}>Incluso</option><option value="0" ${c.freteNacional === 'incluso' ? '' : 'selected'}>Não incluso</option></select></div>
      ${sim}${d.parcelas.map(p => `<div class="f"><label class="lbl" for="ge_p${p.n}">Parcela ${p.n} (R$)</label><input id="ge_p${p.n}" data-gp="${p.n}" inputmode="decimal" value="${(+p.valor || 0).toFixed(2)}"></div>`).join('')}</div>
      <p class="note" style="margin-top:8px">Parcela diferente da cotação gera alerta bloqueante na revisão.</p>`,
      '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="geok">Gerar DOCX e PDF</button>');
    m.querySelector('#geok').onclick = async () => {
      const ed = {}; m.querySelectorAll('[data-ge]').forEach(i => { if (i.value.trim() !== String(c[i.dataset.ge] || '')) ed[i.dataset.ge] = i.value.trim(); });
      ed.freteNacional = m.querySelector('#ge_fr').value === '1';
      ed.parcelas = [...m.querySelectorAll('[data-gp]')].map(i => ({ n: +i.dataset.gp, valor: +String(i.value).replace(',', '.') || 0 }));
      const b = m.querySelector('#geok'); b.disabled = true; b.textContent = 'Gerando…';
      const j = await postJson('/api/contratos/gerar', { op: opId, editados: ed }).catch(e => ({ message: e.message }));
      if (!j.success) { b.disabled = false; b.textContent = 'Gerar DOCX e PDF'; return H.toast(esc(j.message || 'Não consegui gerar.')); }
      H.fecharModal(); H.toast(`Contrato v${j.contrato.versao} guardado nos documentos da ${esc(opId)}.`);
      if (H.recarregar) H.recarregar(); else H.render();
    };
  }
  function verRevisao(c) {
    const r = c && c.revisao; if (!r) return;
    const grupos = W.NIVEIS.map(n => [n, r.alertas.filter(a => a.nivel === n)]);
    H.modal('Revisão do contrato', `<p class="note">A revisão só aponta alertas: não altera o texto. Quem libera é o Samir.${r.ia ? '' : ' A análise por IA não rodou nesta revisão.'}</p>
      ${grupos.map(([n, xs]) => xs.length ? `<h3 class="h3" style="margin-top:10px">${pill(ROT_NIVEL[n] + ' · ' + xs.length, COR_NIVEL[n])}</h3><div class="list">${xs.map(a => `<div class="row"><span><b>${esc(a.titulo)}</b>${a.clausula ? ' · cláusula ' + esc(a.clausula) : ''}<br><small class="note">${esc(a.detalhe || '')}${a.origem === 'ia' ? ' · apontado pela IA' : ''}</small></span></div>`).join('')}</div>` : '').join('') || '<p class="banner ok">Nenhum alerta.</p>'}`, '<button class="btn" data-x>Fechar</button>');
  }

  /* ---------- Compliance e habilitações ---------- */
  H.telas.compliance = function (el) {
    const xs = (H.db.hubCompliance || []).filter(Boolean).sort((a, b) => String(a.validade || '9').localeCompare(String(b.validade || '9')));
    const h = hoje();
    el.innerHTML = cab('Compliance & habilitações', 'Radar, certificados digitais, procurações e licenças das duas empresas, com aviso 30 dias antes de vencer. Na conta e ordem, o adquirente também precisa estar habilitado.', '<button class="btn" id="base">Criar itens básicos</button><button class="btn blue" id="novo">+ Item</button>') +
      `<div class="box"><div class="tw"><table><thead><tr><th>Tipo</th><th>Empresa / cliente</th><th>Detalhe</th><th>Validade</th><th>Situação</th><th></th></tr></thead><tbody>
      ${xs.map(c => { const d = W.ehISO(c.validade) ? W.diasEntre(h, c.validade) : null; const st = d == null ? ['sem validade', COR.cinza] : d < 0 ? ['vencido', COR.vencido] : d <= 30 ? [`vence em ${d} d`, COR.atencao] : ['em dia', COR.ok];
        return `<tr><td><b>${esc(c.tipo)}</b></td><td>${esc(c.empresa || '')}</td><td>${esc(c.titulo || '')}${c.limite ? ` <span class="note">limite ${esc(c.limite)}</span>` : ''}</td><td class="mono">${W.dataBR(c.validade)}</td><td>${pill(st[0], st[1])}</td><td class="num"><button class="btn ghost sm" data-ed="${esc(c._id)}">Editar</button></td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">Nada cadastrado. Use "Criar itens básicos".</td></tr>'}</tbody></table></div></div>
      <p class="note">Radar na modalidade limitada pode impedir o registro de DUIMP: confirme a modalidade da SF e da JeT e registre aqui. Certificados A1 ficam como arquivo secreto no servidor, nunca no banco nem no chat; aqui só a validade.</p>`;
    const form = c => { c = c || { tipo: 'Radar', empresa: 'SF Trading' };
      const m = H.modal('Item de compliance', `<div class="fields"><div class="f"><label class="lbl" for="qt">Tipo</label><select id="qt">${W.COMPLIANCE_TIPOS.map(t => `<option ${c.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div><div class="f"><label class="lbl" for="qe">Empresa / cliente</label><input id="qe" value="${esc(c.empresa || '')}"></div><div class="f w2"><label class="lbl" for="qd">Detalhe</label><input id="qd" value="${esc(c.titulo || '')}" placeholder="modalidade, número, quem assina…"></div><div class="f"><label class="lbl" for="ql">Limite (Radar)</label><input id="ql" value="${esc(c.limite || '')}"></div><div class="f"><label class="lbl" for="qv">Validade</label><input id="qv" type="date" value="${esc(c.validade || '')}"></div></div>`, `${c._id ? '<button class="btn ghost" id="del">Excluir</button>' : ''}<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Salvar</button>`);
      m.querySelector('#ok').onclick = () => { const r = { tipo: val(m, '#qt'), empresa: val(m, '#qe'), titulo: val(m, '#qd'), limite: val(m, '#ql'), validade: val(m, '#qv') }; const l = garantir('hubCompliance'), a = c._id && l.find(x => x._id === c._id); if (a) Object.assign(a, r); else l.push(Object.assign({ _id: W.novoId(), por: eu() }, r)); H.salvar(); H.fecharModal(); H.render(); };
      const d = m.querySelector('#del'); if (d) d.onclick = () => { H.db.hubCompliance = H.db.hubCompliance.filter(x => x._id !== c._id); H.salvar(); H.fecharModal(); H.render(); };
    };
    el.querySelector('#novo').onclick = () => form();
    el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form(xs.find(x => x._id === b.dataset.ed)));
    el.querySelector('#base').onclick = () => { const l = garantir('hubCompliance'), tem = (t, e) => l.some(x => x.tipo === t && x.empresa === e);
      [['Radar', 'SF Trading', 'confirmar modalidade (ilimitada/limitada)'], ['Radar', 'JeT Import', 'confirmar modalidade'], ['Certificado A1', 'SF Trading', 'Portal Único e API do Santander'], ['Certificado A1', 'JeT Import', 'API do Itaú'], ['Procuração do despachante', 'SF Trading', 'Ágil Aduaneira'], ['Procuração no Portal Único', 'SF Trading', 'Ágil Aduaneira']]
        .forEach(([t, e, d]) => { if (!tem(t, e)) l.push({ _id: W.novoId(), tipo: t, empresa: e, titulo: d, validade: '', por: eu() }); }); H.salvar(); H.render(); };
  };

  /* ---------- Catálogo de produtos / NCM ---------- */
  let buscaCat = '';
  const podeCat = () => H.pode('fin.ver') || H.pode('docs.revisar');
  H.telas.catalogo = function (el) {
    const lib = H.db.ncmlib = H.db.ncmlib || {};
    const xs = Object.entries(lib).filter(([k, v]) => v && (!buscaCat || (k + ' ' + (v.d || '') + ' ' + (v.produtos || '')).toLowerCase().includes(buscaCat.toLowerCase()))).sort((a, b) => a[0].localeCompare(b[0]));
    el.innerHTML = cab('Catálogo de produtos & NCM', 'A mesma biblioteca de NCM que a cotação usa, agora com atributos da DUIMP, Ex-tarifário, 52/91, monofásico e quem revisou. Alíquota conferida aqui vale para toda a equipe.', `<input class="inp" id="bc" type="search" placeholder="Buscar NCM ou produto" value="${esc(buscaCat)}">${podeCat() ? '<button class="btn blue" id="novo">+ NCM</button>' : ''}`) +
      `<div class="box"><div class="tw"><table><thead><tr><th>NCM</th><th>Descrição / produtos</th><th class="num">II</th><th class="num">IPI</th><th class="num">PIS</th><th class="num">COFINS</th><th>52/91</th><th>Mono</th><th>Ex-tarifário</th><th>Revisão</th><th></th></tr></thead><tbody>
      ${xs.map(([k, v]) => `<tr><td class="mono"><b>${esc(k.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3'))}</b></td><td>${esc(v.d || '')}${v.produtos ? `<br><small class="note">${esc(v.produtos)}</small>` : ''}</td><td class="num">${v.ii ?? '—'}</td><td class="num">${v.ipi ?? '—'}</td><td class="num">${v.pis ?? 2.1}</td><td class="num">${v.cofins ?? 9.65}</td><td>${v.c5291 ? 'sim' : ''}</td><td>${v.mono ? 'sim' : ''}</td><td>${esc(v.exTarifario || '')}</td><td>${v.revisadoPor ? `${esc(v.revisadoPor)} <span class="note">${W.dataBR(v.revisadoEm)}</span>` : pill('não revisado', COR.atencao)}</td><td class="num">${podeCat() ? `<button class="btn ghost sm" data-ed="${esc(k)}">Editar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="11" class="empty">Nenhuma NCM no catálogo.</td></tr>'}</tbody></table></div></div>`;
    el.querySelector('#bc').oninput = e => { buscaCat = e.target.value; clearTimeout(H._tbc); H._tbc = setTimeout(() => { H.render(); const i = document.querySelector('#bc'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); };
    const form = k => { const v = Object.assign({}, k ? lib[k] : {});
      const m = H.modal(k ? 'NCM ' + k : 'Nova NCM', `<div class="fields"><div class="f"><label class="lbl" for="nn">NCM (8 dígitos)</label><input id="nn" value="${esc(k || '')}" ${k ? 'readonly' : ''}></div><div class="f w2"><label class="lbl" for="nd">Descrição</label><input id="nd" value="${esc(v.d || '')}"></div>
        <div class="f"><label class="lbl" for="ni">II %</label><input id="ni" value="${v.ii ?? ''}"></div><div class="f"><label class="lbl" for="np">IPI %</label><input id="np" value="${v.ipi ?? ''}"></div><div class="f"><label class="lbl" for="nps">PIS %</label><input id="nps" value="${v.pis ?? 2.1}"></div><div class="f"><label class="lbl" for="nc">COFINS %</label><input id="nc" value="${v.cofins ?? 9.65}"></div>
        <div class="f w2"><label class="lbl" for="npr">Produtos que usam</label><input id="npr" value="${esc(v.produtos || '')}"></div><div class="f w2"><label class="lbl" for="na">Atributos da DUIMP</label><input id="na" value="${esc(v.atributos || '')}" placeholder="material, potência, voltagem…"></div><div class="f"><label class="lbl" for="nx">Ex-tarifário</label><input id="nx" value="${esc(v.exTarifario || '')}"></div>
        <div class="f"><label class="lbl"><input type="checkbox" id="n52" ${v.c5291 ? 'checked' : ''}> Convênio 52/91</label></div><div class="f"><label class="lbl"><input type="checkbox" id="nm" ${v.mono ? 'checked' : ''}> PIS/COFINS monofásico</label></div><div class="f"><label class="lbl"><input type="checkbox" id="nr" ${v.revisadoPor ? 'checked' : ''}> Conferido no Simulador Siscomex / despachante</label></div></div>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="ok">Salvar</button>');
      m.querySelector('#ok').onclick = () => { const nk = val(m, '#nn').replace(/\D/g, ''); if (nk.length !== 8) return H.toast('NCM com 8 dígitos.');
        const p = s => { const t = val(m, s); return t === '' ? null : +t.replace(',', '.'); };
        const r = Object.assign({}, lib[nk] || {}, { d: val(m, '#nd'), ii: p('#ni'), ipi: p('#np'), pis: p('#nps'), cofins: p('#nc'), produtos: val(m, '#npr'), atributos: val(m, '#na'), exTarifario: val(m, '#nx'), c5291: m.querySelector('#n52').checked, mono: m.querySelector('#nm').checked });
        if (m.querySelector('#nr').checked && !r.revisadoPor) { r.revisadoPor = eu(); r.revisadoEm = hoje(); } if (!m.querySelector('#nr').checked) { delete r.revisadoPor; delete r.revisadoEm; }
        lib[nk] = r; H.salvar(); H.fecharModal(); H.render(); };
    };
    const nv = el.querySelector('#novo'); if (nv) nv.onclick = () => form();
    el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form(b.dataset.ed));
  };

  /* ---------- Crédito por cliente ---------- */
  H.telas.credito = function (el) {
    if (!H.pode('fin.ver')) { el.innerHTML = '<div class="banner">Crédito é do financeiro.</div>'; return; }
    const xs = W.creditoClientes(H.db, hoje());
    el.innerHTML = cab('Crédito por cliente', 'Quanto cada cliente deve à WindGate agora (o que já pagamos por ele e ainda não recebemos, mais o vencido) contra o limite definido.') +
      `<div class="box"><div class="tw"><table><thead><tr><th>Cliente</th><th class="num">Operações ativas</th><th class="num">Financiado por nós</th><th class="num">Vencido</th><th class="num">Usado</th><th class="num">Limite</th><th class="num">Uso</th><th class="num">Atraso médio</th></tr></thead><tbody>
      ${xs.map(c => `<tr><td><b>${esc(c.cliente)}</b></td><td class="num">${c.ops}</td><td class="num">${W.fmtBRL(c.exposicao)}</td><td class="num" style="color:${c.vencido ? COR.vencido : 'inherit'}">${W.fmtBRL(c.vencido)}</td><td class="num"><b>${W.fmtBRL(c.usado)}</b></td>
        <td class="num">${H.aprova() ? `<input class="inp" style="width:110px;text-align:right" data-lim="${esc(c.cliente)}" value="${c.limite || ''}" placeholder="sem limite">` : (c.limite ? W.fmtBRL(c.limite) : '—')}</td><td class="num" style="color:${c.estourado ? COR.vencido : 'inherit'}">${c.pct == null ? '—' : pct(c.pct)}</td><td class="num">${c.atrasoMedio == null ? '—' : c.atrasoMedio.toFixed(1).replace('.', ',') + ' d'}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">Sem clientes com operações.</td></tr>'}</tbody></table></div></div>
      <p class="note">Cliente acima do limite vai para a Torre do Samir. Regra de proteção: sem numerário, não pagamos terceiros.</p>`;
    el.querySelectorAll('[data-lim]').forEach(i => i.onchange = () => { const c = painel('_credito'); const v = +String(i.value).replace(/\./g, '').replace(',', '.'); if (v > 0) c[i.dataset.lim] = v; else delete c[i.dataset.lim]; H.db.hubPainel._credito = Object.assign({}, c); H.salvar(); H.render(); });
  };

  /* ---------- Portais externos: cliente, fornecedor, despachante ---------- */
  let portOp = null;
  H.telas.portais = function (el) {
    portOp = portOp || (opsAtivas()[0] || {}).id;
    const o = opById(portOp);
    const evs = (H.db.ops || []).filter(x => x && Array.isArray(x.portalEventos)).flatMap(x => x.portalEventos.map(e => Object.assign({ op: x.id }, e))).sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 20);
    el.innerHTML = cab('Portais externos', 'Um link por operação, sem senha e com validade, para o cliente acompanhar, o fornecedor confirmar produção e embarque e o despachante registrar DUIMP e canal. Ninguém de fora vê custo interno nem margem.') +
      `<div class="box"><div class="box-h"><h2>Gerar link</h2></div><div class="box-b"><div class="fields"><div class="f w2"><label class="lbl" for="po">Operação</label><select id="po">${optOps(portOp, true)}</select></div><div class="f"><label class="lbl" for="pt">Para</label><select id="pt"><option value="cliente">Cliente</option><option value="fornecedor">Fornecedor (fábrica)</option><option value="despachante">Despachante</option></select></div><div class="f"><label class="lbl" for="pd">Validade (dias)</label><input id="pd" value="60" inputmode="numeric"></div><div class="f"><span class="lbl">&nbsp;</span><button class="btn blue" id="gerar">Gerar link</button></div></div><div id="plink"></div></div></div>
      ${o ? `<div class="box"><div class="box-h"><h2>Documentos que o cliente vê · ${esc(o.id)}</h2><span class="note">marque o que pode ser liberado</span></div><div class="box-b list">${(H.db.docs || []).filter(d => d && d.op === o.id).map(d => `<label class="row"><span>${esc(d.nome || d.grupo)} <span class="note">${esc(d.status || '')}</span></span><input type="checkbox" data-lib="${esc(d._id)}" ${d.liberadoCliente ? 'checked' : ''}></label>`).join('') || '<p class="empty">Sem documentos nesta operação.</p>'}</div></div>` : ''}
      <div class="box"><div class="box-h"><h2>Recebido pelos portais</h2></div><div class="box-b list">${evs.map(e => `<div class="row"><div><b class="mono">${esc(e.op)}</b> · ${esc(e.de)} · ${esc(e.acao.replace(/-/g, ' '))}${e.data ? ' ' + W.dataBR(e.data) : ''}<br><small class="note">${esc(e.texto || '')} · ${W.dataBR(e.em)}</small></div></div>`).join('') || '<p class="empty">Nada recebido ainda.</p>'}</div></div>`;
    el.querySelector('#po').onchange = e => { portOp = e.target.value; H.render(); };
    el.querySelectorAll('[data-lib]').forEach(i => i.onchange = () => { const d = (H.db.docs || []).find(x => x && x._id === i.dataset.lib); if (d) { d.liberadoCliente = i.checked; H.salvar(); } });
    el.querySelector('#gerar').onclick = async () => {
      try { const r = await H.api('/api/portal/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: val(el, '#po'), tipo: val(el, '#pt'), dias: +val(el, '#pd') || 60 }) }); const j = await r.json();
        if (!j.success) return H.toast(esc(j.message || 'Não consegui gerar.'));
        const url = location.origin + j.caminho; el.querySelector('#plink').innerHTML = `<div class="fields" style="margin-top:8px"><div class="f w4"><input class="inp mono" readonly value="${esc(url)}" id="purl"></div></div><button class="btn sm" id="pcp">Copiar link</button>`;
        el.querySelector('#pcp').onclick = () => { try { navigator.clipboard.writeText(url); H.toast('Link copiado'); } catch (e) {} };
      } catch (e) { H.toast('Não consegui gerar o link.'); }
    };
  };

  /* ---------- Aba "Comex & custo" na ficha da operação ---------- */
  H.fichaComex = function (box, o) {
    if (!H.ptax && H.pode('fin.ver')) H.carregarPtax();
    const ms = W.marcos(H.db, o), cont = Array.isArray(o.containers) ? o.containers : [];
    const c = H.pode('fin.resultado') ? W.custeioOp(H.db, o.id, { ptax: ptaxV() }) : null;
    const av = W.avisosTributarios(H.db, o.eta || hoje());
    box.innerHTML = `<div class="g2"><div class="box"><div class="box-h"><h2>Modalidade e empresa</h2><button class="btn blue sm" id="msalv">Salvar</button></div><div class="box-b fields">
        <div class="f"><label class="lbl" for="mmod">Modalidade</label><select id="mmod"><option value="">— definir —</option>${W.MODALIDADES.map(([k, l]) => `<option value="${k}" ${o.modalidade === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="f"><label class="lbl" for="memp">Importadora</label><select id="memp">${[['WindGate', 'SF Trading (AL)'], ['JeT', 'JeT Import (ES)']].map(([k, l]) => `<option value="${k}" ${(o.empresa || 'WindGate') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="f"><span class="lbl">Contrato</span><span class="ro">${W.contratoDaOp(H.db, o) ? pill('registrado', COR.ok) : ['conta e ordem', 'encomenda'].includes(o.modalidade) ? pill('falta', COR.vencido) : '—'}</span></div>
        ${av.length ? `<p class="note w4">${av.map(esc).join(' ')}</p>` : ''}</div></div>
      ${c ? `<div class="box"><div class="box-h"><h2>Custo e dólar</h2><button class="btn sm" id="vcust">Ver custeio</button></div><div class="box-b"><div class="kpis" style="grid-template-columns:repeat(2,minmax(0,1fr))">${kpi('Margem projetada', pct(c.margemProjetada), 'prevista ' + pct(c.margemPrevista), c.margemProjetada != null && c.margemProjetada < 0.10 ? 'neg' : '')}${kpi('Desvio do custo', pct(c.desvio), W.fmtBRL(c.projetado) + ' projetado', c.desvio > 0.05 ? 'neg' : '')}${kpi('US$ sem câmbio', usd(c.usdAberto), c.taxaPrevista ? 'prevista ' + n4(c.taxaPrevista) : '')}${kpi('PTAX hoje', n4(ptaxV()), c.impactoAberto ? (c.impactoAberto > 0 ? '+' : '') + W.fmtBRL(c.impactoAberto) + ' no custo' : '', c.impactoAberto > 0 ? 'neg' : '')}</div></div></div>` : ''}</div>
      <div class="box"><div class="box-h"><h2>Marcos: planejado × real</h2><button class="btn blue sm" id="psalv">Salvar plano</button></div><div class="tw"><table><thead><tr><th>Etapa</th><th>Planejado</th><th>Real</th><th class="num">Desvio</th><th>Motivo do desvio</th></tr></thead><tbody>
        ${ms.map(x => `<tr><td>${esc(x.l)}</td><td><input type="date" class="inp" data-pl="${x.k}" value="${esc(x.plan || '')}"></td><td class="mono">${x.real ? W.dataBR(x.real) : x.passou ? '<span class="note">sem registro</span>' : '—'}</td><td class="num" style="color:${x.atraso > 0 ? COR.vencido : 'inherit'}">${x.atraso == null ? '—' : (x.atraso > 0 ? '+' : '') + x.atraso + ' d'}</td><td><input class="inp" data-mo="${x.k}" value="${esc(x.motivo)}" placeholder="${x.atraso > 0 ? 'por que atrasou?' : ''}"></td></tr>`).join('')}</tbody></table></div></div>
      <div class="box"><div class="box-h"><h2>Contêineres e free time</h2><span class="btns"><button class="btn sm" id="trk">Ligar tracking (ShipsGo)</button>${H.pode('docs.revisar') || H.pode('fin.ver') ? '<button class="btn sm" id="iadoc">Conferir documentos com IA</button>' : ''}</span></div>
        ${cont.length ? `<div class="tw"><table><thead><tr><th>Contêiner</th><th>Descarga</th><th>Limite</th><th>Situação</th><th></th></tr></thead><tbody>${cont.map((k, i) => { const r = W.relogioConteiner(H.db, k, hoje()), [t, cor] = ST_CONT[r.status]; return `<tr><td class="mono">${esc(k.numero)}</td><td class="mono">${W.dataBR(k.descarga)}</td><td class="mono">${W.dataBR(r.limite)}</td><td>${pill(t + (r.status === 'ok' ? ` · ${r.restantes} d` : r.excedidos ? ` · ${r.excedidos} d` : ''), cor)}</td><td class="num"><button class="btn ghost sm" data-ec="${i}">Atualizar</button></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">Cadastre os contêineres na aba Logística.</p>'}
        <div id="iares"></div></div>
      ${H.nfeBlocoOp ? H.nfeBlocoOp(o) : ''}`;
    if (H.nfeLigarBloco) H.nfeLigarBloco(box);
    box.querySelector('#msalv').onclick = () => { const oa = opById(o.id); oa.modalidade = val(box, '#mmod'); oa.empresa = val(box, '#memp'); H.salvar(); H.toast('Salvo'); H.render(); };
    box.querySelector('#psalv').onclick = () => { const oa = opById(o.id); const pl = {}, mo = {}; box.querySelectorAll('[data-pl]').forEach(i => { if (i.value) pl[i.dataset.pl] = i.value; }); box.querySelectorAll('[data-mo]').forEach(i => { if (i.value.trim()) mo[i.dataset.mo] = i.value.trim(); }); oa.plano = pl; oa.planoMotivos = mo; H.salvar(); H.toast('Plano salvo'); H.render(); };
    const vc = box.querySelector('#vcust'); if (vc) vc.onclick = () => H.ir('custeio', o.id);
    box.querySelectorAll('[data-ec]').forEach(b => b.onclick = () => editarConteiner(o.id, +b.dataset.ec));
    box.querySelector('#trk').onclick = async () => { try { const r = await H.api('/api/tracking/criar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: o.id }) }); const j = await r.json(); H.toast(esc(j.success ? `Tracking ligado: ${j.rastreios.filter(x => !x.erro).length} de ${j.rastreios.length}` : j.message)); } catch (e) { H.toast('Não consegui ligar o tracking.'); } };
    const ia = box.querySelector('#iadoc'); if (ia) ia.onclick = async () => {
      const alvo = box.querySelector('#iares'); alvo.innerHTML = '<p class="note box-b">Lendo invoice, packing list e BL…</p>';
      try { const r = await H.api('/api/ia/conferir-docs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: o.id }) }); const j = await r.json();
        if (!j.success) { alvo.innerHTML = `<p class="banner">${esc(j.message)}</p>`; return; }
        alvo.innerHTML = `<div class="box-b"><p><b>${j.lidos} documento(s) lido(s).</b> ${j.divergencias.length ? j.divergencias.length + ' divergência(s):' : 'Nenhuma divergência entre os documentos.'}</p>${j.divergencias.map(d => `<div class="row"><div>${pill(d.gravidade || 'media', d.gravidade === 'alta' ? COR.vencido : COR.atencao)} <b>${esc(d.campo)}</b>: ${esc((d.valores || []).join(' × '))}<br><small class="note">${esc((d.entre || []).join(' × '))} · ${esc(d.explicacao || '')}</small></div></div>`).join('')}${(j.alertas || []).map(a => `<p class="note">${esc(a)}</p>`).join('')}<p class="note">A IA aponta; aprovar ou rejeitar continua com a dupla conferência.</p></div>`;
      } catch (e) { alvo.innerHTML = '<p class="banner">Não consegui conferir agora.</p>'; }
    };
  };
  /* ---------- Cláusula cambial do contrato, na ficha (aba Comex) ---------- */
  const fichaComexBase = H.fichaComex;
  H.fichaComex = function (box, o) {
    fichaComexBase(box, o);
    if (!H.pode('fin.ver')) return;
    const dr = document.createElement('div'); box.appendChild(dr);
    blocoRegraEvento(dr, o);
    const da = document.createElement('div'); box.appendChild(da);
    blocoAditivos(da, o);
    /* A ficha mostra só a regra nova. O modelo antigo (repasse %, faixa ±1%) fica guardado e recolhido, só para consulta
       e para as remessas do custo interno: nenhum valor dele muda. */
    if (!(opById(o.id) || o).clausulaCambial) return;
    const det = document.createElement('details'); det.className = 'box'; det.innerHTML = '<summary class="box-h" style="cursor:pointer"><h2 style="display:inline">Modelo antigo da cláusula (repasse %)</h2> <span class="note">guardado, só consulta · remessas do custo interno</span></summary>';
    const div = document.createElement('div'); det.appendChild(div); box.appendChild(det);
    blocoClausula(div, o);
  };

  /* ---------- Reajuste cambial · padrão da casa (por evento), na ficha ----------
     Faixa, tabela por evento e quantidade; os eventos saem das parcelas recebidas e do registro da DI.
     O cálculo fica aguardando o Samir; só a aprovação grava na parcela seguinte. */
  const ptaxDias = {};
  H.ptaxDosDias = async function (datas) {
    for (const d of datas) {
      if (!d || ptaxDias[d]) continue;
      try { const j = await (await H.api('/api/cambio/ptax/' + d)).json(); if (j.success && j.ptax) ptaxDias[d] = j.ptax.venda; } catch (e) { /* tenta de novo depois */ }
    }
    return ptaxDias;
  };
  const SIT_EVENTO = { 'aguardando-gatilho': ['aguardando', COR.cinza], 'aguardando-ptax': ['aguardando a PTAX', COR.cinza], 'dentro-da-faixa': ['dentro da faixa: sem reajuste', COR.ok], 'aguardando-samir': ['aguardando o Samir', COR.atencao], aprovado: ['aprovado', COR.ok], recusado: ['recusado', COR.vencido] };
  /* Apuração cambial: PDF + texto de e-mail. Nada sai sozinho para o cliente: quem envia é o Samir, depois de conferir. */
  H.apuracaoModal = function (opId, k, px, adId) {
    const o0 = opById(opId), a = adId && o0 ? W.aditivosDaOp(o0).find(x => x.id === adId) : null, o = a ? W.vistaDoAditivo(o0, a) : o0;
    const ap = o ? W.apuracaoCambial(H.db, o, k, px || {}) : { ok: false, msg: 'Operação não encontrada.' };
    if (ap.ok && a) { ap.evento = a.rotulo + ' · ' + ap.evento; ap.assunto = ap.op + ' · ' + a.rotulo + ' · apuração cambial'; ap.texto = ap.texto.replace('da operação ' + ap.op, 'da operação ' + ap.op + ' (' + a.rotulo + ')'); }
    if (!ap.ok) return H.toast(esc(ap.msg));
    const m = H.modal('Apuração cambial · ' + esc(ap.op), `<div class="tw"><table class="mini"><tbody>${ap.linhas.map(([a, b]) => `<tr><td class="note">${esc(a)}</td><td class="num"><b>${esc(b)}</b></td></tr>`).join('')}</tbody></table></div>
      ${ap.status === 'aguardando-samir' ? '<div class="banner" style="margin-top:8px">Reajuste ainda aguardando o Samir: aprove antes de enviar ao cliente.</div>' : ''}
      <div class="f" style="margin-top:10px"><label class="lbl" for="apas">Assunto</label><input id="apas" value="${esc(ap.assunto)}"></div>
      <div class="f" style="margin-top:6px"><label class="lbl" for="aptx">Texto para o e-mail</label><textarea id="aptx" rows="12" style="width:100%">${esc(ap.texto)}</textarea></div>
      <p class="note" style="margin-top:6px">Só a PTAX oficial do Banco Central. Nada vai ao cliente sem a aprovação do Samir.</p>`,
      '<button class="btn" data-x>Fechar</button><button class="btn" id="apcp">Copiar texto</button><button class="btn pri" id="appdf">Baixar PDF</button>');
    m.querySelector('#apcp').onclick = async () => { try { await navigator.clipboard.writeText(m.querySelector('#apas').value + String.fromCharCode(10, 10) + m.querySelector('#aptx').value); H.toast('Texto copiado.'); } catch (e) { m.querySelector('#aptx').select(); H.toast('Selecione e copie o texto.'); } };
    m.querySelector('#appdf').onclick = async () => { try { await H.pdfApuracao(ap); } catch (e) { H.toast('Não consegui gerar o PDF.'); } };
  };
  /* ---------- Aditivos da operação (mesmo cliente, mesmos contêineres) ---------- */
  H.aditivoModal = function (opId, pre) {
    const o = opById(opId); if (!o) return H.toast('Operação não encontrada.');
    if (!H.pode('fin.lancar')) return H.toast('Só quem lança no Financeiro cria aditivo.');
    const p = pre || {}, base = W.regraDaOp(o), sug = W.regraDoPadrao(H.db, (base && base.referencia) || W.referenciaDaCotacao(H.db, o), p.quantidade);
    const dec = v => (v ? String(v).replace('.', ',') : ''), num = t => { t = String(t || '').trim(); return /,/.test(t) ? +t.replace(/\./g, '').replace(',', '.') || 0 : +t || 0; };
    const linha = (v, d) => `<tr><td><input class="inp" data-adv inputmode="decimal" value="${v ? String(v).replace('.', ',') : ''}" style="width:130px;text-align:right"></td><td><input class="inp" data-add type="date" value="${d || ''}"></td></tr>`;
    const m = H.modal(`Aditivo na ${esc(o.id)} · ${esc(o.cliente || '')}`, `<p class="note">Mesmo cliente e mesmos contêineres. Entra no desembolso como bloco separado; a cobertura olha a operação inteira.</p>
      <div class="fields" style="margin-top:8px"><div class="f"><label class="lbl" for="adq">Quantidade (un.)</label><input id="adq" inputmode="decimal" value="${p.quantidade || ''}"></div>
        <div class="f"><label class="lbl" for="adp">Preço do aditivo (R$)</label><input id="adp" inputmode="decimal" value="${p.preco ? String(p.preco).replace('.', ',') : ''}"></div>
        <div class="f w4"><label class="lbl" for="ado">Observação</label><input id="ado" value=""></div></div>
      <h3 class="h3" style="margin-top:10px">Parcelas</h3><div class="tw"><table class="mini"><thead><tr><th>Valor (R$)</th><th>Vencimento</th></tr></thead><tbody id="adps">${linha('', '')}${linha('', '')}</tbody></table></div>
      <button class="btn sm" id="adpl" style="margin-top:6px">+ Parcela</button>
      <h3 class="h3" style="margin-top:10px">Regra de câmbio do aditivo</h3>
      <div class="fields"><div class="f"><label class="lbl" for="adrr">Dólar de referência</label><input id="adrr" inputmode="decimal" value="${dec(sug.referencia)}"></div>
        <div class="f"><label class="lbl" for="adrp">Piso</label><input id="adrp" inputmode="decimal" value="${dec(sug.piso)}"></div>
        <div class="f"><label class="lbl" for="adrt">Teto</label><input id="adrt" inputmode="decimal" value="${dec(sug.teto)}"></div></div>
      <p class="note" style="margin-top:4px">Tabela por evento: ${sug.eventos.map(e => `${esc(e.rotulo)} ${dec(e.alta)}/${dec(e.queda)}`).join(' · ')} (padrão da casa; edite depois no bloco do aditivo).</p>`,
      '<button class="btn" data-x>Cancelar</button><button class="btn pri" id="adok">Criar aditivo</button>');
    m.querySelector('#adpl').onclick = () => m.querySelector('#adps').insertAdjacentHTML('beforeend', linha('', ''));
    m.querySelector('#adok').onclick = () => {
      const q = num(m.querySelector('#adq').value), regra = Object.assign({}, sug, { referencia: num(m.querySelector('#adrr').value), piso: num(m.querySelector('#adrp').value), teto: num(m.querySelector('#adrt').value), quantidade: q });
      const vs = [...m.querySelectorAll('[data-adv]')], ds = [...m.querySelectorAll('[data-add]')];
      const parcelas = vs.map((v, i) => ({ valor: num(v.value), vencimento: ds[i].value })).filter(x => x.valor || x.vencimento);
      const oa = opById(opId), r = W.criarAditivo(H.db, oa, { quantidade: q, preco: num(m.querySelector('#adp').value), parcelas, obs: m.querySelector('#ado').value, regraCambial: regra, quoteId: p.quoteId || '' }, H.nomeUsuario(H.userKey));
      if (!r.ok) return H.toast(esc(r.msg));
      H.salvar(); H.fecharModal(); H.toast(`<b>${esc(r.aditivo.rotulo)}</b> criado: ${r.lancamentos.length} parcela(s) prevista(s) no Financeiro.`); H.render();
    };
  };
  async function blocoAditivos(div, o0) {
    const o = opById(o0.id) || o0, ads = W.aditivosDaOp(o), edita = H.pode('fin.lancar'), aprova = H.pode('fin.autorizar');
    if (!ads.length && !edita) { div.innerHTML = ''; return; }
    const datas = [...new Set(ads.flatMap(a => W.eventosDaOp(H.db, W.vistaDoAditivo(o, a), {}).map(e => e.dataRef)).filter(d => d && d <= W.hojeISO()))];
    const px = datas.length ? await H.ptaxDosDias(datas) : {};
    if (!div.isConnected) return;
    let gravou = 0; ads.forEach(a => { gravou += W.noAditivo(o, a.id, v => W.registrarDentroDaFaixa(H.db, v, px)); }); if (gravou) H.salvar();
    const n4b = v => (+v || 0).toFixed(4).replace('.', ',');
    div.innerHTML = `<div class="box"><div class="box-h"><h2>Aditivos</h2><span class="note">${ads.length ? ads.length + ' aditivo(s) · cobertura pela operação inteira' : 'mesmo cliente, mesmos contêineres'}</span></div><div class="box-b">
      ${ads.map(a => { const v = W.vistaDoAditivo(o, a), r = W.regraDaOp(a), falta = r ? W.conferirRegra(r) : ['Regra não cadastrada.'], evs = W.eventosDaOp(H.db, v, px, ptaxV());
        const ps = W.parcelasDoCliente(H.db, o.id, a.id);
        return `<div style="margin-bottom:12px"><h3 class="h3">${esc(a.rotulo)} · ${(+a.quantidade).toLocaleString('pt-BR')} un. · ${W.fmtBRL(a.preco)}</h3>${a.obs ? `<p class="note">${esc(a.obs)}</p>` : ''}
          <div class="tw"><table class="mini"><tbody>${ps.map(l => `<tr><td>${esc(l.descCliente || l.desc)}</td><td>${W.dataBR(W.vencDe(l))}</td><td class="num">${W.fmtBRL(l.valor)}</td><td>${W.realizado(l) ? pill('recebido', COR.ok) : pill('previsto', COR.cinza)}</td></tr>`).join('')}</tbody></table></div>
          <p class="note" style="margin-top:4px">Regra: ${r ? `faixa ${n4b(r.piso)} a ${n4b(r.teto)} · ${(+r.quantidade).toLocaleString('pt-BR')} un.` : '—'}${falta.length ? ` · <span style="color:#b45309">${esc(falta[0])}</span>` : ''}</p>
          ${evs.length ? `<div class="tw"><table class="mini"><tbody>${evs.map(e => { const sit = SIT_EVENTO[e.status] || ['—', COR.cinza]; return `<tr><td>${esc(e.rotulo)}</td><td>${pill(sit[0], sit[1])}<br><small class="note">${esc(e.calculo ? 'PTAX ' + n4b(e.calculo.ptax) + ' (' + W.dataBR(e.dataRef) + ')' : e.motivo || '')}</small></td>
            <td class="num">${e.calculo ? W.fmtBRL(e.calculo.valor) : '—'}</td><td style="white-space:nowrap">${['aguardando-samir', 'aprovado', 'dentro-da-faixa'].includes(e.status) ? `<button class="btn ghost sm" data-adap="${esc(a.id)}|${esc(e.k)}">Apuração</button> ` : ''}${e.status === 'aguardando-samir' && aprova ? `<button class="btn pri sm" data-adok="${esc(a.id)}|${esc(e.k)}">Aprovar</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
          ${edita ? `<button class="btn ghost sm" data-adrg="${esc(a.id)}" style="margin-top:6px">Editar regra do aditivo</button>` : ''}</div>`; }).join('')}
      ${edita ? '<button class="btn sm" id="adnovo">+ Aditivo</button>' : ''}</div></div>`;
    const nv = div.querySelector('#adnovo'); if (nv) nv.onclick = () => H.aditivoModal(o.id);
    div.querySelectorAll('[data-adap]').forEach(b => b.onclick = () => { const [ad, k] = b.dataset.adap.split('|'); H.apuracaoModal(o.id, k, px, ad); });
    div.querySelectorAll('[data-adok]').forEach(b => b.onclick = () => {
      const [ad, k] = b.dataset.adok.split('|'), oa = opById(o.id), por = H.nomeUsuario(H.userKey);
      let res = W.noAditivo(oa, ad, v => W.aprovarReajusteEvento(H.db, v, k, px, por));
      if (!res.ok && res.conflito && confirm(`A parcela já tem um reajuste gravado antes (${res.conflito.obs}: ${W.fmtBRL(res.conflito.valor)}).\n\nSubstituir? O anterior fica no histórico da parcela.`)) res = W.noAditivo(oa, ad, v => W.aprovarReajusteEvento(H.db, v, k, px, por, null, { substituir: true }));
      if (!res.ok) return H.toast(esc(res.msg));
      H.salvar(); H.toast(`Reajuste do aditivo aprovado: ${W.fmtBRL(res.calculo.valor)}.`); blocoAditivos(div, oa);
    });
    div.querySelectorAll('[data-adrg]').forEach(b => b.onclick = () => {
      const oa = opById(o.id), a = W.aditivosDaOp(oa).find(x => x.id === b.dataset.adrg), r = W.normalizarRegra(a.regraCambial || {}), dec = v => (v ? String(v).replace('.', ',') : '');
      const num = t => { t = String(t || '').trim(); return /,/.test(t) ? +t.replace(/\./g, '').replace(',', '.') || 0 : +t || 0; };
      const m = H.modal('Regra de câmbio · ' + esc(a.rotulo), `<div class="fields"><div class="f"><label class="lbl" for="arr">Dólar de referência</label><input id="arr" inputmode="decimal" value="${dec(r.referencia)}"></div>
        <div class="f"><label class="lbl" for="arp">Piso</label><input id="arp" inputmode="decimal" value="${dec(r.piso)}"></div><div class="f"><label class="lbl" for="art">Teto</label><input id="art" inputmode="decimal" value="${dec(r.teto)}"></div>
        <div class="f"><label class="lbl" for="arq">Quantidade</label><input id="arq" inputmode="decimal" value="${r.quantidade || ''}"></div></div>
        <div class="tw" style="margin-top:8px"><table class="mini"><thead><tr><th>Evento</th><th class="num">Alta</th><th class="num">Queda</th></tr></thead><tbody>${r.eventos.map((e, i) => `<tr><td>${esc(e.rotulo)}</td><td class="num"><input class="inp" data-ara="${i}" value="${dec(e.alta)}" style="width:70px;text-align:right"></td><td class="num"><input class="inp" data-arq="${i}" value="${dec(e.queda)}" style="width:70px;text-align:right"></td></tr>`).join('')}</tbody></table></div>`,
        '<button class="btn" data-x>Cancelar</button><button class="btn pri" id="arok">Salvar regra</button>');
      m.querySelector('#arok').onclick = () => {
        const nova = Object.assign({}, r, { referencia: num(m.querySelector('#arr').value), piso: num(m.querySelector('#arp').value), teto: num(m.querySelector('#art').value), quantidade: num(m.querySelector('#arq').value),
          eventos: r.eventos.map((e, i) => Object.assign({}, e, { alta: num(m.querySelector(`[data-ara="${i}"]`).value), queda: num(m.querySelector(`[data-arq="${i}"]`).value) })) });
        W.salvarRegraOp(a, nova, H.nomeUsuario(H.userKey)); H.salvar(); H.fecharModal(); H.toast('Regra do aditivo salva.'); blocoAditivos(div, oa);
      };
    });
  }
  async function blocoRegraEvento(div, o0) {
    const o = opById(o0.id) || o0, r = W.regraDaOp(o), x = r || W.regraDoPadrao(H.db, W.referenciaDaCotacao(H.db, o)), edita = H.pode('fin.lancar'), aprova = H.pode('fin.autorizar');
    const est = W.estruturaDaOp(H.db, o), fav = W.favorecidoDe(H.db, est);
    const faltas = r ? W.conferirRegra(r) : ['Regra não cadastrada.'], hist = (x.hist || []).slice(-1)[0], dec = v => (v ? String(v).replace('.', ',') : '');
    const pre = W.eventosDaOp(H.db, o, {}, ptaxV());
    const px = r && !x.naoSeAplica ? await H.ptaxDosDias([...new Set(pre.map(e => e.dataRef).filter(d => d && d <= W.hojeISO()))]) : {};
    if (!div.isConnected) return;   // saiu da tela enquanto buscava a PTAX
    if (r && W.registrarDentroDaFaixa(H.db, o, px)) H.salvar();
    const evs = W.eventosDaOp(H.db, o, px, ptaxV());
    div.innerHTML = `<div class="box"><div class="box-h"><h2>Reajuste cambial · padrão da casa</h2><span class="note">${!r ? 'não cadastrada: sugestão do padrão da casa, confira e salve' : x.naoSeAplica ? 'não se aplica a esta operação' : faltas.length ? 'regra incompleta' : 'regra completa'}${hist ? ` · editada por ${esc(hist.por)} em ${W.dataBR(String(hist.em).slice(0, 10))}` : ''}</span></div><div class="box-b">
      <p class="note" style="margin-bottom:8px">Dentro da faixa, a parcela não muda. Fora dela, só o que exceder o limite, proporcional, pelo valor por unidade a cada R$ 0,10 de cada evento. Remessas: PTAX do dia útil seguinte ao crédito da parcela. DI: PTAX do dia do registro. A parcela final não tem ajuste.</p>
      ${faltas.length && r && !x.naoSeAplica ? `<div class="banner" style="margin-bottom:8px">${esc(faltas.join(' '))}</div>` : ''}
      <div class="fields">
        <div class="f"><label class="lbl" for="rgref">Dólar de referência</label><input id="rgref" inputmode="decimal" value="${dec(x.referencia)}"></div>
        <div class="f"><label class="lbl" for="rgpiso">Faixa: piso (PTAX)</label><input id="rgpiso" inputmode="decimal" value="${dec(x.piso)}"></div>
        <div class="f"><label class="lbl" for="rgteto">Faixa: teto (PTAX)</label><input id="rgteto" inputmode="decimal" value="${dec(x.teto)}"></div>
        <div class="f"><label class="lbl" for="rgqtd">Quantidade (unidades)</label><input id="rgqtd" inputmode="decimal" value="${x.quantidade || ''}"></div>
        <div class="f"><span class="lbl">Favorecido (pelo tipo: ${est === 'jt' ? 'triangular' : 'direta'})</span><div style="padding:6px 0">${fav.razao ? `<b>${esc(fav.razao)}</b>${fav.cnpj ? ` · ${esc(fav.cnpj)}` : ''}${fav.banco || fav.pix ? '' : ' <span style="color:#b45309">· sem conta/PIX</span>'}` : `<span style="color:#b91c1c">${esc(W.ESTRUTURAS[est] ? W.ESTRUTURAS[est].nome : est)}: dados de pagamento pendentes em Contratos › Dados das contratadas</span>`}</div></div>
        <div class="w4"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="rgnsa" ${x.naoSeAplica ? 'checked' : ''}> Não se aplica a esta operação (sem reajuste cambial)</label></div></div>
      <div class="tw" style="margin-top:8px"><table><thead><tr><th>Evento</th><th>PTAX de</th><th class="num">Alta (R$/un. a cada 0,10)</th><th class="num">Queda (R$/un. a cada 0,10)</th><th>Reajusta a</th><th>Situação</th><th class="num">Reajuste</th><th></th></tr></thead><tbody id="rgev">
      ${x.eventos.map((v, i) => { const e = evs.find(y => y.k === v.k) || {}, sit = SIT_EVENTO[e.status] || ['—', COR.cinza], c = e.calculo || e.estimativa;
        const det = e.calculo && !e.calculo.dentro ? `PTAX ${n4(e.calculo.ptax)} (${W.dataBR(e.dataRef)}) − ${e.calculo.sentido === 'alta' ? 'teto' : 'piso'} ${n4(e.calculo.limite)} = ${n4(e.calculo.excedente)} ÷ 0,10 × ${W.fmtBRL(e.calculo.porUnidade)} × ${e.calculo.quantidade}`
          : e.calculo ? `PTAX ${n4(e.calculo.ptax)} (${W.dataBR(e.dataRef)})` : e.motivo || '';
        return `<tr data-i="${i}"><td><input class="inp" data-rg="rotulo" value="${esc(v.rotulo)}" style="width:190px"></td>
          <td><select class="inp" data-rg="gatilho">${W.GATILHOS_EVENTO.map(([k, l]) => `<option value="${k}" ${v.gatilho === k ? 'selected' : ''}>${k === 'parcela' ? 'crédito da' : esc(l)}</option>`).join('')}</select>${v.gatilho === 'parcela' ? ` <select class="inp" data-rg="parcelaGatilho">${[1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${v.parcelaGatilho === n ? 'selected' : ''}>${n}ª parcela</option>`).join('')}</select>` : ''}</td>
          <td class="num"><input class="inp" data-rg="alta" inputmode="decimal" value="${dec(v.alta)}" style="width:80px;text-align:right"></td><td class="num"><input class="inp" data-rg="queda" inputmode="decimal" value="${dec(v.queda)}" style="width:80px;text-align:right"></td>
          <td><select class="inp" data-rg="parcelaAlvo">${[2, 3, 4, 5, 6, 7].map(n => `<option value="${n}" ${v.parcelaAlvo === n ? 'selected' : ''}>${n}ª parcela</option>`).join('')}</select></td>
          <td>${pill(sit[0], sit[1])}<br><small class="note">${esc(det)}</small>${e.status === 'aguardando-gatilho' && e.estimativa && !e.estimativa.dentro ? `<br><small class="note">estimativa pela PTAX de hoje: ${W.fmtBRL(e.estimativa.valor)}</small>` : ''}</td>
          <td class="num">${e.calculo ? `<b>${W.fmtBRL(e.calculo.valor)}</b>${e.novoValor != null && e.status === 'aguardando-samir' ? `<br><small class="note">parcela ${W.fmtBRL(e.alvo.valor)} → ${W.fmtBRL(e.novoValor)}</small>` : ''}${e.conflito && e.status === 'aguardando-samir' ? `<br><small style="color:#b45309">⚠ já tem reajuste gravado (${esc(e.conflito.obs)}: ${W.fmtBRL(e.conflito.valor)}); substituindo, fica ${W.fmtBRL(e.novoValorSubstituindo)}</small>` : ''}` : '—'}</td>
          <td style="white-space:nowrap">${['aguardando-samir', 'aprovado', 'dentro-da-faixa'].includes(e.status) ? `<button class="btn ghost sm" data-rgap="${esc(v.k)}" title="Gerar apuração cambial (PDF + e-mail)">Apuração</button> ` : ''}${e.status === 'aguardando-samir' && aprova ? `<button class="btn pri sm" data-rgok="${esc(v.k)}">Aprovar</button> <button class="btn ghost sm" data-rgno="${esc(v.k)}">Recusar</button>` : ''}${edita ? ` <button class="btn ghost sm" data-rgrm="${i}" title="Remover evento">✕</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
      ${edita ? '<div class="btns" style="margin-top:10px"><button class="btn sm" id="rgadd">+ Evento</button><button class="btn blue sm" id="rgsal">Salvar regra</button></div>' : ''}
      <p class="note" style="margin-top:8px">Ao cliente vai só a PTAX oficial do Banco Central: nunca o valor remetido, o contrato de câmbio, a DI ou custo interno.</p></div></div>`;
    const ler = () => ({ referencia: numIn(div, '#rgref'), piso: numIn(div, '#rgpiso'), teto: numIn(div, '#rgteto'), quantidade: numIn(div, '#rgqtd'), naoSeAplica: div.querySelector('#rgnsa').checked,
      eventos: [...div.querySelectorAll('#rgev tr[data-i]')].map(tr => { const g = k => { const el = tr.querySelector(`[data-rg="${k}"]`); return el ? el.value : ''; }, num = k => { const t = String(g(k)).trim(); return /,/.test(t) ? +t.replace(/\./g, '').replace(',', '.') || 0 : +t || 0; };
        const v0 = x.eventos[+tr.dataset.i] || {}; return { k: v0.k || 'e' + W.novoId().slice(-6), rotulo: g('rotulo').trim(), gatilho: g('gatilho'), parcelaGatilho: +g('parcelaGatilho') || v0.parcelaGatilho || 1, parcelaAlvo: +g('parcelaAlvo'), alta: num('alta'), queda: num('queda') }; }) });
    const regravar = nova => { const oa = opById(o.id); W.salvarRegraOp(oa, nova, H.nomeUsuario(H.userKey)); H.salvar(); blocoRegraEvento(div, oa); };
    div.querySelectorAll('[data-rgok]').forEach(b => b.onclick = () => {
      const oa = opById(o.id);
      let res = W.aprovarReajusteEvento(H.db, oa, b.dataset.rgok, px, H.nomeUsuario(H.userKey));
      if (!res.ok && res.conflito && confirm(`A parcela já tem um reajuste gravado antes (${res.conflito.obs}: ${W.fmtBRL(res.conflito.valor)}).\n\nSubstituir pelo reajuste deste evento? O anterior fica no histórico da parcela. Cancelar não muda nada.`))
        res = W.aprovarReajusteEvento(H.db, oa, b.dataset.rgok, px, H.nomeUsuario(H.userKey), null, { substituir: true });
      if (!res.ok) return H.toast(esc(res.msg));
      H.salvar(); H.toast(`Reajuste aprovado: ${W.fmtBRL(res.calculo.valor)} na parcela seguinte.`); blocoRegraEvento(div, oa);
    });
    div.querySelectorAll('[data-rgap]').forEach(b => b.onclick = () => H.apuracaoModal(o.id, b.dataset.rgap, px));
    div.querySelectorAll('[data-rgno]').forEach(b => b.onclick = () => {
      const motivo = prompt('Motivo da recusa (fica registrado):'); if (motivo == null) return;
      const oa = opById(o.id), res = W.recusarReajusteEvento(H.db, oa, b.dataset.rgno, motivo, H.nomeUsuario(H.userKey));
      if (!res.ok) return H.toast(esc(res.msg));
      H.salvar(); H.toast('Reajuste recusado: a parcela não muda.'); blocoRegraEvento(div, oa);
    });
    if (!edita) return;
    div.querySelector('#rgadd').onclick = () => { const a = ler(); a.eventos.push({ k: 'e' + W.novoId().slice(-6), rotulo: 'Novo evento', gatilho: 'parcela', parcelaGatilho: a.eventos.length + 1, parcelaAlvo: a.eventos.length + 2, alta: 0, queda: 0 }); regravar(a); };
    div.querySelectorAll('[data-rgrm]').forEach(b => b.onclick = () => { const a = ler(); a.eventos.splice(+b.dataset.rgrm, 1); regravar(a); });
    div.querySelectorAll('[data-rg="gatilho"]').forEach(s => s.onchange = () => regravar(ler()));
    div.querySelector('#rgsal').onclick = () => {
      const nova = ler(), e = W.conferirRegra(nova);
      regravar(nova); H.toast(e.length ? 'Regra salva, ainda incompleta: ' + esc(e[0]) : 'Regra de câmbio salva.');
    };
  }
  function blocoClausula(div, o0) {
    const o = opById(o0.id) || o0, salva = !!o.clausulaCambial, c = W.clausulaDaOp(H.db, o) || W.normalizarClausula({}), p = ptaxV(), rems = W.remessasDaOp(H.db, o.id, p), edita = H.pode('fin.lancar');
    const pct = v => (+v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    div.innerHTML = `<div class="box"><div class="box-h"><h2>Cláusula cambial do contrato</h2><span class="note">${salva ? 'cadastrada' : c.origem === 'proposta' ? 'sugerida pela proposta aprovada: confira e salve' : 'não cadastrada'}</span></div><div class="box-b">
      <div class="fields">
        <div class="f"><label class="lbl" for="kcr">PTAX de referência</label><input id="kcr" inputmode="decimal" value="${c.referencia || ''}"></div>
        <div class="f"><label class="lbl" for="kcmin">Faixa sem reajuste: mínimo</label><input id="kcmin" inputmode="decimal" value="${c.faixaMin || ''}"></div>
        <div class="f"><label class="lbl" for="kcmax">Faixa sem reajuste: máximo</label><input id="kcmax" inputmode="decimal" value="${c.faixaMax || ''}"></div>
        <div class="f"><label class="lbl" for="kcp">Ajuste desde</label><select id="kcp"><option value="referencia" ${c.partida === 'referencia' ? 'selected' : ''}>a referência</option><option value="borda" ${c.partida === 'borda' ? 'selected' : ''}>a borda da faixa</option></select></div>
        <div class="f"><label class="lbl" for="kca">Repasse da alta (%)</label><input id="kca" inputmode="decimal" value="${pct(c.repasseAlta)}"></div>
        <div class="f"><label class="lbl" for="kcq">Repasse da queda (%)</label><input id="kcq" inputmode="decimal" value="${pct(c.repasseQueda)}"></div>
        <div class="f"><label class="lbl" for="kcs">Spread do banco (%)</label><input id="kcs" inputmode="decimal" value="${pct(W.spreadDe(H.db, salva ? c : null))}"></div>
        <div class="f"><label class="lbl" for="kcref">Cláusula no contrato</label><input id="kcref" value="${esc(c.clausulaRef || '')}" placeholder="ex.: 3.4.2"></div>
        <div class="f"><label class="lbl" for="kcf">Favorecido</label><select id="kcf">${Object.entries(W.ESTRUTURAS).map(([k, e]) => `<option value="${k}" ${W.estruturaDaOp(H.db, o) === k ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select></div>
        <div class="w4"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="kc1" ${c.primeiraFixa ? 'checked' : ''}> 1ª parcela fixa</label></div></div>
      <h3 class="h3" style="margin-top:12px">Remessas à fábrica e onde cada reajuste entra</h3>
      <div class="tw"><table><thead><tr><th>Remessa</th><th class="num">US$</th><th>Parcela do cliente</th><th>Quando</th><th>Câmbio</th><th class="num">Custo</th><th></th></tr></thead><tbody id="kcrem">
      ${c.remessas.map((m, i) => { const r = rems.find(x => x.id === m.id); return `<tr data-i="${i}"><td><input class="inp" data-rk="rotulo" value="${esc(m.rotulo || '')}" style="width:130px"></td><td class="num"><input class="inp" data-rk="usd" inputmode="decimal" value="${m.usd || ''}" style="width:100px;text-align:right"></td>
        <td><select class="inp" data-rk="parcela">${[1, 2, 3].map(n => `<option value="${n}" ${m.parcela === n ? 'selected' : ''}>${n}ª</option>`).join('')}</select></td><td><select class="inp" data-rk="quando">${W.QUANDO.map(([k, l]) => `<option value="${k}" ${m.quando === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td>
        <td>${r ? (r.fechada ? pill('fechado · PTAX ' + (r.ptax ? n4(r.ptax) : '—'), COR.ok) : pill('aberto', COR.atencao)) : '<span class="note">—</span>'}</td><td class="num">${r && r.custo != null ? W.fmtBRL(r.custo) + (r.fechada ? '<br><small class="note">real</small>' : `<br><small class="note">PTAX ${n4(r.ptax)} + spread</small>`) : '—'}</td><td>${edita ? `<button class="btn ghost sm" data-rmrem="${i}">✕</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="7" class="empty">Nenhuma remessa.</td></tr>'}</tbody></table></div>
      ${edita ? '<div class="btns" style="margin-top:10px"><button class="btn sm" id="kcadd">+ Remessa</button><button class="btn blue sm" id="kcsal">Salvar cláusula</button></div>' : ''}
      <p class="note" style="margin-top:8px">O cliente é reajustado pela PTAX limpa, como diz o contrato. O spread entra só no nosso custo, até o câmbio ser registrado com o valor real pago.</p></div></div>`;
    if (!edita) return;
    const ler = () => ({ referencia: numIn(div, '#kcr'), faixaMin: numIn(div, '#kcmin'), faixaMax: numIn(div, '#kcmax'), partida: val(div, '#kcp'), repasseAlta: numIn(div, '#kca') / 100, repasseQueda: numIn(div, '#kcq') / 100, spread: numIn(div, '#kcs') / 100, primeiraFixa: div.querySelector('#kc1').checked, clausulaRef: val(div, '#kcref'),
      remessas: [...div.querySelectorAll('#kcrem tr[data-i]')].map(tr => { const g = k => tr.querySelector(`[data-rk="${k}"]`).value; const id = (c.remessas[+tr.dataset.i] || {}).id || 'r' + W.novoId().slice(-6); return { id, rotulo: g('rotulo').trim(), usd: +String(g('usd')).replace(/\./g, '').replace(',', '.') || 0, parcela: +g('parcela'), quando: g('quando') }; }) });
    div.querySelector('#kcadd').onclick = () => { const atual = ler(); atual.remessas.push({ id: 'r' + W.novoId().slice(-6), rotulo: '', usd: 0, parcela: 2, quando: 'cambio' }); const oa = opById(o.id); oa.clausulaCambial = atual; blocoClausula(div, oa); };
    div.querySelectorAll('[data-rmrem]').forEach(b => b.onclick = () => { const atual = ler(); atual.remessas.splice(+b.dataset.rmrem, 1); const oa = opById(o.id); oa.clausulaCambial = atual; blocoClausula(div, oa); });
    div.querySelector('#kcsal').onclick = () => {
      const nova = ler(), e = W.conferirClausula(nova); if (e.length) return H.toast(esc(e[0]));
      const oa = opById(o.id); oa.clausulaCambial = W.normalizarClausula(nova); oa.estruturaFiscal = val(div, '#kcf');
      H.salvar(); H.toast('Cláusula cambial salva.'); blocoClausula(div, oa);
    };
  }
})();
