/* Hub 2.0 — telas das melhorias de 2027: Carteira de clientes, Experiência do cliente,
   Radar Logcomex, Metas & Bônus e Qualidade dos dados. As contas estão em evolucao-regras.js. */
(function () {
  const H = window.HUB, W = H.W, esc = H.esc;
  const eu = () => H.nomeUsuario(H.userKey), hoje = () => W.hojeISO();
  const lista = v => (Array.isArray(v) ? v.filter(Boolean) : []);
  const pill = (t, c) => `<span class="pill ${c || ''}">${esc(t)}</span>`;
  const kpi = (l, v, d, c) => `<div class="kpi"><span class="lbl">${esc(l)}</span><span class="v">${v}</span><span class="d ${c || ''}">${esc(d || '')}</span></div>`;
  const cab = (t, s, b) => `<div class="head"><div><h1>${esc(t)}</h1><p class="sub">${esc(s)}</p></div>${b ? `<div class="btns">${b}</div>` : ''}</div>`;
  const vazio = t => `<p class="empty">${esc(t)}</p>`;
  const opById = id => (H.db.ops || []).find(o => o && o.id === id);
  const usd = v => 'US$ ' + (+v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  const garantir = k => { if (!Array.isArray(H.db[k])) H.db[k] = []; return H.db[k]; };

  /* ================= CARTEIRA DE CLIENTES ================= */
  let seg = 'ativo', buscaC = '';
  H.telas.carteira = function (el) {
    if (!H.pode('crm.ver')) { el.innerHTML = '<div class="banner">A carteira não faz parte do seu perfil.</div>'; return; }
    const k = W.carteira(H.db, hoje()), q = buscaC.trim().toLowerCase();
    const xs = k.clientes.filter(x => (q ? [x.c.empresa, x.c.nome, x.c.segmento].join(' ').toLowerCase().includes(q) : x.seg === seg)).sort((a, b) => b.importacoes - a.importacoes || String(b.contato).localeCompare(String(a.contato)));
    el.innerHTML = cab('Carteira de clientes', 'Quem importa, quem parou e quem ainda não fechou. Abra o cliente para ver como tratar.') + `
      <div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">${kpi('Ativos', k.cont.ativo, 'com importação em andamento')}${kpi('Já importaram', k.jaImportaram, `${k.recorrentes} com 2 ou mais`)}${kpi('Estudo sem importação', k.estudoSemImportar, 'para retomar', k.estudoSemImportar ? 'bad' : '')}${kpi('Em negociação', k.cont.negociando, 'com cotação ou proposta')}${kpi('Só contato', k.cont.contato, 'nunca fecharam')}${kpi('Fichas incompletas', k.fichasIncompletas, 'faltam dados', k.fichasIncompletas ? 'bad' : 'good')}</div>
      ${k.semCadastro.length ? `<p class="banner">Operação sem cliente cadastrado no CRM: ${k.semCadastro.map(esc).join(', ')}.</p>` : ''}
      <div class="box"><div class="filters"><div class="seg">${W.SEGMENTOS.map(([s, l]) => `<button data-s="${s}" class="${!q && seg === s ? 'on' : ''}">${esc(l)} · ${k.cont[s]}</button>`).join('')}</div><input type="search" id="cb" placeholder="Buscar cliente" value="${esc(buscaC)}"></div>
      ${xs.length ? `<div class="tw"><table><thead><tr><th>Cliente</th><th>Setor</th><th>Cidade</th><th class="num">Importações</th><th>Último contato</th><th>Como tratar</th><th>Falta na ficha</th></tr></thead><tbody>${xs.map(x => `<tr class="click" data-c="${esc(x.c._id)}"><td><b>${esc(W.nomeCliente(x.c))}</b>${x.recorrente ? ' ' + pill('recorrente', 'ok') : ''}</td><td>${esc(x.c.segmento || '')}</td><td>${esc([x.c.end && x.c.end.cidade, x.c.end && x.c.end.uf].filter(Boolean).join('/'))}</td><td class="num">${x.importacoes}</td><td>${x.contato ? W.dataBR(x.contato) : ''}</td><td>${esc(((x.c.perfil || {}).trato || '').slice(0, 90))}</td><td>${x.faltam.length ? `<span class="note">${esc(x.faltam.join(', '))}</span>` : pill('completa', 'ok')}</td></tr>`).join('')}</tbody></table></div>` : vazio('Nenhum cliente aqui.')}</div>`;
    el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { seg = b.dataset.s; buscaC = ''; H.render(); });
    el.querySelectorAll('[data-c]').forEach(r => r.onclick = () => fichaCliente(r.dataset.c));
    const i = el.querySelector('#cb'); i.oninput = () => { buscaC = i.value; clearTimeout(i._t); i._t = setTimeout(() => { H.render(); const n = document.querySelector('#cb'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); };
  };
  function fichaCliente(id) {
    const c = lista(H.db.crm).find(x => x._id === id); if (!c) return H.render();
    const r = W.resumoCliente(H.db, c, hoje()), p = c.perfil || {}, e = c.end || {};
    const m = H.modal(W.nomeCliente(c), `<p class="note">${r.importacoes} importação(ões)${r.ops.length ? ': ' + r.ops.map(o => esc(o.id)).join(', ') : ''}${r.contato ? ' · último contato ' + W.dataBR(r.contato) : ''}</p>
      <div class="fields">${W.PERFIL_CAMPOS.map(([k, l]) => `<div class="f w2"><label class="lbl" for="pf-${k}">${esc(l)}</label><textarea id="pf-${k}" rows="2" maxlength="600">${esc(p[k] || '')}</textarea></div>`).join('')}
      <div class="f"><label class="lbl" for="pf-seg">Setor</label><input id="pf-seg" value="${esc(c.segmento || '')}"></div><div class="f"><label class="lbl" for="pf-cid">Cidade</label><input id="pf-cid" value="${esc(e.cidade || '')}"></div><div class="f"><label class="lbl" for="pf-uf">UF</label><input id="pf-uf" maxlength="2" value="${esc(e.uf || '')}"></div>
      <div class="f"><label class="lbl" for="pf-or">Como chegou</label><select id="pf-or"><option value="">Escolher</option>${W.CRM_ORIGENS.map(o => `<option ${c.origem === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div></div>${p.em ? `<p class="note">Atualizado por ${esc(p.por || '')} em ${W.dataBR(p.em)}</p>` : ''}`,
      '<button class="btn" data-x>Fechar</button><button class="btn blue" id="pfok">Salvar ficha</button>');
    m.querySelector('.modal').classList.add('larga');
    m.querySelector('#pfok').onclick = () => {
      const v = s => m.querySelector(s).value.trim(), a = lista(H.db.crm).find(x => x._id === id); if (!a) return;
      const np = Object.assign({}, a.perfil); W.PERFIL_CAMPOS.forEach(([k]) => { np[k] = v('#pf-' + k); });
      a.perfil = Object.assign(np, { por: eu(), em: new Date().toISOString() }); a.segmento = v('#pf-seg'); a.origem = v('#pf-or'); a.end = Object.assign({}, a.end, { cidade: v('#pf-cid'), uf: v('#pf-uf').toUpperCase() });
      H.salvar(); H.fecharModal(); H.toast('Ficha salva'); H.render();
    };
  }
  H.fichaPerfilCliente = fichaCliente;

  /* ================= EXPERIÊNCIA DO CLIENTE ================= */
  H.telas.experiencia = function (el) {
    const sn = W.semNoticia(H.db, hoje()), av = W.painelAvaliacoes(H.db), frio = sn.filter(x => x.dias == null || x.dias > W.LIMITE_SEM_NOTICIA);
    const pend = lista(H.db.ops).flatMap(o => lista(o.portalEventos).filter(e => e.de === 'cliente').map(e => Object.assign({ op: o.id, cliente: o.cliente }, e))).sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 8);
    el.innerHTML = cab('Experiência do cliente', `Ninguém passa de ${W.LIMITE_SEM_NOTICIA} dias sem notícia, do contrato à entrega.`) + `
      <div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">${kpi('Sem notícia', frio.length, `há mais de ${W.LIMITE_SEM_NOTICIA} dias`, frio.length ? 'bad' : 'good')}${kpi('Nota média interna', av.media == null ? '—' : av.media, `${av.avaliacoes.length} avaliação(ões)`)}${kpi('Entregues sem avaliação', av.aguardando.length, 'enviar o link', av.aguardando.length ? 'bad' : 'good')}</div>
      <div class="box"><div class="box-h"><h2>Operações e última notícia</h2></div>${sn.length ? `<div class="tw"><table><thead><tr><th>Operação</th><th>Cliente</th><th>Etapa</th><th>Última notícia</th><th></th></tr></thead><tbody>${sn.map(x => `<tr><td class="mono"><b>${esc(x.op)}</b></td><td>${esc(x.cliente)}</td><td>${esc(x.etapa)}</td><td>${x.dias == null ? pill('sem registro', 'crit') : pill(x.dias === 0 ? 'hoje' : `há ${x.dias} dia(s)`, x.dias > W.LIMITE_SEM_NOTICIA ? 'crit' : 'ok')}</td><td><div class="btns"><button class="btn sm blue" data-nov="${esc(x.op)}">Dar notícia</button><button class="btn sm" data-link="${esc(x.op)}">Link do cliente</button></div></td></tr>`).join('')}</tbody></table></div>` : vazio('Nenhuma operação em andamento.')}</div>
      <div class="g2"><div class="box"><div class="box-h"><h2>Avaliações</h2><span class="note">nota só para a equipe</span></div>${av.avaliacoes.length ? `<div class="tw"><table><thead><tr><th>Operação</th><th class="num">Nota</th><th>Situação</th><th>O que melhorar</th></tr></thead><tbody>${av.avaliacoes.map(a => `<tr><td><b>${esc(a.op)}</b><br><small class="note">${esc(a.cliente)}</small></td><td class="num"><b>${a.nota}</b></td><td>${pill(a.faixa, a.faixa === 'recuperar' ? 'crit' : a.faixa === 'encantado' ? 'ok' : 'info')}</td><td>${esc(a.melhorar || a.criticos.map(k => W.AVALIACAO.find(q => q.k === k).p).join(' '))}</td></tr>`).join('')}</tbody></table></div>` : vazio('Ainda sem respostas. Envie o link depois da entrega.')}
        ${av.aguardando.length ? `<div class="box-b list">${av.aguardando.map(x => `<div class="row"><span><b class="mono">${esc(x.op)}</b> ${esc(x.cliente)}${x.entrega ? ` <small class="note">entregue ${W.dataBR(x.entrega)}</small>` : ''}</span><button class="btn sm" data-link="${esc(x.op)}">Link da avaliação</button></div>`).join('')}</div>` : ''}</div>
        <div class="box"><div class="box-h"><h2>Mensagens dos clientes</h2></div><div class="box-b list">${pend.map(e => `<div class="row"><div><b class="mono">${esc(e.op)}</b> ${esc(e.texto || '')}<br><small class="note">${W.dataBR(e.em)}</small></div><button class="btn sm" data-resp="${esc(e.op)}">Responder</button></div>`).join('') || vazio('Nenhuma mensagem.')}</div></div></div>`;
    el.querySelectorAll('[data-nov]').forEach(b => b.onclick = () => darNoticia(b.dataset.nov));
    el.querySelectorAll('[data-link]').forEach(b => b.onclick = () => linkCliente(b.dataset.link));
    el.querySelectorAll('[data-resp]').forEach(b => b.onclick = () => responder(b.dataset.resp));
  };
  function darNoticia(op) {
    const o = opById(op); if (!o) return;
    const m = H.modal('Notícia para o cliente · ' + op, `<div class="fields"><div class="f w4"><label class="lbl" for="nt">O que aconteceu, em uma ou duas frases</label><textarea id="nt" rows="3" maxlength="600" placeholder="Ex.: A fábrica terminou a pintura. Embarque previsto para a próxima semana."></textarea></div>
      <div class="f w4"><label class="lbl" for="nf">Fotos (até 6)</label><input id="nf" type="file" accept="image/*" multiple></div>
      <div class="f"><label class="lbl" for="ne">Nova previsão de chegada</label><input id="ne" type="date" value="${esc(W.soData(o.eta || ''))}"></div><div class="f w3"><label class="lbl" for="nm">Se mudou, explique ao cliente</label><input id="nm" maxlength="200" placeholder="Ex.: o navio fez uma parada a mais"></div></div>
      <p class="note">Aparece no link do cliente. Não escreva custo, margem nem nome de fábrica.</p>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="nok">Publicar</button>');
    m.querySelector('#nok').onclick = async () => {
      const t = m.querySelector('#nt').value.trim(), fs = [...m.querySelector('#nf').files].slice(0, 6), b = m.querySelector('#nok'); if (!t) return H.toast('Escreva a notícia');
      b.disabled = true; b.textContent = 'Publicando…';
      try {
        const fotos = []; for (const f of fs) { const fd = new FormData(); fd.append('arquivo', f); const r = await H.api('/api/upload', { method: 'POST', body: fd }); fotos.push(H.linkDoUpload(await r.json())); }
        const a = opById(op), e = m.querySelector('#ne').value; if (!a) throw new Error('Operação não encontrada');
        if (e && e !== W.soData(a.eta || '')) { const inv = W.etaInvalida(H.db, a, e); if (inv) throw new Error(inv); if (a.eta) { a.etaAnterior = W.soData(a.eta); a.etaMotivoCliente = m.querySelector('#nm').value.trim(); } a.eta = e; }
        a.portalNovidades = lista(a.portalNovidades).concat([{ id: W.novoId(), em: new Date().toISOString(), texto: t, fotos, por: eu() }]).slice(-60);
        H.salvar(); H.fecharModal(); H.toast('Publicado para o cliente'); H.render();
      } catch (x) { b.disabled = false; b.textContent = 'Publicar'; H.toast(esc(x.message)); }
    };
  }
  async function linkCliente(op, renovar) {
    try { const r = await H.api('/api/portal/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, tipo: 'cliente', renovar: !!renovar }) }), j = await r.json(); if (!j.success) return H.toast(esc(j.message || 'Não consegui gerar.'));
      const o = opById(op) || {}, url = location.origin + j.caminho, fim = ['entregue', 'concluida'].includes(o.status);
      const txt = fim ? `Sua importação foi entregue. Conta para a gente como foi? São 8 perguntas rápidas:\n${url}` : `Aqui você acompanha a sua importação ${op}, com etapa, previsão, pagamentos e documentos:\n${url}`;
      const m = H.modal('Link do cliente · ' + op, `<textarea id="lk" rows="4" readonly style="width:100%">${esc(txt)}</textarea><p class="note">Vale 300 dias. Se foi para a pessoa errada, troque o link: o anterior para de abrir.</p>`, '<button class="btn" id="lkn">Trocar link</button><a class="btn" id="lka" target="_blank" rel="noopener">Ver como o cliente</a><button class="btn blue" id="lkc">Copiar mensagem</button>');
      m.querySelector('#lka').href = url; m.querySelector('#lkn').onclick = () => { if (confirm('Trocar o link? O anterior para de abrir.')) linkCliente(op, true); };
      m.querySelector('#lkc').onclick = () => { try { navigator.clipboard.writeText(txt); H.toast('Copiado'); } catch (e) { m.querySelector('#lk').select(); } };
    } catch (e) { H.toast('Não consegui gerar o link.'); }
  }
  function responder(op) {
    const m = H.modal('Responder no portal · ' + op, '<label class="lbl" for="rt">Resposta</label><textarea id="rt" rows="4" style="width:100%" maxlength="2000"></textarea>', '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="rok">Enviar</button>');
    m.querySelector('#rok').onclick = () => { const t = m.querySelector('#rt').value.trim(), o = opById(op); if (!t || !o) return H.toast('Escreva a resposta'); o.portalEventos = lista(o.portalEventos).concat([{ id: Date.now().toString(36), de: 'WindGate', para: 'cliente', acao: 'mensagem', texto: t, por: eu(), em: new Date().toISOString() }]).slice(-200); H.salvar(); H.fecharModal(); H.toast('Resposta publicada'); H.render(); };
  }

  /* ================= RADAR LOGCOMEX ================= */
  let rst = 'novo';
  H.telas.radar = function (el) {
    const rs = garantir('hubRadar'), alvos = rs.filter(x => x && x.tipo !== 'uso'), h = hoje(), dir = H.pode('fin.autorizar'), rt = W.retornoRadar(H.db, h);
    const nomes = Object.keys(H.db.users || {}).map(k => H.nomeUsuario(k)).filter(n => W.missaoDoDia(n, h)), feito = n => rs.some(x => x && x.tipo === 'uso' && x.dia === h && x.pessoa === n);
    const minha = W.missaoDoDia(eu(), h), xs = alvos.filter(x => (x.status || 'novo') === rst).sort((a, b) => (b.fobUSD || 0) - (a.fobUSD || 0));
    el.innerHTML = cab('Radar Logcomex', 'Uma tarefa curta por dia para cada um, e a lista de empresas que já importam o que a WindGate vende.', '<a class="btn" href="https://logcomex.ai" target="_blank" rel="noopener">Abrir a Logcomex</a><button class="btn blue" id="rimp">Colar tabela da Logcomex</button>') + `
      ${minha ? `<div class="box box-b" style="margin-bottom:14px"><div class="row"><div><span class="lbl">Sua tarefa de hoje</span><br><b>${esc(minha.texto)}</b></div>${feito(eu()) ? pill('feita', 'ok') : '<button class="btn blue" id="rfeito">Marcar como feita</button>'}</div></div>` : ''}
      <div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">${kpi('Empresas na lista', rt.alvos, `${rt.contatados} já contatadas`)}${kpi('Vendas com origem Logcomex', rt.ganhos, 'negócios ganhos')}${dir ? kpi('Margem trazida', W.fmtBRL(rt.margem), `custo até agora ${W.fmtBRL(rt.custo)}`, rt.saldo < 0 ? 'bad' : 'good') : ''}${kpi('Feitas hoje', `${nomes.filter(feito).length}/${nomes.length}`, 'tarefas da equipe')}</div>
      <div class="box"><div class="filters"><div class="seg">${W.RADAR_STATUS.map(([k, l]) => `<button data-r="${k}" class="${rst === k ? 'on' : ''}">${esc(l)} · ${alvos.filter(x => (x.status || 'novo') === k).length}</button>`).join('')}</div></div>
      ${xs.length ? `<div class="tw"><table><thead><tr><th>Empresa</th><th>UF</th><th>NCM</th><th class="num">Importou no período</th><th>De onde</th><th>Responsável</th><th>Alguém conhece?</th><th></th></tr></thead><tbody>${xs.slice(0, 150).map(x => `<tr><td><b>${esc(x.empresa)}</b>${x.obs ? `<br><small class="note">${esc(x.obs)}</small>` : ''}</td><td>${esc(x.uf || '')}</td><td class="mono">${esc(x.ncm || '')}</td><td class="num">${usd(x.fobUSD)}<br><small class="note">${x.qtdOps || 0} operação(ões)</small></td><td>${esc(x.origem || '')}</td><td>${esc(x.resp || '')}</td><td>${esc(x.conhece || '')}</td><td><button class="btn sm" data-alvo="${esc(x._id)}">Atualizar</button></td></tr>`).join('')}</tbody></table></div>` : vazio(alvos.length ? 'Nenhuma empresa nesta fase.' : 'Cole a primeira tabela da Logcomex para montar a lista.')}</div>
      ${nomes.length && H.pode('equipe.ver') ? `<div class="box"><div class="box-h"><h2>Tarefas de hoje da equipe</h2></div><div class="box-b list">${nomes.map(n => `<div class="row"><span><b>${esc(n)}</b> ${esc(W.missaoDoDia(n, h).texto)}</span>${feito(n) ? pill('feita', 'ok') : pill('aberta', 'warn')}</div>`).join('')}</div></div>` : ''}`;
    el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { rst = b.dataset.r; H.render(); });
    const f = el.querySelector('#rfeito'); if (f) f.onclick = () => { garantir('hubRadar').push({ _id: `uso-${h}-${H.userKey}`, tipo: 'uso', dia: h, pessoa: eu(), texto: minha.texto, em: new Date().toISOString() }); H.salvar(); H.toast('Feita'); H.render(); };
    el.querySelector('#rimp').onclick = importarRadar; el.querySelectorAll('[data-alvo]').forEach(b => b.onclick = () => editarAlvo(b.dataset.alvo));
  };
  function importarRadar() {
    const m = H.modal('Colar tabela da Logcomex', '<div class="fields"><div class="f w4"><label class="lbl" for="rtab">Copie a tabela inteira, com os títulos, e cole aqui</label><textarea id="rtab" rows="9" class="mono"></textarea></div><div class="f w4"><label class="lbl" for="rper">Período consultado</label><input id="rper" placeholder="Ex.: 2026, janeiro a novembro"></div></div><p class="note" id="rprev">Empresas que já estão na lista não entram de novo.</p>', '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="rgo">Adicionar à lista</button>');
    m.querySelector('#rgo').onclick = () => { const l = W.lerTabelaRadar(m.querySelector('#rtab').value); if (l.erro) return H.toast(esc(l.erro)); const n = W.novosDoRadar(H.db, l.itens), em = new Date().toISOString(), per = m.querySelector('#rper').value.trim();
      garantir('hubRadar').push(...n.map(i => Object.assign({ _id: W.novoId(), status: 'novo', fonte: 'Logcomex', periodo: per, por: eu(), em }, i))); H.salvar(); H.fecharModal(); H.toast(`${n.length} empresa(s) adicionada(s), ${l.itens.length - n.length} já estavam`); rst = 'novo'; H.render(); };
  }
  function editarAlvo(id) {
    const x = lista(H.db.hubRadar).find(r => r._id === id); if (!x) return;
    const ps = Object.keys(H.db.users || {}).map(k => H.nomeUsuario(k));
    const m = H.modal(x.empresa, `<div class="fields"><div class="f"><label class="lbl" for="as">Fase</label><select id="as">${W.RADAR_STATUS.map(([k, l]) => `<option value="${k}" ${(x.status || 'novo') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div><div class="f"><label class="lbl" for="ar">Responsável</label><select id="ar"><option value="">Escolher</option>${ps.map(p => `<option ${x.resp === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div><div class="f w2"><label class="lbl" for="ac2">Quem da WindGate conhece alguém lá?</label><input id="ac2" value="${esc(x.conhece || '')}"></div><div class="f w4"><label class="lbl" for="ao">O que sabemos</label><textarea id="ao" rows="3" maxlength="800">${esc(x.obs || '')}</textarea></div></div>${x.negocioId ? '<p class="note">Já virou negócio no funil.</p>' : ''}`,
      `<button class="btn" data-x>Cancelar</button>${x.negocioId || !H.pode('crm.ver') ? '' : '<button class="btn" id="aneg">Criar negócio no funil</button>'}<button class="btn blue" id="aok">Salvar</button>`);
    const grava = () => { const a = lista(H.db.hubRadar).find(r => r._id === id); Object.assign(a, { status: m.querySelector('#as').value, resp: m.querySelector('#ar').value, conhece: m.querySelector('#ac2').value.trim(), obs: m.querySelector('#ao').value.trim(), atualizadoEm: new Date().toISOString(), por: eu() }); return a; };
    m.querySelector('#aok').onclick = () => { grava(); H.salvar(); H.fecharModal(); H.toast('Salvo'); H.render(); };
    const n = m.querySelector('#aneg'); if (n) n.onclick = () => { const a = grava(), em = new Date().toISOString(); let c = lista(H.db.crm).find(k => W.nomeCliente(k).toLowerCase() === a.empresa.toLowerCase());
      if (!c) { c = { _id: W.novoId(), empresa: a.empresa, origem: 'Logcomex', end: { uf: a.uf || '' }, interacoes: [], resp: a.resp || eu(), criadoEm: em, por: eu() }; garantir('crm').unshift(c); }
      const g = { _id: W.novoId(), clienteId: c._id, titulo: `Prospecção: NCM ${a.ncm || 'a definir'}`, valor: 0, origem: 'Logcomex', tipoPedido: 'direta', resp: a.resp || eu(), fase: 'lead', etapa: 'Novo contato', criadoEm: em, atualizadoEm: em, faseEm: em, por: eu(), quoteId: '', pedidoId: '', prox: 'Primeiro contato', proxData: hoje(), atividades: [{ _id: W.novoId(), tipo: 'Etapa', texto: 'Veio do Radar Logcomex', por: eu(), em, auto: true }] };
      garantir('crmOps').unshift(g); a.negocioId = g._id; a.status = 'proposta'; H.salvar(); H.fecharModal(); H.toast('Negócio criado no funil'); H.render(); };
  }

  /* ================= METAS & BÔNUS ================= */
  let mesM = null;
  H.telas.metas = function (el) {
    mesM = mesM || hoje().slice(0, 7); const dir = H.pode('fin.autorizar'), ps = W.METAS_2027.map(m => m.nome).filter(n => dir || H.pode('equipe.ver') || n === eu());
    const pl = ps.map(n => W.placar(H.db, n, mesM, hoje())), tri = W.trimestreDe(mesM + '-01');
    el.innerHTML = cab('Metas & Bônus', 'O Hub mede o que consegue sozinho. O que falta, a diretoria informa no fim do mês.', `<input type="month" class="inp" id="mm" value="${mesM}" aria-label="Mês">`) + `
      <div class="g3">${pl.map(p => `<div class="box"><div class="box-h"><h2>${esc(p.nome)}</h2>${p.pct == null ? '<span class="note">sem dados</span>' : pill(Math.round(p.pct * 100) + '% da meta', p.pct >= .8 ? 'ok' : p.pct >= .6 ? 'warn' : 'crit')}</div><div class="box-b"><table class="mini"><tbody>${p.itens.map(i => `<tr><td>${esc(i.l)}</td><td class="num">${dir && !i.auto ? `<input class="inp" style="width:64px;text-align:right" data-v="${esc(p.nome)}|${i.k}" value="${i.valor == null ? '' : i.valor}" aria-label="${esc(i.l)}">` : `<b>${i.valor == null ? '—' : i.valor}</b>`}</td><td class="note">${i.tipo === 'max' ? 'máx. ' : 'meta '}${i.alvo}</td></tr>`).join('')}</tbody></table></div></div>`).join('')}</div>${dir ? blocoBonus(tri) : ''}`;
    el.querySelector('#mm').onchange = e => { mesM = e.target.value || mesM; H.render(); };
    el.querySelectorAll('[data-v]').forEach(i => i.onchange = () => { const [n, k] = i.dataset.v.split('|'), hp = H.db.hubPainel = H.db.hubPainel || {}, t = Object.assign({}, hp._metasValores); t[mesM] = Object.assign({}, t[mesM]); t[mesM][n] = Object.assign({}, t[mesM][n]); if (i.value === '') delete t[mesM][n][k]; else t[mesM][n][k] = +String(i.value).replace(',', '.'); hp._metasValores = t; H.salvar(); H.render(); });
    const bm = el.querySelector('#bmeta'); if (bm) bm.onchange = () => { const v = +String(bm.value).replace(/\./g, '').replace(',', '.') || 0, l = garantir('hubMetasFin'), id = 'bonus-' + tri, a = l.find(x => x && x._id === id); if (a) { a.meta = v; a.em = new Date().toISOString(); } else l.push({ _id: id, tri, meta: v, por: eu(), em: new Date().toISOString() }); H.salvar(); H.render(); };
  };
  function blocoBonus(tri) {
    const reg = lista(H.db.hubMetasFin).find(x => x._id === 'bonus-' + tri), g = W.margemDoTrimestre(H.db, tri), meses = W.mesesDoTrimestre(tri).filter(m => m <= hoje().slice(0, 7));
    const placares = W.BONUS_REGRA.pessoas.map(n => { const v = meses.map(m => W.placar(H.db, n, m, hoje()).pct).filter(x => x != null); return { nome: n, pct: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }; });
    const b = reg && reg.meta ? W.bonusTrimestre({ margem: g.margem, meta: reg.meta, placares }) : null;
    return `<div class="box"><div class="box-h"><h2>Bônus do ${esc(tri.replace('-T', ', trimestre '))}</h2><span class="note">só a diretoria vê</span></div><div class="box-b"><div class="fields"><div class="f"><label class="lbl" for="bmeta">Meta de margem do trimestre (R$)</label><input id="bmeta" value="${reg ? esc(reg.meta) : ''}" placeholder="450000"></div><div class="f"><span class="lbl">Margem já realizada</span><span class="ro"><b>${W.fmtBRL(g.margem)}</b></span></div><div class="f"><span class="lbl">Bolo do bônus</span><span class="ro"><b>${b ? W.fmtBRL(b.bolo) : 'defina a meta'}</b></span></div></div>
      ${b ? `<div class="tw"><table><thead><tr><th>Pessoa</th><th class="num">Placar</th><th class="num">Parte do time</th><th class="num">Parte individual</th><th class="num">Total</th></tr></thead><tbody>${b.pessoas.map(p => `<tr><td><b>${esc(p.nome)}</b></td><td class="num">${p.pct == null ? '—' : Math.round(p.pct * 100) + '%'}</td><td class="num">${W.fmtBRL(p.time)}</td><td class="num">${W.fmtBRL(p.individual)}</td><td class="num"><b>${W.fmtBRL(p.total)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="note">Bolo: 5% da margem que passar da meta. Só entram operações entregues e com tudo baixado${g.pendentes.length ? `; falta baixa em ${g.pendentes.map(x => esc(x.op)).join(', ')}` : ''}. Abaixo de 60% do placar, a parte individual não é paga.</p></div></div>`;
  }

  /* ================= QUALIDADE DOS DADOS ================= */
  let mesQ = null;
  H.telas.dados = function (el) {
    mesQ = mesQ || hoje().slice(0, 7); const fin = H.podeFin(), q = W.qualidadeDados(H.db), pz = W.painelPrazos(H.db, hoje()), c = fin ? W.comprovantesDoMes(H.db, mesQ) : null, r = fin ? W.receitasSeparadas(H.db, mesQ.slice(0, 4)) : null, est = pz.abertasEstouradas;
    el.innerHTML = cab('Qualidade dos dados', 'O que falta preencher para confiar nos números. Tudo que o Hub consegue deduzir vem sugerido.', `<input type="month" class="inp" id="qm" value="${mesQ}" aria-label="Mês">`) + `
      <div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">${kpi('Fichas de operação', q.pct + '%', q.falta ? `${q.falta} campo(s) em branco` : 'completas', q.falta ? 'bad' : 'good')}${c ? kpi('Lançamentos com comprovante', c.pct == null ? '—' : c.pct + '%', `${c.com} de ${c.total} · meta 100%`, c.pct != null && c.pct < 100 ? 'bad' : 'good') : ''}${kpi('Entregues no prazo', pz.medidas ? Math.round(pz.noPrazo / pz.medidas * 100) + '%' : '—', `${pz.medidas} medida(s) · FCL 110, LCL 130 dias`)}${kpi('Abertas fora do prazo', est.length, est.length ? est.map(x => x.op).join(', ') : 'nenhuma', est.length ? 'bad' : 'good')}</div>
      <div class="box"><div class="box-h"><h2>Operações com campo em branco</h2><span class="note">${Object.entries(q.porPessoa).map(([n, v]) => `${esc(n)}: ${v}`).join(' · ')}</span></div>${q.ops.length ? `<div class="tw"><table><thead><tr><th>Operação</th><th>Falta</th><th>Sugestão do Hub</th><th></th></tr></thead><tbody>${q.ops.map(x => { const s = Object.entries(x.sugestoes); return `<tr><td><b class="mono">${esc(x.op)}</b><br><small class="note">${esc(x.cliente)}</small></td><td>${x.faltam.map(f => `${esc(f.l)} <small class="note">${esc(f.resp)}</small>`).join('<br>')}</td><td>${s.map(([, v]) => esc(v)).join(' · ')}</td><td><button class="btn sm ${s.length ? 'blue' : ''}" data-pre="${esc(x.op)}">Preencher</button></td></tr>`; }).join('')}</tbody></table></div>` : vazio('Tudo preenchido.')}</div>
      ${c && c.faltam.length ? `<div class="box"><div class="box-h"><h2>Lançamentos sem comprovante</h2><span class="note">${W.fmtBRL(c.valorSem)}</span></div><div class="tw"><table><thead><tr><th>Data</th><th>Operação</th><th>Lançamento</th><th class="num">Valor</th></tr></thead><tbody>${c.faltam.slice(0, 60).map(l => `<tr><td>${W.dataBR(l.liquidadoEm || W.vencDe(l))}</td><td class="mono">${esc(l.op || '')}</td><td>${esc(String(l.desc || '').slice(0, 110))}</td><td class="num">${W.fmtBRL(W.valorDe(l))}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      ${r ? `<div class="box"><div class="box-h"><h2>Receita de ${esc(r.ano)} por linha</h2></div><div class="tw"><table><thead><tr><th>Linha</th><th class="num">Recebido</th></tr></thead><tbody>${W.TIPOS_RECEITA.map(([k, l]) => `<tr><td>${esc(l)}</td><td class="num">${W.fmtBRL(r.linhas[k])}</td></tr>`).join('')}<tr><td><b>Total recebido</b></td><td class="num"><b>${W.fmtBRL(r.total)}</b></td></tr><tr><td>Volume sob gestão (contratado + carga das assessorias)</td><td class="num">${W.fmtBRL(r.volume.total)}</td></tr></tbody></table></div>${r.volume.semValorDeCarga.length ? `<p class="note box-b">Informe o valor da carga em: ${r.volume.semValorDeCarga.map(esc).join(', ')}.</p>` : ''}</div>` : ''}`;
    el.querySelector('#qm').onchange = e => { mesQ = e.target.value || mesQ; H.render(); }; el.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => preencher(b.dataset.pre));
  };
  function preencher(op) {
    const o = opById(op); if (!o) return; const s = W.completudeOp(H.db, o).sugestoes, v = k => esc(o[k] || s[k] || ''), c0 = (lista(o.containers)[0] || {}).numero || '';
    const m = H.modal('Completar ' + op, `<div class="fields"><div class="f"><label class="lbl" for="qc">Data do contrato</label><input id="qc" type="date" value="${esc(W.soData(o.contratoEm || W.dataContratoDaOp(H.db, o)))}"></div><div class="f"><label class="lbl" for="qmo">Modal</label><select id="qmo"><option value="">Escolher</option>${['FCL', 'LCL', 'Aéreo'].map(x => `<option ${W.modalDaOp(H.db, o) === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div><div class="f"><label class="lbl" for="qo">Porto de embarque</label><input id="qo" value="${v('origemPorto')}"></div><div class="f"><label class="lbl" for="qd">Porto de chegada</label><input id="qd" value="${v('destinoPorto')}"></div>
      <div class="f"><label class="lbl" for="qn">Contêiner</label><input id="qn" class="mono" value="${esc(c0)}" placeholder="ABCD1234567"></div><div class="f"><label class="lbl" for="qe">Entrega ao cliente</label><input id="qe" type="date" value="${esc(W.dataEntrega(H.db, o))}"></div></div>`, '<button class="btn" data-x>Cancelar</button><button class="btn blue" id="qok">Salvar</button>');
    m.querySelector('#qok').onclick = () => { const x = i => m.querySelector(i).value.trim(), a = opById(op), n = x('#qn').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!a) return; if (n && !/^[A-Z]{4}\d{7}$/.test(n)) return H.toast('Contêiner: 4 letras e 7 números');
      if (x('#qc')) a.contratoEm = x('#qc'); if (x('#qmo')) a.modalFrete = x('#qmo'); if (x('#qo')) a.origemPorto = x('#qo'); if (x('#qd')) a.destinoPorto = x('#qd'); if (x('#qe')) a.entregueEm = x('#qe'); if (n && !lista(a.containers).some(c => c.numero === n)) a.containers = lista(a.containers).filter(c => c.numero).concat([{ numero: n }]);
      H.salvar(); H.fecharModal(); H.toast('Salvo'); H.render(); };
  }
})();
