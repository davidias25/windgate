/* =====================================================================
   WindGate Hub 2.0 — regras de dados e de negócio (sem tela).

   Roda no navegador (window.WG) e no Node (require) para ser testado.
   O formato dos dados é EXATAMENTE o do sistema atual: o Hub 2.0 lê e grava
   o mesmo banco, com o mesmo protocolo de sincronização (`_id` estável +
   `_removidos`), para que nada se perca e os dois sistemas convivam durante
   a transição.
   ===================================================================== */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.WG = api;
})(typeof self !== 'undefined' ? self : this, function () {

  /* ---------- Protocolo de sincronização (idêntico ao sistema atual) ---------- */

  const COLECOES_SYNC = ['ops', 'docs', 'fin', 'finRec', 'fretes', 'fornecedores', 'qindex', 'agendaTasks',
    'crm', 'crmDocs', 'crmOps', 'parceiros', 'opStatusHist', 'hubRecados', 'hubPedidos', 'hubErros', 'hubNotas', 'hubExtratos', 'hubFornecedores', 'hubReunioes', 'hubRH', 'hubCambio', 'hubContratos', 'hubCompliance', 'hubNFe', 'hubComprovantes', 'propostaLinks', 'propostaAberturas', 'hubAvaliacoes', 'hubRadar', 'hubMetasFin'];

  function novoId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /* Mesmo algoritmo do sistema atual e do servidor: o mesmo registro antigo
     chega ao mesmo id em qualquer navegador. */
  function idDeterministico(rec) {
    const txt = JSON.stringify(rec);
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < txt.length; i++) {
      const c = txt.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
    }
    return 'h-' + h1.toString(36) + h2.toString(36);
  }

  /** Garante as coleções e os ids, sem inventar dado nenhum. */
  function prepararBanco(db) {
    if (!db || typeof db !== 'object') db = {};
    COLECOES_SYNC.forEach(k => { if (!Array.isArray(db[k])) db[k] = []; });
    ['checklists', 'quotes', 'gestao', 'agentes', 'notifLidas', 'portos', 'users', 'hubPainel'].forEach(k => {
      if (!db[k] || typeof db[k] !== 'object' || Array.isArray(db[k])) db[k] = {};
    });
    if (!db.settings || typeof db.settings !== 'object') db.settings = {};
    if (!db._removidos || typeof db._removidos !== 'object') db._removidos = {};
    COLECOES_SYNC.forEach(k => db[k].forEach(r => { if (r && typeof r === 'object' && !r._id) r._id = idDeterministico(r); }));
    return db;
  }

  function fotografarIds(db) {
    const out = {};
    COLECOES_SYNC.forEach(k => { out[k] = new Set((db[k] || []).map(r => r && r._id).filter(Boolean)); });
    return out;
  }

  /** O que sumiu desde a última fotografia vira "excluído" para o servidor. */
  function registrarRemocoes(db, conhecidos, agora) {
    const t = agora || Date.now();
    COLECOES_SYNC.forEach(k => {
      const antes = conhecidos[k]; if (!antes) return;
      const atual = new Set((db[k] || []).map(r => r && r._id).filter(Boolean));
      antes.forEach(id => { if (!atual.has(id)) db._removidos[id] = t; });
    });
    return fotografarIds(db);
  }

  /** Junta o banco do servidor com o local sem perder o que ainda não subiu. */
  function aplicarSincronizacao(local, servidor) {
    const removidos = Object.assign({}, local && local._removidos, servidor._removidos);
    const out = Object.assign({}, local, servidor);
    COLECOES_SYNC.forEach(k => {
      const doServidor = Array.isArray(servidor[k]) ? servidor[k] : [];
      const idsServidor = new Set(doServidor.map(r => r && r._id).filter(Boolean));
      const soLocais = ((local && local[k]) || []).filter(r => r && r._id && !idsServidor.has(r._id) && !removidos[r._id]);
      out[k] = doServidor.filter(r => !(r && r._id && removidos[r._id])).concat(soLocais);
    });
    out._removidos = removidos;
    return prepararBanco(out);
  }

  /* Gravação parcial: o Hub só envia o que ELE mudou desde a última leitura.
     Assim uma aba aberta há tempo não devolve ao servidor cópias velhas de
     registros que outra pessoa alterou nesse meio-tempo. */
  const OBJETOS_SYNC = ['users', 'checklists', 'quotes', 'gestao', 'agentes', 'ncmlib', 'notifLidas', 'portos', 'hubPainel', 'settings'];
  function fotografarConteudo(db) {
    const base = { col: {}, obj: {} };
    COLECOES_SYNC.forEach(k => { const m = new Map(); (db[k] || []).forEach(r => { if (r && r._id) m.set(r._id, JSON.stringify(r)); }); base.col[k] = m; });
    OBJETOS_SYNC.forEach(k => { const m = new Map(); const o = db[k]; if (o && typeof o === 'object') Object.keys(o).forEach(c => m.set(c, JSON.stringify(o[c]))); base.obj[k] = m; });
    return base;
  }
  function diferencas(db, base) {
    const out = { _removidos: Object.assign({}, db._removidos) }; let n = 0;
    COLECOES_SYNC.forEach(k => {
      const m = base.col[k] || new Map();
      const mud = (db[k] || []).filter(r => r && r._id && m.get(r._id) !== JSON.stringify(r));
      if (mud.length) { out[k] = mud; n += mud.length; }
    });
    OBJETOS_SYNC.forEach(k => {
      const m = base.obj[k] || new Map(), o = db[k]; if (!o || typeof o !== 'object') return;
      const parte = {};
      Object.keys(o).forEach(c => { if (m.get(c) !== JSON.stringify(o[c])) { parte[c] = o[c]; n++; } });
      if (Object.keys(parte).length) out[k] = parte;
    });
    return { corpo: out, n };
  }
  function absorver(base, corpo) {
    COLECOES_SYNC.forEach(k => (corpo[k] || []).forEach(r => (base.col[k] = base.col[k] || new Map()).set(r._id, JSON.stringify(r))));
    OBJETOS_SYNC.forEach(k => { const p = corpo[k]; if (p) Object.keys(p).forEach(c => (base.obj[k] = base.obj[k] || new Map()).set(c, JSON.stringify(p[c]))); });
  }

  /* ---------- Operações ---------- */

  const STATUS_OP = [
    { k: 'cotacao', l: 'Cotação', c: '#8A94AD' },
    { k: 'contrato', l: 'Contrato', c: '#0E7C8C' },
    { k: 'producao', l: 'Em produção', c: '#B7791F' },
    { k: 'preparacao_embarque', l: 'Preparando embarque', c: '#C2410C' },
    { k: 'container_enviado_porto', l: 'Contêiner no porto', c: '#0F766E' },
    { k: 'embarcado', l: 'Em trânsito', c: '#0046AD' },
    { k: 'chegada', l: 'Chegada · Desembaraço', c: '#6D28D9' },
    { k: 'logistica', l: 'Logística nacional', c: '#CE0058' },
    { k: 'documentacao', l: 'Trâmite documental', c: '#2563EB' },
    { k: 'entregue', l: 'Entregue', c: '#0F8A5F' },
    { k: 'concluida', l: 'Concluída', c: '#8A94AD' },
    { k: 'travada', l: 'Travada', c: '#C2283B' }
  ];
  const FLUXO = ['cotacao', 'contrato', 'producao', 'preparacao_embarque', 'container_enviado_porto', 'embarcado', 'chegada', 'logistica', 'documentacao', 'entregue', 'concluida'];
  const FINALIZADAS = ['entregue', 'concluida'];
  const PRAZO_STATUS = { cotacao: 7, contrato: 7, producao: 30, preparacao_embarque: 5, container_enviado_porto: 4, embarcado: 75, chegada: 7, logistica: 5 };
  const stMeta = k => STATUS_OP.find(s => s.k === k) || { k: k || '', l: k || '—', c: '#8A94AD' };
  /* Operação-mãe é o contêiner: não tem cliente e não conta como operação nas metas e nos totais. */
  const ehMae = o => !!(o && o.papel === 'mae');
  const ativa = o => o && !ehMae(o) && !FINALIZADAS.includes(o.status);
  /** Para a lista de operações: a mãe aberta aparece junto das ativas. */
  const emAndamento = o => !!o && !FINALIZADAS.includes(o.status);

  const soData = v => String(v || '').slice(0, 10);
  const ehISO = v => /^\d{4}-\d{2}-\d{2}/.test(String(v || ''));
  const MS_DIA = 864e5;
  function diasEntre(de, ate) {
    if (!ehISO(de) || !ehISO(ate)) return null;
    return Math.round((new Date(soData(ate) + 'T12:00:00') - new Date(soData(de) + 'T12:00:00')) / MS_DIA);
  }
  const hojeISO = (agora) => {
    const d = agora ? new Date(agora) : new Date();
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
    return f.format(d);
  };

  function prazoAlvo(db, k) {
    const cfg = (db && db.settings && db.settings.prazosStatus) || {};
    const v = cfg[k] != null ? +cfg[k] : PRAZO_STATUS[k];
    return isFinite(v) && v > 0 ? v : null;
  }

  /* ---------- Prazo da etapa pela própria operação ----------
     Em trânsito: o transit time digitado; sem ele, os dias da entrada na etapa até o ETA; sem ETA, o padrão das
     Configurações. Em produção: o prazo de produção digitado; sem ele, o padrão. Contêiner compartilhado: vale o
     da mãe (as filhas herdam). */
  const diasValidos = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) && n > 0 ? Math.round(n) : null; };
  function prazoDaOp(db, o, etapa, inicio) {
    const k = etapa || (o && o.status), padrao = prazoAlvo(db, k);
    if (!o) return { alvo: padrao, origem: 'padrao' };
    const c = (o.maeId && db && (db.ops || []).find(x => x && x.id === o.maeId)) || o;
    if (k === 'embarcado') {
      const tt = diasValidos(c.transitTime); if (tt) return { alvo: tt, origem: 'manual' };
      const ini = soData(inicio || o.statusEm), eta = soData(c.eta || o.eta);
      if (ehISO(ini) && ehISO(eta)) { const d = diasEntre(ini, eta); if (d > 0) return { alvo: d, origem: 'eta', eta }; }
      return { alvo: padrao, origem: 'padrao' };
    }
    if (k === 'producao') { const pp = diasValidos(c.prazoProducao); if (pp) return { alvo: pp, origem: 'manual' }; }
    return { alvo: padrao, origem: 'padrao' };
  }
  const prazoAlvoOp = (db, o, etapa, inicio) => prazoDaOp(db, o, etapa, inicio).alvo;
  /**
   * Mudanças de prazo para a linha do tempo, comparando o banco antes e depois de uma gravação: ETA (na mão ou pelo
   * ShipsGo), transit time e prazo de produção digitados. Só na operação que manda (a mãe; a filha herda). Devolve as
   * linhas novas de opStatusHist, com _id fixo (gravar duas vezes não repete).
   */
  function mudancasDePrazo(antes, depois, agora) {
    const em = agora || new Date().toISOString(), out = [], velhas = new Map(((antes && antes.ops) || []).filter(x => x && x.id).map(x => [x.id, x]));
    const ja = new Set(((depois && depois.opStatusHist) || []).map(h => h && h._id));
    ((depois && depois.ops) || []).forEach(o => {
      if (!o || !o.id || o.maeId) return;
      const v = velhas.get(o.id); if (!v) return;
      const linha = (chave, motivo) => { const id = 'prazo-' + o.id + '-' + chave; if (ja.has(id)) return; ja.add(id); out.push({ _id: id, op: o.id, de: '', para: '', em, por: o.statusPor || '', tipo: 'prazo', origem: 'servidor', motivo }); };
      const p = () => { const x = prazoDaOp(depois, o, 'embarcado'); return o.status === 'embarcado' ? ` · prazo em trânsito: ${x.alvo} dia(s)${x.origem === 'eta' ? ' até o ETA' : x.origem === 'manual' ? ' (transit time)' : ' (padrão)'}` : ''; };
      if (soData(v.eta) !== soData(o.eta) && ehISO(soData(o.eta))) linha('eta-' + soData(o.eta), `ETA ${ehISO(soData(v.eta)) ? dataBR(soData(v.eta)) : '—'} → ${dataBR(soData(o.eta))}${p()}`);
      if (String(v.transitTime == null ? '' : v.transitTime) !== String(o.transitTime == null ? '' : o.transitTime)) linha('tt-' + (diasValidos(o.transitTime) || 'auto') + '-' + soData(em), diasValidos(o.transitTime) ? `Transit time ajustado: ${diasValidos(o.transitTime)} dia(s)` : 'Transit time apagado: prazo em trânsito volta a seguir o ETA');
      if (String(v.prazoProducao == null ? '' : v.prazoProducao) !== String(o.prazoProducao == null ? '' : o.prazoProducao)) linha('pp-' + (diasValidos(o.prazoProducao) || 'auto') + '-' + soData(em), diasValidos(o.prazoProducao) ? `Prazo de produção ajustado: ${diasValidos(o.prazoProducao)} dia(s)` : 'Prazo de produção apagado: volta ao padrão das Configurações');
    });
    return out;
  }

  /** Dias na etapa, prazo-alvo (da operação) e situação (no prazo / atenção / atrasado). */
  function prazoInfo(db, o, hoje) {
    const h = hoje || hojeISO();
    const dias = ehISO(o.statusEm) ? Math.max(0, diasEntre(o.statusEm, h)) : null;
    const pd = prazoDaOp(db, o), alvo = pd.alvo;
    let sit = 'sem';
    if (dias != null && alvo) sit = dias > alvo ? 'atrasado' : (dias >= alvo * 0.8 ? 'atencao' : 'ok');
    return { dias, alvo, sit, atraso: dias != null && alvo ? Math.max(0, dias - alvo) : 0, origem: pd.origem };
  }

  /* Arquivo em /uploads ficou só no disco do servidor, que é apagado a cada publicação: o link não abre mais. */
  const linkPerdido = v => /(^|\/)uploads\//.test(String(v || '')) && !/supabase\.co/.test(String(v || ''));
  /** Tudo o que aponta para um arquivo perdido e ainda precisa ser enviado de novo. */
  /* Caminho do objeto num link do Storage ("…/storage/v1/object/public/<bucket>/<caminho>"). Outro link: null. */
  const RE_STORAGE = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/;
  function caminhoNoStorage(url) {
    const m = RE_STORAGE.exec(String(url || '')); if (!m) return null;
    let p = m[2]; try { p = decodeURIComponent(p); } catch (e) { /* fica como veio */ }
    return { bucket: m[1], path: p };
  }
  const ehLinkDeArquivo = v => typeof v === 'string' && v.length < 2000 && (RE_STORAGE.test(v) || linkPerdido(v));
  /* Onde o Hub guarda link de arquivo. Lista ou objeto por chave (checklists é por operação). */
  const COLECOES_ARQUIVO = [['docs', 'Documentos'], ['fin', 'Financeiro'], ['crmDocs', 'CRM'], ['checklists', 'Checklist'], ['hubNotas', 'Notas fiscais'], ['hubExtratos', 'Extratos'], ['hubComprovantes', 'Comprovantes']];
  /**
   * Todo link de arquivo do banco, com onde está. Varre o registro inteiro: o nome do campo muda de tela
   * para tela (link, comp, pdf, xml, anexos…), e um link esquecido numa lista interna também se perde.
   * Documento substituído por nova versão ou removido não entra: o link dele não é mais usado.
   */
  function linksDeArquivo(db, opcoes) {
    const out = [], todos = !!(opcoes && opcoes.todos);
    const rotulo = o => o && (o.nome || o.desc || o.titulo || o.item || o.label || o.cat || o.arquivo || o.memo) || '';
    COLECOES_ARQUIVO.forEach(([col, onde]) => {
      const v = db && db[col];
      const regs = Array.isArray(v) ? v.map(r => [r && r._id, r]) : (v && typeof v === 'object' ? Object.entries(v) : []);
      regs.forEach(([id, r]) => {
        if (!r || typeof r !== 'object' || (!todos && (r.substituidoPor || r.removidoEm))) return;
        const visto = new Set();
        const varrer = (x, campo, dono, n) => {
          if (n > 6 || !x || typeof x !== 'object' || visto.has(x)) return; visto.add(x);
          Object.keys(x).forEach(k => {
            const val = x[k], c = campo ? campo + '.' + k : k;
            if (ehLinkDeArquivo(val) && !visto.has(val)) { visto.add(val); out.push({ col, onde, _id: r._id || id, campo: c, link: val, op: r.op || (col === 'checklists' ? id : ''), nome: String(rotulo(dono) || rotulo(r) || ''), por: r.por || r.enviadoPor || r.baixaPor || '' }); }
            else if (val && typeof val === 'object') varrer(val, c, Array.isArray(val) ? dono : val, n + 1);
          });
        };
        varrer(r, '', r, 0);
      });
    });
    return out;
  }
  /**
   * Links que não abrem. Link para o disco do servidor (/uploads) sempre; link do Storage quando
   * `existe(caminho)` diz false. `existe` devolve true, false ou undefined (não deu para saber: fica de fora).
   */
  function conferirLinks(links, existe) {
    return (links || []).filter(l => {
      if (linkPerdido(l.link)) return true;
      const c = caminhoNoStorage(l.link);
      return !!c && typeof existe === 'function' && existe(c.path, c.bucket) === false;
    }).map(l => Object.assign({}, l, { motivo: linkPerdido(l.link) ? 'Ficou só no disco do servidor' : 'Não está no Storage' }));
  }
  /**
   * Lixeira de arquivos. Excluir documento ou lançamento não apaga o arquivo do Storage: o pedido fica em
   * hubLixeiraArquivos. Só sai do Storage o que foi pedido há mais de `dias` (90) e que nenhum registro usa,
   * nem versão antiga, nem registro removido. Devolve o que pode ser apagado agora.
   */
  const DIAS_LIXEIRA = 90;
  const arquivoDeTela = l => { const c = caminhoNoStorage(l); return !!c && /^documentos\/[^/]+$/.test(c.path); };
  function lixeiraParaApagar(db, hoje, dias) {
    const h = hoje || hojeISO(), lim = dias == null ? DIAS_LIXEIRA : dias;
    const chave = l => { const c = caminhoNoStorage(l); return c ? c.bucket + '/' + c.path : String(l || ''); };
    const emUso = new Set(linksDeArquivo(db || {}, { todos: true }).map(l => chave(l.link)));
    /* Só arquivo enviado pelas telas (documentos/): o banco central, o chat e o ponto moram em sistema/ no mesmo bucket. */
    return ((db && db.hubLixeiraArquivos) || []).filter(x => x && x.link && !x.apagadoEm && arquivoDeTela(x.link) && ehISO(String(x.pedidoEm || '').slice(0, 10))
      && diasEntre(String(x.pedidoEm).slice(0, 10), h) >= lim && !emUso.has(chave(x.link)));
  }
  /**
   * Tudo o que aponta para um arquivo perdido e ainda precisa ser enviado de novo: o que aponta para o disco
   * do servidor, e o que a conferência diária (hubPainel._arquivos) não achou no Storage. Reenviado, o link
   * muda e o item sai sozinho.
   */
  function arquivosPerdidos(db) {
    const quando = v => { const m = /-(\d{13})-/.exec(String(v || '')) || /\/(\d{13})_/.exec(String(v || '')); return m ? new Date(+m[1]).toISOString().slice(0, 10) : ''; };
    const conf = ((db && db.hubPainel) || {})._arquivos || {};
    const faltam = new Set((conf.quebrados || []).filter(q => q && !linkPerdido(q.link)).map(q => q.link));
    const vistos = new Set();
    return conferirLinks(linksDeArquivo(db || {}), (p, b) => undefined)
      .concat(linksDeArquivo(db || {}).filter(l => faltam.has(l.link)).map(l => Object.assign({}, l, { motivo: 'Não está no Storage' })))
      .filter(l => { const k = l.col + '|' + l._id + '|' + l.link; if (vistos.has(k)) return false; vistos.add(k); return true; })
      .map(l => ({ onde: l.onde, col: l.col, _id: l._id, campo: l.campo, link: l.link, op: l.op || '', nome: l.nome || (l.col === 'fin' ? 'Comprovante' : ''), por: l.por || '', quando: quando(l.link), motivo: l.motivo }))
      .sort((a, b) => String(a.op).localeCompare(String(b.op), 'pt-BR', { numeric: true }) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  }

  /* ---------- Operação-mãe e filhas (2 ou mais clientes no mesmo contêiner) ----------
     A mãe guarda o contêiner: fornecedor, BL, navio, ETA, DUIMP e as etapas de produção até a chegada.
     Cada filha é uma operação comum, com cliente, parcelas e contrato. O que é da mãe fica copiado nas
     filhas, e as telas que já leem o.eta ou o.containers continuam funcionando; só a mãe é editada. */
  const CAMPOS_HERDADOS = ['transitTime', 'prazoProducao', 'fornecedor', 'fabricaCidade', 'origemPorto', 'destinoPorto', 'embarque', 'eta', 'etaHist', 'navio', 'armador', 'bl', 'tracking', 'trackingEm', 'posAtual', 'duimp', 'duimpVersao', 'duimpSituacao', 'containers'];
  const ETAPAS_DA_MAE = ['producao', 'preparacao_embarque', 'container_enviado_porto', 'embarcado', 'chegada'];
  const DOCS_DA_MAE = ['invoice', 'packing', 'bl', 'duimp'];
  /* Checklist da filha: o que é por cliente. Câmbio, BL, seguro e DUIMP ficam no checklist da mãe. */
  const ITEM_DA_FILHA = /contrato|proforma|icms|nf de sa[ií]da|gnre|ct-e|entrega/i;
  const filhasDe = (db, id) => (db.ops || []).filter(o => o && o.maeId === id);
  const maeDe = (db, o) => (o && o.maeId ? (db.ops || []).find(x => x && x.id === o.maeId) || null : null);
  /** Etapas que cada tela pode escolher: a filha não mexe no que a mãe manda, e a mãe não entrega ao cliente. */
  function etapasPermitidas(o) {
    if (ehMae(o)) return STATUS_OP.filter(s => ['cotacao', 'contrato', 'concluida', 'travada'].includes(s.k) || ETAPAS_DA_MAE.includes(s.k));
    if (o && o.maeId) return STATUS_OP.filter(s => !ETAPAS_DA_MAE.includes(s.k) || s.k === o.status);
    return STATUS_OP;
  }
  /**
   * Copia o que é da mãe para as filhas. Idempotente: roda a cada gravação e devolve quantas filhas mudaram.
   * A etapa só anda na faixa da mãe: filha que já passou da chegada segue sozinha, e filha travada fica travada.
   */
  function sincronizarMaes(db, por, agora) {
    const t = agora || new Date().toISOString(); let n = 0;
    const iChegada = FLUXO.indexOf('chegada');
    (db.ops || []).filter(ehMae).forEach(m => {
      filhasDe(db, m.id).forEach(f => {
        let mudou = false;
        CAMPOS_HERDADOS.forEach(k => {
          const de = m[k] == null ? null : JSON.stringify(m[k]), em = f[k] == null ? null : JSON.stringify(f[k]);
          if (de === em) return;
          if (m[k] == null) delete f[k]; else f[k] = JSON.parse(de);
          mudou = true;
        });
        if (ETAPAS_DA_MAE.includes(m.status) && f.status !== m.status && f.status !== 'travada' && FLUXO.indexOf(f.status) <= iChegada) {
          if (Array.isArray(db.opStatusHist)) db.opStatusHist.push({ _id: novoId(), op: f.id, de: f.status || '', para: m.status, em: t, deEm: f.statusEm || '', por: por || '', tipo: 'herdada', origem: 'hub2', motivo: 'Etapa do contêiner ' + m.id });
          f.status = m.status; f.statusEm = t; f.statusPor = por || ''; delete f.statusEstimado; mudou = true;
        }
        if (mudou) n++;
      });
    });
    return n;
  }
  /** Marca a operação como mãe. O cliente sai dela e fica guardado, para desfazer enquanto não houver filhas. */
  function virarMae(db, id) {
    const o = (db.ops || []).find(x => x && x.id === id);
    if (!o) return { ok: false, msg: 'Operação não encontrada.' };
    if (o.maeId) return { ok: false, msg: 'Uma operação-filha não pode ser mãe.' };
    if (ehMae(o)) return { ok: false, msg: 'Esta operação já é um contêiner compartilhado.' };
    o.papel = 'mae'; if (o.cliente) o.clienteAnterior = o.cliente; o.cliente = '';
    return { ok: true, op: o };
  }
  function desfazerMae(db, id) {
    const o = (db.ops || []).find(x => x && x.id === id);
    if (!ehMae(o)) return { ok: false, msg: 'Esta operação não é um contêiner compartilhado.' };
    if (filhasDe(db, id).length) return { ok: false, msg: 'Desligue as filhas antes.' };
    delete o.papel; if (o.clienteAnterior) { o.cliente = o.clienteAnterior; delete o.clienteAnterior; }
    return { ok: true, op: o };
  }
  /** Próximo código livre da filha: OP27 → OP27.1, OP27.2... */
  function proximoCodigoFilha(db, maeId) {
    const usados = new Set((db.ops || []).map(o => o && codigoOp(o.id))); let n = 1;
    while (usados.has(codigoOp(maeId + '.' + n))) n++;
    return codigoOp(maeId + '.' + n);
  }
  function criarFilha(db, maeId, dados, por, agora, modeloChecklist) {
    const m = (db.ops || []).find(x => x && x.id === maeId), d = dados || {}, t = agora || new Date().toISOString();
    if (!ehMae(m)) return { ok: false, msg: 'A operação-mãe não foi encontrada.' };
    const id = codigoOp(d.id) || proximoCodigoFilha(db, maeId);
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._\/-]*$/u.test(id)) return { ok: false, msg: 'Use só letras, números, espaço, ponto, traço e barra no código.' };
    if ((db.ops || []).some(x => x && codigoOp(x.id) === id)) return { ok: false, msg: `Já existe a operação ${id}.` };
    if (!String(d.cliente || '').trim()) return { ok: false, msg: 'Informe o cliente da filha.' };
    const f = { _id: novoId(), id, maeId, cliente: String(d.cliente).trim(), nome: String(d.nome || '').trim(), resp: d.resp || m.resp || '', status: 'contrato', statusEm: t, statusPor: por || '', prox: '', obs: '', criadaEm: t };
    ['m3', 'pesoKg', 'fobUSD'].forEach(k => { if (+d[k] > 0) f[k] = +d[k]; });
    if (d.quoteId) f.quoteId = d.quoteId;
    db.ops.push(f);
    if (modeloChecklist && db.checklists) db.checklists[id] = modeloChecklist.filter(([, titulo]) => ITEM_DA_FILHA.test(titulo)).map(([fase, titulo]) => ({ fase, titulo, status: 'pendente', coletadoPor: '', revisadoPor: '' }));
    if (Array.isArray(db.opStatusHist)) db.opStatusHist.push({ _id: novoId(), op: id, de: '', para: 'contrato', em: t, por: por || '', tipo: 'mudanca', origem: 'hub2', motivo: 'Filha do contêiner ' + maeId });
    sincronizarMaes(db, por, t);
    return { ok: true, op: f };
  }
  /** Desliga a filha do contêiner: ela volta a ser uma operação comum, e os dados copiados ficam nela. */
  function desligarFilha(db, id) {
    const f = (db.ops || []).find(x => x && x.id === id);
    if (!f || !f.maeId) return { ok: false, msg: 'Esta operação não é filha de um contêiner.' };
    delete f.maeId;
    return { ok: true, op: f };
  }

  /** Soma das filhas, para a linha e a aba do contêiner. A mãe não tem lançamento próprio e nunca entra nos totais gerais. */
  function consolidadoDaMae(db, id, resultados) {
    const res = resultados || Object.fromEntries(resultadoPorOp(db, 'todas').map(r => [r.op, r])), filhas = filhasDe(db, id).map(o => Object.assign({ op: o.id, cliente: o.cliente || '', receita: 0, despesa: 0, resultado: 0, saldoReceber: 0 }, res[o.id] || {}, { op: o.id, cliente: o.cliente || '' }));
    const soma = k => filhas.reduce((a, f) => a + (+f[k] || 0), 0), despesa = soma('despesa'), resultado = soma('resultado');
    return { filhas, receita: soma('receita'), despesa, resultado, saldoReceber: soma('saldoReceber'), rr: soma('rr'), dr: soma('dr'), caixa: soma('caixa'), margem: soma('receita') ? resultado / soma('receita') : null };
  }
  /** A pesquisa do Financeiro também acha pelo cliente da operação. */
  function lancBatePesquisa(db, l, q) {
    const o = (db.ops || []).find(x => x && x.id === l.op);
    return [l.desc, l.op, l.categoria, l.por, String(l.valor), o && o.cliente].join(' ').toLowerCase().includes(q);
  }

  /* ---------- Código e exclusão da operação ---------- */
  const codigoOp = v => String(v == null ? '' : v).trim().toUpperCase();
  /** O que fica ligado à operação: é o que a tela mostra antes de renomear ou excluir. */
  function ligadosDaOp(db, id) {
    const de = l => l && String(l.op || '').trim() === String(id).trim();
    const fin = (db.fin || []).filter(de);
    return { fin: fin.length, realizados: fin.filter(realizado).length, valor: fin.reduce((a, l) => a + (+l.valor || 0), 0), docs: (db.docs || []).filter(de).length, notas: (db.hubNFe || []).filter(n => n && String(n.op || '').trim() === String(id).trim() && ['autorizada', 'autorizado'].includes(String(n.status || '').toLowerCase())).length,
      notasAbertas: (db.hubNFe || []).filter(n => n && String(n.op || '').trim() === String(id).trim() && !/cancel|rejeit|deneg|inutiliz/i.test(String(n.status || ''))).length,
      previstos: fin.filter(l => !realizado(l)).length };
  }
  /** Por que a operação não pode ser excluída. Vazio: pode. */
  function bloqueiosExclusao(db, id) {
    const g = ligadosDaOp(db, id), out = [];
    if ((db.ops || []).some(x => x && x.maeId === id)) out.push('Este contêiner ainda tem operações-filhas: exclua ou desligue as filhas antes.');
    if (g.realizados) out.push(`Tem ${g.realizados} lançamento(s) já realizado(s) no Financeiro.`);
    if (g.docs) out.push(`Tem ${g.docs} documento(s): exclua os documentos antes.`);
    if (g.notasAbertas) out.push(`Tem ${g.notasAbertas} NF-e registrada(s).`);
    return out;
  }
  /**
   * Troca o código da operação em tudo o que aponta para ela: lançamentos, documentos, recorrências,
   * histórico, câmbio, notas, tarefas, itens da DUIMP, checklist e cotação. Texto escrito à mão, como
   * "Frete OP14" numa descrição, não muda. Devolve { ok, para, alterados } ou { ok: false, msg }.
   */
  function renomearOperacao(db, de, para, por, agora) {
    const o = (db.ops || []).find(x => x && x.id === de), novo = codigoOp(para);
    if (!o) return { ok: false, msg: 'Operação não encontrada.' };
    if (!novo) return { ok: false, msg: 'Informe o novo código.' };
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._\/-]*$/u.test(novo)) return { ok: false, msg: 'Use só letras, números, espaço, ponto, traço e barra.' };
    if (novo === de) return { ok: false, msg: 'O código é o mesmo.' };
    if ((db.ops || []).some(x => x && x !== o && codigoOp(x.id) === novo)) return { ok: false, msg: `Já existe a operação ${novo}.` };
    const antigo = String(de).trim(), t = agora || new Date().toISOString();
    let alterados = 0;
    const trocar = r => {
      if (Array.isArray(r)) return r.forEach(trocar);
      if (!r || typeof r !== 'object') return;
      Object.keys(r).forEach(k => {
        if ((k === 'op' || k === 'opId' || k === 'maeId') && typeof r[k] === 'string' && r[k].trim() === antigo) { r[k] = novo; alterados++; }
        else if (r[k] && typeof r[k] === 'object') trocar(r[k]);
      });
    };
    COLECOES_SYNC.forEach(k => trocar(db[k]));
    Object.values(db.quotes || {}).forEach(q => {
      if (!q) return;
      if (q.fields && codigoOp(q.fields.opNum) === codigoOp(de)) q.fields.opNum = novo;
      if (Array.isArray(q.clientes)) q.clientes.forEach(c => { if (c && codigoOp(c.opNum) === codigoOp(de)) c.opNum = novo; });
    });
    (db.qindex || []).forEach(e => { if (e && typeof e.label === 'string' && e.label.startsWith(antigo + ' ·')) e.label = novo + e.label.slice(antigo.length); });
    /* A chave antiga fica vazia, não apagada: o servidor une objetos por chave e a traria de volta. */
    if (db.checklists && db.checklists[de]) { db.checklists[novo] = db.checklists[de]; db.checklists[de] = []; }
    o.id = novo;
    o.codigosAnteriores = (o.codigosAnteriores || []).concat([de]);
    if (Array.isArray(db.opStatusHist)) db.opStatusHist.push({ _id: novoId(), op: novo, de: '', para: '', em: t, por: por || '', tipo: 'renomeacao', origem: 'hub2', motivo: `Código alterado de ${de} para ${novo}` });
    return { ok: true, para: novo, alterados };
  }
  /**
   * Só sai operação sem lançamento realizado, documento ou NF-e. Lançamento previsto vai para `moverPara`,
   * se informada; sem ela, fica no Financeiro com o código preservado. Tudo fica no histórico.
   */
  function excluirOperacao(db, id, por, agora, opcoes) {
    if (!(db.ops || []).some(x => x && x.id === id)) return { ok: false, msg: 'Operação não encontrada.' };
    const bloq = bloqueiosExclusao(db, id);
    if (bloq.length) return { ok: false, msg: bloq.join(' '), bloqueios: bloq };
    const dest = opcoes && opcoes.moverPara, t = agora || new Date().toISOString();
    if (dest && (dest === id || !(db.ops || []).some(x => x && x.id === dest))) return { ok: false, msg: 'A operação de destino não existe.' };
    const g = ligadosDaOp(db, id);
    if (dest) (db.fin || []).forEach(l => { if (l && String(l.op || '').trim() === String(id).trim()) { l.op = dest; l.movidoDe = id; } });
    db.ops = db.ops.filter(x => !(x && x.id === id));
    if (Array.isArray(db.opStatusHist)) db.opStatusHist.push({ _id: novoId(), op: id, de: '', para: '', em: t, por: por || '', tipo: 'exclusao', origem: 'hub2',
      motivo: !g.fin ? 'sem lançamentos vinculados' : dest ? `${g.fin} lançamento(s) previsto(s) movido(s) para ${dest} — ${fmtBRL(g.valor)}` : `${g.fin} lançamento(s) previsto(s) preservado(s) no Financeiro — ${fmtBRL(g.valor)}` });
    return { ok: true, ligados: g, movidos: dest ? g.fin : 0 };
  }

  /** Tira o documento da lista. Se ele era a versão nova de outro, a versão anterior volta a aparecer. */
  function excluirDocumento(db, id) {
    const d = (db.docs || []).find(x => x && x._id === id); if (!d) return null;
    db.docs = db.docs.filter(x => x !== d);
    db.docs.forEach(x => { if (x && x.substituidoPor === id) delete x.substituidoPor; });
    return d;
  }

  /** % do checklist documental (aprovado ou N/A contam como feito). */
  function checklistPct(db, opId) {
    const l = (db.checklists || {})[opId];
    if (!Array.isArray(l) || !l.length) return null;
    return Math.round(l.filter(i => i && (i.status === 'aprovado' || i.status === 'na')).length / l.length * 100);
  }

  /* ---------- Financeiro ---------- */

  const ehReceita = l => l && l.tipo === 'Receita';
  const valorDe = l => +(l && l.valor) || 0;
  const vencDe = l => soData((l && (l.vencimento || l.data)) || '');
  const mesDe = iso => soData(iso).slice(0, 7);
  const realizado = l => l && l.status === 'Realizado';
  const transferencia = l => !!(l && (l.transf || l.categoria === 'Transferência'));
  const empresaOk = (l, emp) => !emp || emp === 'todas' || (l.empresa || 'WindGate') === emp;

  /** Painel do mês: a receber, recebido, a pagar, pago, vencidos e saldo. */
  function painelMes(db, mes, empresa, hoje) {
    const h = hoje || hojeISO();
    const out = { receber: 0, recebido: 0, pagar: 0, pago: 0, vencidoReceber: 0, vencidoPagar: 0, qtdPagar: 0, qtdReceber: 0 };
    (db.fin || []).forEach(l => {
      if (!l || transferencia(l) || !empresaOk(l, empresa)) return;
      const v = valorDe(l), venc = vencDe(l), feito = realizado(l);
      const mesConta = feito ? mesDe(l.liquidadoEm || venc) : mesDe(venc);
      if (!feito && venc < h) { if (ehReceita(l)) out.vencidoReceber += v; else out.vencidoPagar += v; }
      if (mesConta !== mes) return;
      if (ehReceita(l)) { if (feito) out.recebido += v; else { out.receber += v; out.qtdReceber++; } }
      else { if (feito) out.pago += v; else { out.pagar += v; out.qtdPagar++; } }
    });
    out.resultadoPrevisto = (out.receber + out.recebido) - (out.pagar + out.pago);
    out.resultadoRealizado = out.recebido - out.pago;
    return out;
  }

  /** Contas em aberto num intervalo de vencimento (inclui vencidas antes dele). */
  function contasAbertas(db, tipo, ate, empresa) {
    return (db.fin || []).filter(l => l && !realizado(l) && !transferencia(l) && empresaOk(l, empresa)
      && (tipo === 'Receita' ? ehReceita(l) : !ehReceita(l)) && (!ate || vencDe(l) <= ate))
      .sort((a, b) => vencDe(a).localeCompare(vencDe(b)));
  }

  /* DRE gerencial por competência (mês do vencimento). Transferências entre
     empresas não são receita nem despesa; empréstimos são movimento de caixa,
     mostrados à parte, fora do resultado. */
  const ehImposto = l => /imposto/i.test(l.categoria || '');
  const ehEmprestimo = l => /empr[eé]stimo/i.test(l.categoria || '');
  const daOperacao = l => !!(l.op && l.op !== 'WindGate');

  function dre(db, mes, empresa, aliqIR) {
    const ir = aliqIR == null ? 0 : aliqIR;   // DRE interna sem IRPJ/CSLL (Samir, 18/11): lucro por sócio = lucro antes do IR ÷ 2
    const z = () => ({ prev: 0, real: 0 });
    const L = { receitaOps: z(), receitaOutras: z(), impostosOps: z(), custoOps: z(), despesasFixas: z(), impostosGerais: z(), emprestimosEntrada: z(), emprestimosSaida: z() };
    (db.fin || []).forEach(l => {
      if (!l || transferencia(l) || !empresaOk(l, empresa) || mesDe(vencDe(l)) !== mes) return;
      const v = valorDe(l), col = realizado(l) ? 'real' : 'prev';
      let linha;
      if (ehEmprestimo(l)) linha = ehReceita(l) ? 'emprestimosEntrada' : 'emprestimosSaida';
      else if (ehReceita(l)) linha = daOperacao(l) ? 'receitaOps' : 'receitaOutras';
      else if (ehImposto(l)) linha = daOperacao(l) ? 'impostosOps' : 'impostosGerais';
      else linha = daOperacao(l) ? 'custoOps' : 'despesasFixas';
      L[linha][col] += v;
    });
    const tot = k => L[k].prev + L[k].real;
    const receita = tot('receitaOps') + tot('receitaOutras');
    const lucroBruto = receita - tot('impostosOps') - tot('custoOps');
    const lair = lucroBruto - tot('despesasFixas') - tot('impostosGerais');
    const irEst = lair > 0 ? lair * ir : 0;
    return { linhas: L, receita, lucroBruto, lair, ir: irEst, lucroLiquido: lair - irEst, porSocio: lair / 2,
      realizadoPct: receita ? (L.receitaOps.real + L.receitaOutras.real) / receita : 0 };
  }

  /** Resultado de cada operação: receita e despesa previstas/realizadas. */
  function resultadoPorOp(db, empresa) {
    const m = {};
    (db.fin || []).forEach(l => {
      if (!l || !daOperacao(l) || transferencia(l) || ehEmprestimo(l) || !empresaOk(l, empresa)) return;
      const o = m[l.op] = m[l.op] || { op: l.op, rp: 0, rr: 0, dp: 0, dr: 0 };
      const v = valorDe(l);
      if (ehReceita(l)) { if (realizado(l)) o.rr += v; else o.rp += v; }
      else { if (realizado(l)) o.dr += v; else o.dp += v; }
    });
    return Object.values(m).map(o => {
      const rec = o.rp + o.rr, desp = o.dp + o.dr;
      return Object.assign(o, { receita: rec, despesa: desp, resultado: rec - desp, margem: rec ? (rec - desp) / rec : null,   // margem s/ receita (lucro ÷ receita); s/ custo só na cotação
        saldoReceber: o.rp, caixa: o.rr - o.dr });
    }).sort((a, b) => String(b.op).localeCompare(String(a.op), 'pt-BR', { numeric: true }));
  }

  /** Fluxo de caixa projetado por semana (contas em aberto + realizado). */
  function fluxoSemanal(db, inicio, semanas, empresa, comVencidos) {
    const out = [];
    const venc = { de: '0000-01-01', ate: '', entra: 0, sai: 0, vencido: true };
    for (let i = 0; i < semanas; i++) {
      const ini = new Date(inicio + 'T12:00:00'); ini.setDate(ini.getDate() + i * 7);
      const fim = new Date(ini); fim.setDate(fim.getDate() + 6);
      out.push({ de: ini.toISOString().slice(0, 10), ate: fim.toISOString().slice(0, 10), entra: 0, sai: 0 });
    }
    (db.fin || []).forEach(l => {
      if (!l || transferencia(l) || !empresaOk(l, empresa) || realizado(l)) return;
      const d = vencDe(l); const s = d < inicio ? (comVencidos ? venc : null) : out.find(x => d >= x.de && d <= x.ate);
      if (!s) return;
      if (ehReceita(l)) s.entra += valorDe(l); else s.sai += valorDe(l);
    });
    return comVencidos ? [venc].concat(out) : out;
  }

  /* Lançamento fixo: série (modelo) + uma ocorrência por mês, igual ao sistema atual. */
  const FIN_REC_TOTAL_PADRAO = 12;
  function mesSoma(mesRef, n) {
    const p = String(mesRef).split('-');
    const t = (parseInt(p[0], 10) * 12) + (parseInt(p[1], 10) - 1) + (n | 0);
    return String(Math.floor(t / 12)).padStart(4, '0') + '-' + String((t % 12) + 1).padStart(2, '0');
  }
  function vencDoMes(mesRef, dia) {
    const p = String(mesRef).split('-');
    const max = new Date(parseInt(p[0], 10), parseInt(p[1], 10), 0).getDate();
    return mesRef + '-' + String(Math.min(Math.max(parseInt(dia, 10) || 1, 1), max)).padStart(2, '0');
  }
  function novaSerie(db, campos, total, primeiraRealizada, hoje) {
    const venc = campos.vencimento;
    const serie = { _id: novoId(), tipo: campos.tipo, empresa: campos.empresa, op: campos.op || 'WindGate', categoria: campos.categoria || '',
      desc: campos.desc || '', valor: +campos.valor || 0, dia: parseInt(String(venc).slice(8, 10), 10) || 1, inicio: mesDe(venc),
      total: Math.max(1, Math.min(120, parseInt(total, 10) || FIN_REC_TOTAL_PADRAO)), por: campos.por || '',
      criadaEm: hoje || hojeISO(), encerradaEm: null, renovadaEm: null };
    db.finRec.push(serie);
    const ocs = [];
    for (let i = 1; i <= serie.total; i++) {
      const mesRef = mesSoma(serie.inicio, i - 1), v = vencDoMes(mesRef, serie.dia);
      ocs.push({ _id: novoId(), recId: serie._id, recIdx: i, recTot: serie.total, mesRef, data: v, vencimento: v, op: serie.op,
        tipo: serie.tipo, categoria: serie.categoria, fixo: true, desc: serie.desc, valor: serie.valor, empresa: serie.empresa,
        status: 'Previsto', liquidadoEm: null, valorPago: null, valorPrevisto: null, comp: '', nf: '', por: serie.por });
    }
    if (primeiraRealizada && ocs.length) Object.assign(ocs[0], { status: 'Realizado', liquidadoEm: campos.liquidadoEm || ocs[0].vencimento, comp: campos.comp || '', nf: campos.nf || '' });
    db.fin.unshift(...ocs);
    return serie;
  }

  /** Dar baixa: mesma semântica do sistema atual (valor = o que foi pago). A diferença para o previsto fica guardada como juros/multa ou desconto. */
  function realizar(l, valorPago, data, hoje) {
    const prev = l.valorPrevisto != null ? +l.valorPrevisto : valorDe(l);
    l.status = 'Realizado';
    l.liquidadoEm = data || hoje || hojeISO();
    l.valorPago = valorPago > 0 ? +(+valorPago).toFixed(2) : prev;
    l.valorPrevisto = l.valorPago !== prev ? prev : null;
    l.valor = l.valorPago;
    const dif = +(l.valorPago - prev).toFixed(2);
    if (Math.abs(dif) >= 0.005) l.diferencaBaixa = { tipo: dif > 0 ? 'juros' : 'desconto', valor: Math.abs(dif) }; else delete l.diferencaBaixa;
    return l;
  }
  /** Conta fixa: o vencimento fica no mês dela. Devolve a data que vale e se mudou o que foi digitado, para a tela avisar. */
  function vencimentoDaFixa(mesRef, digitado) {
    const d = soData(digitado); if (!mesRef || !ehISO(d)) return { venc: d, ajustado: false };
    const v = vencDoMes(mesRef, d.slice(8, 10));
    return { venc: v, ajustado: v !== d };
  }

  /* ---------- Alertas da Torre de Controle ---------- */

  function alertas(db, hoje) {
    const h = hoje || hojeISO();
    const out = [];
    (db.ops || []).filter(ativa).forEach(o => {
      if (o.status === 'travada') out.push({ nivel: 'critico', op: o.id, titulo: `${o.id} está travada`, detalhe: o.prox || o.obs || 'Sem próxima ação definida' });
      const p = prazoInfo(db, o, h);
      if (p.sit === 'atrasado') out.push({ nivel: 'critico', op: o.id, titulo: `${o.id} · ${stMeta(o.status).l} há ${p.dias} dias`, detalhe: `Prazo-alvo de ${p.alvo} dias, ${p.atraso} de atraso` });
      const eta = soData(o.eta);
      if (ehISO(eta) && ['embarcado', 'container_enviado_porto'].includes(o.status)) {
        const d = diasEntre(h, eta);
        if (d != null && d >= 0 && d <= 10) {
          const pct = checklistPct(db, o.id);
          out.push({ nivel: pct != null && pct < 60 ? 'atencao' : 'info', op: o.id, titulo: `${o.id} chega em ${d} dia(s)`, detalhe: `ETA ${eta.split('-').reverse().join('/')}` + (pct != null ? ` · documentos ${pct}%` : '') });
        }
      }
    });
    const vencidas = (db.fin || []).filter(l => l && !realizado(l) && !transferencia(l) && vencDe(l) && vencDe(l) < h);
    const vr = vencidas.filter(ehReceita), vp = vencidas.filter(l => !ehReceita(l));
    if (vr.length) out.push({ nivel: 'atencao', titulo: `${vr.length} recebimento(s) vencido(s)`, detalhe: 'Cobrar o cliente ou dar baixa', tela: 'fin' });
    if (vp.length) out.push({ nivel: 'atencao', titulo: `${vp.length} pagamento(s) vencido(s) sem baixa`, detalhe: 'Conferir se já foi pago', tela: 'fin' });
    const ordem = { critico: 0, atencao: 1, info: 2 };
    return out.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
  }


  /* ---------- Perfis e permissões (Torre por função) ---------- */
  /* Cada pessoa tem um perfil; o perfil define o que ela pode ver e fazer.
     fin.ver = painel, DRE, contas e resultado · fin.lancar = registrar e dar baixa
     fin.excluir · fin.autorizar = autorizar pagamento · fin.resultado = margem por operação
     equipe.ver = desempenho da equipe · recado.outros = fixar recado na torre de outra pessoa
     torre.outros = montar a torre de outra pessoa · meta.editar = meta do mês
     fiscal.total = fechamento completo: liberar o pacote com pendências e definir os motivos sem nota
     nfe.ver = ver as NF-e emitidas · nfe.emitir = montar, conferir, transmitir, cancelar e corrigir NF-e
     (só Operações e o contador emitem; a diretoria acompanha) */
  const PERFIS = {
    diretoria: { nome: 'Diretoria', foco: 'Visão do todo, caixa, aprovações e desempenho da equipe',
      caps: ['fin.ver', 'fin.lancar', 'fin.excluir', 'fin.autorizar', 'fin.resultado', 'equipe.ver', 'recado.outros', 'torre.outros', 'meta.editar', 'docs.revisar', 'rh.ver', 'cultura.editar', 'crm.ver', 'crm.valores', 'pedidos.ver', 'fiscal.ver', 'fiscal.editar', 'fiscal.total', 'chat.aviso', 'dash.fin', 'sourcing.ver', 'reuniao.editar', 'nfe.ver'],
      torre: ['excecoes', 'resumo', 'aprovacoes', 'vendas', 'caixa', 'equipe', 'etapas', 'alertas', 'recados', 'operacoes'] },
    operacoes: { nome: 'Diretor de Operações · Financeiro', foco: 'Operações, revisão de documentos, custos, cotações e pagamentos',
      caps: ['fin.ver', 'fin.lancar', 'fin.excluir', 'fin.resultado', 'equipe.ver', 'recado.outros', 'docs.revisar', 'crm.ver', 'crm.valores', 'pedidos.ver', 'fiscal.ver', 'fiscal.editar', 'chat.aviso', 'dash.fin', 'sourcing.ver', 'reuniao.editar', 'nfe.ver', 'nfe.emitir'],
      torre: ['excecoes', 'resumo', 'revisar', 'vendas', 'pagar', 'caixa', 'etapas', 'alertas', 'equipe', 'tarefas', 'recados', 'operacoes'] },
    frete: { nome: 'Frete, Tracking & Lançamentos', foco: 'Fretes, embarques, tracking e lançamentos do financeiro',
      caps: ['fin.ver', 'fin.lancar', 'sourcing.ver', 'fiscal.ver', 'fiscal.editar', 'fiscal.total', 'nfe.ver'],
      torre: ['excecoes', 'resumo', 'fretes', 'transito', 'lancar', 'tarefas', 'recados', 'alertas', 'etapas'] },
    rh: { nome: 'Pessoas & Cultura (RH)', foco: 'Desenvolvimento da equipe, cultura, comunicação interna e ponto',
      caps: ['equipe.ver', 'rh.ver', 'chat.aviso', 'recado.outros', 'cultura.editar', 'reuniao.editar'], torre: ['equipe', 'recados', 'tarefas', 'alertas'], restrito: true },
    contador: { nome: 'Contabilidade (acesso externo)', foco: 'Notas fiscais e extratos do trimestre para a apuração',
      caps: ['fiscal.ver', 'nfe.ver', 'nfe.emitir'], torre: [], externo: true },
    documentos: { nome: 'Documentação & Atendimento', foco: 'Documentos das operações e contato com clientes',
      caps: ['crm.ver', 'pedidos.ver', 'sourcing.ver'],
      torre: ['excecoes', 'resumo', 'coletar', 'clientes', 'vendas', 'tarefas', 'recados', 'alertas', 'etapas', 'operacoes'] }
  };
  const PERFIL_PADRAO = { samir: 'diretoria', davi: 'operacoes', matheus: 'frete', ivina: 'documentos', pedro: 'contador', oneide: 'rh' };
  function perfilDe(db, k) {
    const u = (db && db.users && db.users[k]) || {};
    const id = (u.perfilHub && PERFIS[u.perfilHub]) ? u.perfilHub : PERFIL_PADRAO[k] || (u.fin ? 'operacoes' : 'documentos');
    return Object.assign({ id }, PERFIS[id]);
  }
  const pode = (db, k, cap) => perfilDe(db, k).caps.includes(cap);

  /* Painéis da torre: quem pode ter cada um (cap exigida). */
  const PAINEIS = {
    excecoes: { t: 'O que precisa de ação agora' },
    resumo: { t: 'Números do dia' }, etapas: { t: 'Operações por etapa' }, operacoes: { t: 'Operações ativas' },
    alertas: { t: 'Alertas' }, recados: { t: 'Recados e prioridades' }, tarefas: { t: 'Minhas tarefas' },
    coletar: { t: 'Documentos a coletar' }, revisar: { t: 'Documentos aguardando revisão', cap: 'docs.revisar' },
    clientes: { t: 'Clientes a atualizar' }, fretes: { t: 'Frete e embarque' }, transito: { t: 'Em trânsito e chegadas' },
    lancar: { t: 'A lançar e conferir', cap: 'fin.lancar' }, pagar: { t: 'Pagamentos da semana', cap: 'fin.ver' },
    caixa: { t: 'Caixa: a receber e a pagar', cap: 'fin.ver' }, aprovacoes: { t: 'Aguardando sua aprovação', cap: 'fin.autorizar' },
    equipe: { t: 'Desempenho da equipe', cap: 'equipe.ver' },
    vendas: { t: 'Vendas: minhas próximas ações', cap: 'crm.ver' }
  };
  function paineisPermitidos(db, k) { return Object.keys(PAINEIS).filter(id => !PAINEIS[id].cap || pode(db, k, PAINEIS[id].cap)); }
  /** Torre salva da pessoa (se houver), sempre limitada ao que o perfil permite. */
  function torreDe(db, k) {
    const ok = new Set(paineisPermitidos(db, k));
    const salva = db && db.hubPainel && db.hubPainel[k] && Array.isArray(db.hubPainel[k].paineis) ? db.hubPainel[k].paineis : null;
    // A fila de exceções entra no topo de toda torre salva antes de ela existir.
    const lista = salva && !salva.includes('excecoes') && !db.hubPainel[k].semExcecoes ? ['excecoes'].concat(salva) : (salva || perfilDe(db, k).torre);
    return lista.filter(id => ok.has(id));
  }

  /* Desempenho do mês por pessoa (nome curto, como o sistema grava). */
  function desempenho(db, nome, mes, hoje) {
    const h = hoje || hojeISO(), m = mes || h.slice(0, 7);
    const no = d => String(d || '').slice(0, 7) === m;
    const etapas = (db.opStatusHist || []).filter(x => x && x.por === nome && no(x.em) && x.tipo !== 'correcao' && x.tipo !== 'herdada').length;
    let coletados = 0, revisados = 0;
    Object.values(db.checklists || {}).forEach(l => (Array.isArray(l) ? l : []).forEach(it => {
      if (!it) return;
      if (it.coletadoPor === nome && (it.coletadoEm ? no(it.coletadoEm) : false)) coletados++;
      if (it.revisadoPor === nome && (it.revisadoEm ? no(it.revisadoEm) : false)) revisados++;
    }));
    const lanc = (db.fin || []).filter(l => l && l.por === nome && no(l.criadoEm || l.data)).length;
    const baixas = (db.fin || []).filter(l => l && l.baixaPor === nome && no(l.liquidadoEm)).length;
    const tarefas = (db.agendaTasks || []).filter(t => t && t.resp === nome);
    const feitas = tarefas.filter(t => t.status === 'feita' && no(t.doneAt)).length;
    /* Quem lança (perfil frete: Matheus): lançamento vencido sem baixa nem aviso ao Samir conta como tarefa atrasada. */
    const k = Object.keys(db.users || {}).find(x => ((db.users[x] || {}).nome || x) === nome || x === String(nome || '').toLowerCase());
    const lancVenc = k && perfilDe(db, k).id === 'frete' ? (db.fin || []).filter(l => l && !realizado(l) && !transferencia(l) && !l.cobradoSamirEm && vencDe(l) && vencDe(l) < h).length : 0;
    const atrasadas = tarefas.filter(t => t.status !== 'feita' && t.prazo && t.prazo < h).length + lancVenc;
    const opsResp = (db.ops || []).filter(o => o && ativa(o) && String(o.resp || '').split(/[\s/,]+/).includes(nome));
    const opsAtrasadas = opsResp.filter(o => prazoInfo(db, o, h).sit === 'atrasado').length;
    return { nome, etapas, coletados, revisados, lanc, baixas, feitas, atrasadas, ops: opsResp.length, opsAtrasadas };
  }
  /** Data do contrato da operação: a entrada em Contrato no histórico; sem ela, a criação. */
  function dataContratoDaOp(db, o) {
    if (!o) return '';
    const h = (db.opStatusHist || []).filter(x => x && x.op === o.id && x.para === 'contrato').map(x => String(x.em || '').slice(0, 10)).filter(ehISO).sort();
    return h[0] || (ehISO(String(o.criadaEm || '').slice(0, 10)) ? String(o.criadaEm).slice(0, 10) : '');
  }
  /** ETA nunca antes do contrato (ex.: OP25 com 04/01/2026 em vez de 2027). Devolve o motivo, ou ''. */
  function etaInvalida(db, o, eta) {
    const e = String(eta == null ? (o && o.eta) || '' : eta).slice(0, 10); if (!ehISO(e)) return '';
    const c = dataContratoDaOp(db, o);
    return c && e < c ? `ETA ${dataBR(e)} é anterior ao contrato (${dataBR(c)}). Confira o ano.` : '';
  }
  /** Importações fechadas no mês: operações que entraram em Contrato (ou além) neste mês. */
  function fechadasNoMes(db, mes) {
    const ids = new Set();
    (db.opStatusHist || []).forEach(x => { if (x && String(x.em || '').slice(0, 7) === mes && x.para === 'contrato') ids.add(x.op); });
    /* Criada no mês já com contrato: conta, desde que não seja operação antiga cadastrada agora (já entregue/concluída),
       estudo ou exportação, e não tenha entrado em contrato em outro mês. (Conferência de 18/11: "21/2 · 1050%".) */
    const contratoEmOutroMes = new Set((db.opStatusHist || []).filter(x => x && x.para === 'contrato' && String(x.em || '').slice(0, 7) !== mes).map(x => x.op));
    (db.ops || []).forEach(o => { if (o && String(o.criadaEm || '').slice(0, 7) === mes && o.status && !['cotacao', 'travada', 'entregue', 'concluida'].includes(o.status) && !/^(ESTUDO|EXPO)/i.test(o.id || '') && !contratoEmOutroMes.has(o.id)) ids.add(o.id); });
    /* Já entregue/concluída e passou por contrato neste mês: é operação antiga sendo cadastrada etapa por etapa. */
    (db.ops || []).filter(o => o && (ehMae(o) || /^(ESTUDO|EXPO)/i.test(o.id || '') || ['entregue', 'concluida'].includes(o.status))).forEach(o => ids.delete(o.id));
    return [...ids];
  }
  function recadosPara(db, k, hoje) {
    const h = hoje || hojeISO();
    return (db.hubRecados || []).filter(r => r && (r.para === 'todos' || r.para === k) && !(r.feito && r.feito[k]) && (!r.ate || r.ate >= h))
      .sort((a, b) => (b.prio === 'alta') - (a.prio === 'alta') || String(b.em).localeCompare(String(a.em)));
  }


  /* ---------- CRM & Funil ---------- */
  /* Fases do funil B2B de importação. `legado` é o rótulo que o sistema atual
     entende (crmOps.etapa), mantido em sincronia enquanto os dois convivem. */
  const CRM_FASES = [
    { k: 'lead', l: 'Lead', legado: 'Novo contato', prob: 0.10, sla: 1, c: '#5B6B8C', faz: 'Responder em até 24 h e entender o produto' },
    { k: 'qualificacao', l: 'Qualificação', legado: 'Novo contato', prob: 0.20, sla: 2, c: '#0E7C8C', faz: 'Confirmar CNPJ, contribuinte, volume, prazo e destino' },
    { k: 'cotacao', l: 'Estudo / Cotação', legado: 'Cotando', prob: 0.35, sla: 4, c: '#B7791F', faz: 'Preço FOB das fábricas, frete e custo de nacionalização' },
    { k: 'proposta', l: 'Proposta enviada', legado: 'Proposta enviada', prob: 0.50, sla: 3, c: '#0046AD', faz: 'Follow-up com o cliente' },
    { k: 'negociacao', l: 'Negociação', legado: 'Negociação', prob: 0.70, sla: 5, c: '#CE0058', faz: 'Ajustar condições e fechar o contrato' },
    { k: 'ganho', l: 'Ganho', legado: 'Fechado', prob: 1, sla: null, c: '#0F8A5F' },
    { k: 'perdido', l: 'Perdido', legado: 'Perdido', prob: 0, sla: null, c: '#8A94AD' }
  ];
  const CRM_ABERTAS = ['lead', 'qualificacao', 'cotacao', 'proposta', 'negociacao'];
  const CRM_ORIGENS = ['WhatsApp', 'Instagram', 'Indicação', 'Cliente da casa', 'Site', 'Feira / evento', 'Prospecção ativa', 'Tráfego pago', 'Rede do Valdir', 'Logcomex', 'Outro'];
  const CRM_MOTIVOS_PERDA = ['Preço', 'Prazo de entrega', 'Fechou com concorrente', 'Desistiu da compra', 'Sem retorno do cliente', 'Não qualificado (sem CNPJ / volume)', 'Produto inviável', 'Outro'];
  const CRM_ATIVIDADES = ['WhatsApp', 'Ligação', 'E-mail', 'Reunião', 'Nota'];
  const DE_LEGADO = { 'Novo contato': 'lead', 'Cotando': 'cotacao', 'Proposta enviada': 'proposta', 'Negociação': 'negociacao', 'Fechado': 'ganho', 'Perdido': 'perdido' };
  const faseMeta = k => CRM_FASES.find(f => f.k === k) || CRM_FASES[0];
  /** Fase do negócio: o campo novo `fase`, ou a etapa do sistema atual traduzida. */
  const faseDe = n => (n && CRM_FASES.some(f => f.k === n.fase)) ? n.fase : (DE_LEGADO[n && n.etapa] || 'lead');
  const negocioAberto = n => CRM_ABERTAS.includes(faseDe(n));
  const nomeCliente = c => c ? (c.empresa || c.nome || '') : '';

  /** Último movimento: atividade, mudança de fase ou edição. */
  function ultimoMovimento(n) {
    const ts = [n.faseEm, n.atualizadoEm, n.criadoEm].concat((n.atividades || []).map(a => a && a.em)).filter(Boolean).map(String).sort();
    return ts.length ? ts[ts.length - 1] : '';
  }
  function diasParado(n, hoje) { const u = ultimoMovimento(n); return u ? Math.max(0, diasEntre(soData(u), hoje || hojeISO())) : 0; }
  /** Situação do SLA da fase: ok, atencao (venceu hoje) ou atrasado. */
  function slaNegocio(n, hoje) {
    const f = faseMeta(faseDe(n)); if (!f.sla || !negocioAberto(n)) return { sit: 'ok', dias: 0, sla: null };
    const h = hoje || hojeISO();
    const px = n.proxData || n.prazo;
    if (px && px < h) return { sit: 'atrasado', dias: diasEntre(px, h), sla: f.sla, motivo: 'próxima ação vencida' };
    const d = diasParado(n, h);
    // Com próxima ação marcada para frente, o negócio está agendado, não parado.
    if (px && px > h) return { sit: 'ok', dias: d, sla: f.sla, motivo: '' };
    if (px && px === h) return { sit: 'atencao', dias: d, sla: f.sla, motivo: 'próxima ação é hoje' };
    return { sit: d > f.sla ? 'atrasado' : d === f.sla ? 'atencao' : 'ok', dias: d, sla: f.sla, motivo: d > f.sla ? `parado há ${d} dia(s)` : '' };
  }
  /** Score 0–100 do lead: quanto mais completo e quente, maior. */
  function scoreNegocio(db, n) {
    const c = (db.crm || []).find(x => x && x._id === n.clienteId) || {};
    let s = 0; const motivos = [];
    const soma = (v, m) => { s += v; motivos.push(m); };
    if (String(c.cnpj || '').replace(/\D/g, '').length === 14) soma(15, 'CNPJ');
    if (c.contribuinte === true || c.contribuinte === false) soma(10, 'contribuinte definido');
    if ((+n.valor || 0) >= 300000) soma(20, 'valor alto'); else if ((+n.valor || 0) >= 80000) soma(12, 'valor médio');
    if (['Indicação', 'Cliente da casa'].includes(n.origem)) soma(15, n.origem.toLowerCase());
    if (n.tipoPedido === 'direta') soma(10, 'produto conhecido');
    if (n.prazoCliente) soma(10, 'prazo definido');
    if ((db.ops || []).some(o => o && nomeCliente(c) && String(o.cliente || '').toLowerCase().includes(nomeCliente(c).toLowerCase().slice(0, 12)))) soma(10, 'já importou com a gente');
    const ult = ultimoMovimento(n); if (ult && diasEntre(soData(ult), hojeISO()) <= 3) soma(10, 'contato recente');
    s = Math.min(100, s);
    return { s, nivel: s >= 60 ? 'quente' : s >= 35 ? 'morno' : 'frio', motivos };
  }
  /** Indicadores do funil para o painel do CRM. */
  function indicadoresCrm(db, hoje, dias) {
    const h = hoje || hojeISO(), ini = (() => { const d = new Date(h + 'T12:00:00'); d.setDate(d.getDate() - (dias || 90)); return d.toISOString().slice(0, 10); })();
    const ns = (db.crmOps || []).filter(Boolean);
    const abertos = ns.filter(negocioAberto);
    const pipeline = abertos.reduce((a, n) => a + (+n.valor || 0), 0);
    const previsao = abertos.reduce((a, n) => a + (+n.valor || 0) * faseMeta(faseDe(n)).prob, 0);
    const fechadosPeriodo = ns.filter(n => ['ganho', 'perdido'].includes(faseDe(n)) && soData(n.fechadoEm || n.atualizadoEm) >= ini);
    const ganhos = fechadosPeriodo.filter(n => faseDe(n) === 'ganho');
    const conversao = fechadosPeriodo.length ? ganhos.length / fechadosPeriodo.length : null;
    const ticket = ganhos.length ? ganhos.reduce((a, n) => a + (+n.valor || 0), 0) / ganhos.length : null;
    const ciclos = ganhos.map(n => diasEntre(soData(n.criadoEm), soData(n.fechadoEm || n.atualizadoEm))).filter(x => x != null);
    const ciclo = ciclos.length ? Math.round(ciclos.reduce((a, b) => a + b, 0) / ciclos.length) : null;
    const parados = abertos.filter(n => slaNegocio(n, h).sit === 'atrasado');
    const porOrigem = {}, perdas = {};
    ns.forEach(n => { const o = n.origem || 'Não informado'; porOrigem[o] = porOrigem[o] || { total: 0, ganhos: 0 }; porOrigem[o].total++; if (faseDe(n) === 'ganho') porOrigem[o].ganhos++; });
    fechadosPeriodo.filter(n => faseDe(n) === 'perdido').forEach(n => { const m = n.motivoPerda || 'Não informado'; perdas[m] = (perdas[m] || 0) + 1; });
    return { abertos: abertos.length, pipeline, previsao, conversao, ganhos: ganhos.length, fechados: fechadosPeriodo.length, ticket, ciclo, parados, porOrigem, perdas };
  }
  /* Link rastreável da proposta. Cada abertura é um registro novo: uma gravação de outra pessoa nunca apaga a contagem. */
  function aberturasDaProposta(db, quoteId, clienteId) {
    const xs = (db.propostaAberturas || []).filter(a => a && a.quoteId === quoteId && (!clienteId || !a.clienteId || a.clienteId === clienteId)).sort((a, b) => String(a.em).localeCompare(String(b.em)));
    return { vezes: xs.length, primeira: xs.length ? xs[0].em : '', ultima: xs.length ? xs[xs.length - 1].em : '' };
  }
  /** "Proposta aberta em 06/11 14:32 (3 vezes)". */
  function textoAberturaProposta(a) {
    if (!a || !a.vezes) return '';
    const d = new Date(a.ultima), p = n => String(n).padStart(2, '0');
    return `Proposta aberta em ${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())} (${a.vezes} ${a.vezes === 1 ? 'vez' : 'vezes'})`;
  }
  /** Link enviado há 3 dias ou mais, sem nenhuma abertura, em negócio aberto: follow-up sugerido. */
  function followUpsProposta(db, hoje) {
    const h = hoje || hojeISO(), vistos = new Set(), out = [];
    (db.propostaLinks || []).filter(Boolean).forEach(l => {
      const chave = l.quoteId + '|' + (l.clienteId || ''); if (vistos.has(chave) || aberturasDaProposta(db, l.quoteId, l.clienteId).vezes) return;
      const dias = diasEntre(soData(l.criadoEm), h); if (dias == null || dias < 3) return;
      const n = (db.crmOps || []).find(x => x && x.quoteId === l.quoteId && (!l.clienteId || x.clienteCotId === l.clienteId));
      if (!n || !negocioAberto(n)) return;
      vistos.add(chave); out.push({ negocio: n, link: l, dias });
    });
    return out;
  }
  /** Muda a fase e aplica as automações: registro na linha do tempo, follow-up automático e rótulo legado. */
  function moverNegocio(n, fase, por, agora, extra) {
    const t = agora || new Date().toISOString(), de = faseDe(n), f = faseMeta(fase);
    if (de === fase) return n;
    n.fase = fase; n.etapa = f.legado; n.faseEm = t; n.atualizadoEm = t;
    n.atividades = (n.atividades || []).concat([{ _id: novoId(), tipo: 'Etapa', texto: `${faseMeta(de).l} → ${f.l}${extra && extra.motivo ? ' · ' + extra.motivo : ''}`, por: por || '', em: t, auto: true }]);
    const somaD = d => { const x = new Date(t); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
    if (fase === 'proposta') { n.prox = 'Follow-up da proposta com o cliente'; n.proxData = somaD(2); }
    else if (fase === 'negociacao') { n.prox = 'Retorno sobre as condições negociadas'; n.proxData = somaD(3); }
    else if (fase === 'cotacao') { n.prox = n.tipoPedido === 'estudo' ? 'Pesquisa de fábricas para o estudo' : 'Preço FOB, frete e custo de nacionalização'; n.proxData = somaD(f.sla); }
    else if (fase === 'qualificacao') { n.prox = 'Confirmar CNPJ, contribuinte, volume e prazo'; n.proxData = somaD(f.sla); }
    if (fase === 'ganho' || fase === 'perdido') { n.fechadoEm = t; n.prox = ''; n.proxData = ''; }
    if (fase === 'perdido') n.motivoPerda = (extra && extra.motivo) || n.motivoPerda || '';
    n.prazo = n.proxData || '';
    return n;
  }
  /** Negócio ganho vira operação: mesma numeração, checklist padrão e recebimentos previstos (opcional). */
  function ganharNegocio(db, n, opts) {
    const o = opts || {}, t = o.agora || new Date().toISOString(), hoje = t.slice(0, 10);
    const c = (db.crm || []).find(x => x && x._id === n.clienteId) || {};
    const nums = (db.ops || []).map(x => parseInt(String(x && x.id).replace(/\D/g, ''), 10)).filter(x => isFinite(x));
    const id = o.opId || ('OP' + ((nums.length ? Math.max(...nums) : 0) + 1));
    if ((db.ops || []).some(x => x && x.id === id)) throw new Error('Já existe a operação ' + id);
    const op = { _id: novoId(), id, nome: n.titulo || '', cliente: nomeCliente(c), status: 'contrato', statusEm: t, criadaEm: t, resp: o.resp || n.resp || '', prox: 'Assinar contrato e pagar sinal à fábrica', obs: '', crmNegocioId: n._id, statusPor: o.por || '' };
    db.ops.unshift(op);
    db.opStatusHist.push({ _id: novoId(), op: id, de: '', para: 'contrato', em: t, por: o.por || '', tipo: 'mudanca', origem: 'hub2-crm', motivo: 'Negócio ganho no CRM' });
    if (o.checklist) db.checklists[id] = o.checklist.map(([fase, titulo]) => ({ fase, titulo, status: 'pendente', coletadoPor: '', revisadoPor: '', link: '' }));
    const lancs = [];
    if (o.parcelas && +n.valor > 0) {
      o.parcelas.forEach((p, i) => {
        const v = Math.round((+n.valor) * p.pct) / 100; if (!(v > 0)) return;
        const venc = p.venc || hoje;
        const l = { _id: novoId(), data: venc, vencimento: venc, op: id, tipo: 'Receita', categoria: '', fixo: false, desc: `${p.rot || 'Parcela ' + (i + 1)} — ${nomeCliente(c)}`, valor: v, status: 'Previsto', empresa: o.empresa || 'JeT', liquidadoEm: null, valorPago: null, valorPrevisto: null, comp: '', nf: '', por: o.por || '', criadoEm: t, origem: 'crm' };
        db.fin.unshift(l); lancs.push(l);
      });
    }
    moverNegocio(n, 'ganho', o.por, t);
    n.opId = id;
    return { op, lancs };
  }


  /* ---------- Entrada de pedidos ---------- */
  const PRECO_ESTUDO = { cheio: 5000, promo1: 3000, promo2: 3500 };
  const PALAVRAS_VAZIAS = new Set('de da do das dos para com sem uma um uns umas o a os as e em no na nos nas por preciso precisamos quero gostaria orçamento orcamento cotação cotacao boa noite bom dia tarde olá ola oi tudo bem favor até ate unidades unidade peças pecas pçs pcs un und'.split(' '));
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const termos = t => norm(t).split(/[^a-z0-9]+/).filter(w => w.length > 3 && !PALAVRAS_VAZIAS.has(w)).map(w => w.replace(/(oes|aes|ais|eis|s)$/, ''));
  /** Leitura por regras quando a IA não está ligada: quantidade, produto e especificação básicos. */
  function lerPedidoRegras(texto) {
    const t = String(texto || '').replace(/\s+/g, ' ').trim();
    const linhas = String(texto || '').split(/\n/).map(x => x.trim()).filter(Boolean);
    let cliente = '';
    if (linhas.length > 1 && linhas[0].length < 60 && !/\d{2,}/.test(linhas[0])) cliente = linhas[0];
    const q = /(\d{1,3}(?:[.\s]\d{3})+|\d+(?:,\d+)?)\s*(mil\s+)?(unidades|unid|un|pe[çc]as|p[çc]s|kg|toneladas|t|m²|m2|metros|cont[eê]iner(?:es)?|containers?|caixas)?\s+(?:de\s+)?([a-zà-ú][a-zà-ú\s-]{2,40})/i.exec(t);
    let quantidade = null, unidade = '', produto = '';
    if (q) {
      quantidade = parseFloat(q[1].replace(/[.\s]/g, '').replace(',', '.')) * (q[2] ? 1000 : 1);
      unidade = (q[3] || 'un').toLowerCase();
      produto = q[4].split(/\s(?:de até|até|com|de \d|para|,)/i)[0].trim().replace(/\s+(de|do|da|dos|das|com|para|e)$/i, '').trim();
    }
    const espec = (t.match(/(\d+(?:,\d+)?\s*(?:m|mm|cm|kg|v|w|kw|pol|")\b[^.;]*)/i) || [])[1] || '';
    return { cliente, contato: '', telefone: '', produto, quantidade, unidade, especificacao: espec.trim(), ncm: '', prazo: '', destino: '', resumo: t.slice(0, 160), duvidas: [] };
  }
  /** Já importamos algo parecido? Compara o produto com operações e negócios anteriores. */
  function jaOperado(db, produto) {
    const ts = termos(produto); if (!ts.length) return { ops: [], negocios: [] };
    const bate = txt => { const tt = termos(txt); return ts.some(a => tt.some(b => b === a || (a.length > 5 && b.startsWith(a.slice(0, 6))))); };
    return { ops: (db.ops || []).filter(o => o && bate([o.nome, o.obs].join(' '))), negocios: (db.crmOps || []).filter(n => n && W_fase(n) === 'ganho' && bate(n.titulo)) };
  }
  function W_fase(n) { return faseDe(n); }
  /** Tarefas que nascem de um pedido confirmado. */
  function tarefasDoPedido(tipo, produto, hoje, quem) {
    const h = hoje || hojeISO(), q = Object.assign({ docs: 'Ívina', frete: 'Matheus', custo: 'Davi', comercial: 'Samir' }, quem || {});
    const d = n => { const x = new Date(h + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    if (tipo === 'estudo') return [
      { resp: q.comercial, t: `Enviar proposta do estudo de importação: ${produto}`, prazo: d(1), prio: 'alta' },
      { resp: q.docs, t: `Pré-pesquisa de fábricas para ${produto} (após aceite do estudo)`, prazo: d(5), prio: 'media' }];
    return [
      { resp: q.docs, t: `Pedir preço FOB às fábricas já usadas: ${produto}`, prazo: d(2), prio: 'alta' },
      { resp: q.frete, t: `Cotar frete da origem até Pecém para ${produto}`, prazo: d(2), prio: 'media' },
      { resp: q.custo, t: `Montar custo e margem para aprovação: ${produto}`, prazo: d(4), prio: 'alta' }];
  }


  /* ---------- Documentos (GED) ---------- */
  const DOC_TIPOS = [
    { k: 'proforma', l: 'Proforma / Contrato', re: /proforma|\bpi\b|contrato com|sales contract/i, desde: 'contrato', chk: /proforma|contrato assinado/i },
    { k: 'invoice', l: 'Invoice comercial', re: /invoice|fatura comercial|\bci\b/i, desde: 'preparacao_embarque', chk: /commercial invoice/i },
    { k: 'packing', l: 'Packing list', re: /packing|\bpl\b|romaneio/i, desde: 'preparacao_embarque', chk: /packing list/i },
    { k: 'bl', l: 'BL / CE Mercante', re: /\bbl\b|bill of lading|conhecimento|ce mercante|telex/i, desde: 'embarcado', chk: /\bbl\b/i },
    { k: 'duimp', l: 'DUIMP / extratos', re: /duimp|\bdi\b|extrato|afrmm|desembara/i, desde: 'chegada', chk: /duimp|\bdi\b/i },
    { k: 'cambio', l: 'Câmbio / swift', re: /c[aâ]mbio|swift|remessa|tt copy/i, desde: 'contrato', chk: /c[aâ]mbio/i, restrito: true },
    { k: 'nfe', l: 'NF-e', re: /\bnf\b|nf-e|nota fiscal|danfe|nf de/i, desde: 'logistica', chk: /\bnf\b/i },
    { k: 'seguro', l: 'Seguro', re: /seguro|ap[oó]lice|insurance/i, desde: null, chk: /seguro|ap[oó]lice/i },
    { k: 'origem', l: 'Certificado de origem', re: /certificado de origem|\bco\b|form e/i, desde: null },
    { k: 'fotos', l: 'Fotos e inspeção', re: /foto|inspe[cç]|photo|\.jpe?g|\.png/i, desde: null },
    { k: 'contrato', l: 'Contratos (restrito)', re: /contrato de c[aâ]mbio|contrato com o cliente|aditivo|contrato com o fornecedor/i, desde: null, restrito: true },
    { k: 'outros', l: 'Outros', re: /.^/, desde: null }
  ];
  const docTipoMeta = k => DOC_TIPOS.find(t => t.k === k) || DOC_TIPOS[DOC_TIPOS.length - 1];
  /** Tipo do documento: o campo novo, ou deduzido do grupo/nome do sistema atual. */
  function tipoDoc(d) {
    if (d && DOC_TIPOS.some(t => t.k === d.tipo)) return d.tipo;
    if (d && d.grupo === 'contratos') return /c[aâ]mbio/i.test([d.cat, d.nome].join(' ')) ? 'cambio' : 'contrato';
    const txt = [d && d.cat, d && d.nome].join(' ');
    const t = DOC_TIPOS.find(x => x.k !== 'contrato' && x.k !== 'outros' && x.re.test(txt));
    return t ? t.k : 'outros';
  }
  /** Situação do documento no GED (dupla conferência). */
  function situacaoDoc(d) {
    if (!d) return { k: 'pendente', l: 'pendente', c: '' };
    if (d.substituidoPor) return { k: 'antigo', l: 'versão antiga', c: '' };
    if (d.rejeitado) return { k: 'rejeitado', l: 'rejeitado' + (d.rejeitado.motivo ? ': ' + d.rejeitado.motivo : ''), c: 'crit' };
    const conf = [...new Set((d.conferencias || []).map(x => x && x.por).filter(Boolean))];
    if (conf.length >= 2 || d.status === 'aprovado') return { k: 'ok', l: 'dupla conferência', c: 'ok' };
    if (conf.length === 1 || d.status === 'revisado') return { k: 'meia', l: 'falta 2ª conferência', c: 'warn' };
    if (d.rascunho) return { k: 'draft', l: 'aguardando original', c: 'info' };
    return { k: 'novo', l: 'aguardando conferência', c: 'info' };
  }
  /** Tipos obrigatórios pela etapa em que a operação está, e quais faltam. */
  function completudeDocs(db, o) {
    const idx = FLUXO.indexOf(o.status);
    const exigidos = DOC_TIPOS.filter(t => t.desde && idx >= 0 && FLUXO.indexOf(t.desde) >= 0 && idx >= FLUXO.indexOf(t.desde));
    const tem = new Set((db.docs || []).filter(d => d && (d.op === o.id || (o.maeId && d.op === o.maeId && DOCS_DA_MAE.includes(tipoDoc(d)))) && !d.substituidoPor && !d.removidoEm).map(tipoDoc));
    const faltam = exigidos.filter(t => !tem.has(t.k));
    return { exigidos: exigidos.length, faltam, pct: exigidos.length ? Math.round((exigidos.length - faltam.length) / exigidos.length * 100) : null };
  }
  function proximaVersao(db, op, tipo, nomeBase) {
    const base = String(nomeBase || '').toLowerCase().replace(/_?v\d+(\.\w+)?$/, '').replace(/\.\w+$/, '');
    return 1 + (db.docs || []).filter(d => d && d.op === op && tipoDoc(d) === tipo && String(d.nome || '').toLowerCase().replace(/_?v\d+(\.\w+)?$/, '').replace(/\.\w+$/, '') === base).length;
  }


  /* ---------- Desembolso & Cobrança ---------- */
  /** Parcelas do cliente (receitas) e saídas da operação, com a regra de proteção:
      até cada data, o que o cliente paga (previsto ou recebido) cobre o que sai. */
  function desembolsoOp(db, opId, hoje) {
    const h = hoje || hojeISO();
    const ls = (db.fin || []).filter(l => l && l.op === opId && !transferencia(l));
    const parcelas = ls.filter(ehReceita).sort((a, b) => vencDe(a).localeCompare(vencDe(b)));
    const saidas = ls.filter(l => !ehReceita(l)).sort((a, b) => vencDe(a).localeCompare(vencDe(b)));
    const total = parcelas.reduce((a, l) => a + valorDe(l), 0);
    const recebido = parcelas.filter(realizado).reduce((a, l) => a + valorDe(l), 0);
    const aReceber = total - recebido;
    /* Cobertura acumulada: recebido − pago até cada data. Um alerta por data (não um por saída), com o total e o
       detalhe das saídas do dia. Na mesma data, o recebimento conta antes da saída. */
    const bloqueios = [];
    [...new Set(saidas.filter(l => !realizado(l)).map(vencDe))].sort().forEach(ate => {
      const entra = parcelas.filter(l => vencDe(l) <= ate).reduce((a, l) => a + valorDe(l), 0);
      const sai = saidas.filter(l => vencDe(l) <= ate).reduce((a, l) => a + valorDe(l), 0);
      if (sai - entra <= 0.005) return;
      const doDia = saidas.filter(l => vencDe(l) === ate && !realizado(l));
      bloqueios.push({ ate, falta: +(sai - entra).toFixed(2), saida: doDia[0], saidas: doDia.map(l => ({ desc: l.desc || 'pagamento', valor: +valorDe(l).toFixed(2) })), totalDia: +doDia.reduce((a, l) => a + valorDe(l), 0).toFixed(2) });
    });
    const proxima = parcelas.find(l => !realizado(l)) || null;
    return { parcelas, saidas, total, recebido, aReceber, proxima, bloqueios, protegido: !bloqueios.length };
  }
  /** Todas as cobranças em aberto, com a situação de cada uma. */
  function cobrancas(db, hoje) {
    const h = hoje || hojeISO();
    const bloq = {};
    [...new Set((db.fin || []).filter(l => l && l.op && l.op !== 'WindGate').map(l => l.op))].forEach(op => { bloq[op] = desembolsoOp(db, op, h).bloqueios; });
    return (db.fin || []).filter(l => l && ehReceita(l) && !realizado(l) && !transferencia(l) && l.op && l.op !== 'WindGate')
      .sort((a, b) => vencDe(a).localeCompare(vencDe(b)))
      .map(l => { const v = vencDe(l), d = diasEntre(h, v);
        return { l, sit: d < 0 ? `atrasado ${-d} dia(s)` : d === 0 ? 'pagar hoje' : 'a pagar', nivel: d < 0 ? 'crit' : d === 0 ? 'warn' : 'info', protegido: !(bloq[l.op] || []).length }; });
  }

  /* ---------- Canal da DUIMP (parametrização) ----------
     Vem do Portal Único pelo botão "Atualizar DUIMPs" (Integrações): só consulta, nada é registrado.
     Amarelo, vermelho e cinza pedem ação do despachante e da documentação. */
  const CANAIS_DUIMP = { verde: { l: 'Verde', c: '#0F8A5F', acao: false }, amarelo: { l: 'Amarelo', c: '#B7791F', acao: true }, vermelho: { l: 'Vermelho', c: '#C2283B', acao: true }, cinza: { l: 'Cinza', c: '#5B6B8C', acao: true } };
  function canalDuimp(o) {
    const bruto = String((o && o.duimpSituacao && o.duimpSituacao.canal) || '').trim();
    if (!bruto) return null;
    const n = bruto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const k = /verde/.test(n) ? 'verde' : /amarel/.test(n) ? 'amarelo' : /vermelh/.test(n) ? 'vermelho' : /cinz/.test(n) ? 'cinza' : '';
    return Object.assign({ k, bruto, em: (o.duimpSituacao || {}).atualizadoEm || '' }, k ? CANAIS_DUIMP[k] : { l: bruto, c: '#5B6B8C', acao: false });
  }
  /** Operações (uma por DUIMP: a mãe, não as filhas) com canal que pede ação e ainda sem desembaraço. */
  function canaisComAcao(db) {
    return (db.ops || []).filter(o => o && !o.maeId && !['entregue', 'concluida'].includes(o.status) && !(o.duimpSituacao && o.duimpSituacao.desembaraco))
      .map(o => ({ o, canal: canalDuimp(o) })).filter(x => x.canal && x.canal.acao);
  }

  /* ---------- Produtividade & ranking ---------- */
  /** Nota de 0 a 100: prazo (30), qualidade (30), resultado da função (20), evolução (10), cultura (10, dada pelo Samir). */
  const PILARES = [['prazo', 'Prazo', 30], ['qualidade', 'Qualidade', 30], ['funcao', 'Função', 20], ['evolucao', 'Evolução', 10], ['cultura', 'Cultura', 10]];
  function mesAnterior(m) { return mesSoma(m, -1); }
  function metricasFuncao(db, nome, perfilId, mes, h) {
    const no = d => String(d || '').slice(0, 7) === mes;
    const r = (a, b) => b ? a / b : null;
    if (perfilId === 'operacoes') {
      const baixas = (db.fin || []).filter(l => l && l.baixaPor === nome && !ehReceita(l) && no(l.liquidadoEm));
      const ops = (db.ops || []).filter(o => o && ativa(o) && String(o.resp || '').split(/[\s/,]+/).includes(nome));
      const revis = Object.values(db.checklists || {}).reduce((a, l) => a + (Array.isArray(l) ? l.filter(it => it && it.revisadoPor === nome && no(it.revisadoEm)).length : 0), 0);
      return [['Pagamentos feitos até o vencimento', baixas.filter(l => soData(l.liquidadoEm) <= vencDe(l)).length, baixas.length],
        ['Operações dentro do prazo da etapa', ops.filter(o => prazoInfo(db, o, h).sit !== 'atrasado').length, ops.length],
        ['Documentos revisados no mês', revis, null]].map(([l, a, b]) => ({ l, a, b, r: b == null ? (a > 0 ? 1 : null) : r(a, b) }));
    }
    if (perfilId === 'frete') {
      const lanc = (db.fin || []).filter(l => l && l.por === nome && no(l.criadoEm));
      const rap = lanc.filter(l => { const ref = l.liquidadoEm || l.data; return ref && diasEntre(soData(ref), soData(l.criadoEm)) <= 1; }).length;
      const tr = (db.ops || []).filter(o => o && !ehMae(o) && ['embarcado', 'container_enviado_porto', 'chegada'].includes(o.status));
      const fretes = (db.fretes || []).filter(f => f && (f.resp === nome) && no(f.data));
      return [['Lançamentos em até 24 h', rap, lanc.length], ['Cargas no mar com tracking ou contêiner', tr.filter(o => o.tracking || (o.containers || []).length).length, tr.length],
        ['Cotações de frete registradas', fretes.length, null]].map(([l, a, b]) => ({ l, a, b, r: b == null ? (a > 0 ? Math.min(1, a / 4) : null) : r(a, b) }));
    }
    if (perfilId === 'documentos') {
      let col = 0, noPrazo = 0;
      Object.values(db.checklists || {}).forEach(l => (Array.isArray(l) ? l : []).forEach(it => { if (it && it.coletadoPor === nome && no(it.coletadoEm)) { col++; if (!it.prazo || it.coletadoEm <= it.prazo) noPrazo++; } }));
      const leads = (db.crmOps || []).filter(n => n && (n.atividades || []).some(a => a && a.por === nome && !a.auto && no(a.em))).length;
      const conf = (db.docs || []).filter(d => d && (d.conferencias || []).some(c => c.por === nome && no(c.em))).length;
      return [['Documentos coletados no prazo', noPrazo, col], ['Clientes/leads com contato registrado', leads, null], ['Documentos conferidos', conf, null]]
        .map(([l, a, b]) => ({ l, a, b, r: b == null ? (a > 0 ? Math.min(1, a / 6) : null) : r(a, b) }));
    }
    return [];
  }
  function notaBase(db, nome, perfilId, mes, h) {
    const no = d => String(d || '').slice(0, 7) === mes;
    // Conta a tarefa concluída no mês e a que venceu no mês sem ser feita; a que ainda não venceu não pesa.
    const tarefas = (db.agendaTasks || []).filter(t => t && t.resp === nome && t.prazo && ((t.status === 'feita' && no(t.doneAt)) || (t.status !== 'feita' && no(t.prazo) && t.prazo < h)));
    const tNoPrazo = tarefas.filter(t => t.status === 'feita' && t.doneAt && t.doneAt <= t.prazo).length;
    const etapas = (db.opStatusHist || []).filter(x => x && x.por === nome && no(x.em) && x.de && x.deEm);
    const eNoPrazo = etapas.filter(x => { const alvo = prazoAlvoOp(db, (db.ops || []).find(o => o && o.id === x.op), x.de, x.deEm); return !alvo || diasEntre(soData(x.deEm), soData(x.em)) <= alvo; }).length;
    const baseP = tarefas.length + etapas.length;
    const prazo = baseP ? 30 * (tNoPrazo + eNoPrazo) / baseP : null;
    const erros = (db.hubErros || []).filter(e => e && e.pessoa === nome && no(e.data));
    const rejeitados = (db.docs || []).filter(d => d && d.rejeitado && (d.por === nome) && no(d.rejeitado.em)).length;
    const qualidade = Math.max(0, 30 - erros.reduce((a, e) => a + Math.abs(+e.pontos || 0), 0) - rejeitados);
    const mf = metricasFuncao(db, nome, perfilId, mes, h).filter(x => x.r != null);
    const funcao = mf.length ? 20 * mf.reduce((a, x) => a + x.r, 0) / mf.length : null;
    return { prazo, qualidade, funcao, erros, tarefas: tarefas.length, etapas: etapas.length };
  }
  function produtividade(db, nome, perfilId, mes, hoje) {
    const h = hoje || hojeISO();
    const b = notaBase(db, nome, perfilId, mes, h), a = notaBase(db, nome, perfilId, mesAnterior(mes), h);
    // Evolução compara só os pilares medidos nos dois meses, senão a falta de dado vira queda.
    const comuns = [['prazo', 30], ['qualidade', 30], ['funcao', 20]].filter(([k]) => a[k] != null && b[k] != null);
    const media = x => { const max = comuns.reduce((p, [, m]) => p + m, 0); return max ? comuns.reduce((p, [k]) => p + x[k], 0) / max : null; };
    const temHistorico = a.tarefas + a.etapas > 0 || a.funcao != null;
    const ma = temHistorico ? media(a) : null, mb = media(b);
    const evolucao = ma == null || mb == null ? 5 : Math.max(0, Math.min(10, 5 + (mb - ma) * 25));
    const cult = ((((db.hubPainel || {})._produtividade || {}).cultura || {})[mes] || {})[nome];
    const cultura = cult == null ? null : Math.max(0, Math.min(10, +cult));
    const partes = { prazo: b.prazo, qualidade: b.qualidade, funcao: b.funcao, evolucao, cultura };
    const max = PILARES.reduce((p, [k, , m]) => p + (partes[k] != null ? m : 0), 0);
    const pts = PILARES.reduce((p, [k]) => p + (partes[k] || 0), 0);
    const total = max ? Math.round(pts / max * 100) : 0;
    const faixa = b.qualidade < 20 ? 'sem faixa' : total >= 85 ? 'ouro' : total >= 75 ? 'prata' : 'sem faixa';
    return { nome, partes, total, faixa, erros: b.erros, funcao: metricasFuncao(db, nome, perfilId, mes, h), anterior: ma == null ? null : Math.round(ma * 100) };
  }


  /* ---------- Fiscal & Contabilidade ---------- */
  const trimestreDe = iso => { const d = String(iso || ''); if (!ehISO(d)) return ''; return d.slice(0, 4) + '-T' + (Math.floor((+d.slice(5, 7) - 1) / 3) + 1); };
  const mesesDoTrimestre = t => { const [a, q] = String(t).split('-T'); const i = (+q - 1) * 3 + 1; return [i, i + 1, i + 2].map(m => a + '-' + String(m).padStart(2, '0')); };
  /** Fechamento do trimestre: o que entrou e o que falta antes de mandar ao contador. */
  function fechamentoTrimestre(db, tri, hoje) {
    const h = hoje || hojeISO(), meses = mesesDoTrimestre(tri), cfg = ((db.hubPainel || {})._fiscal) || {};
    const notas = (db.hubNotas || []).filter(n => n && trimestreDe(n.data) === tri);
    const contas = (cfg.contas || []).filter(c => c && c.ativa !== false);
    const extratos = (db.hubExtratos || []).filter(e => e && meses.includes(e.mes));
    const faltaExtrato = [];
    contas.forEach(c => meses.forEach(m => { if (m < h.slice(0, 7) && !extratos.some(e => e.contaId === c.id && e.mes === m)) faltaExtrato.push({ conta: c, mes: m }); }));
    const pend = notas.filter(n => n.status === 'recebida' || n.status === 'conferir');
    const semArquivo = notas.filter(n => !n.xmlLink && !n.pdfLink && n.origem !== 'sefaz');
    const porTipo = {}; notas.forEach(n => { const k = n.tipo || 'outra'; porTipo[k] = porTipo[k] || { qtd: 0, valor: 0 }; porTipo[k].qtd++; porTipo[k].valor += +n.valor || 0; });
    const entrega = (cfg.entregas || {})[tri] || null;
    return { tri, meses, notas, porTipo, pend, semArquivo, extratos, contas, faltaExtrato, entrega, pronto: !pend.length && !faltaExtrato.length };
  }
  /**
   * Bytes do OFX em texto. UTF-8 quando é UTF-8 válido; senão Windows-1252 (o Latin-1 dos bancos).
   * Ler UTF-8 como Latin-1 era o que fazia "DISPONÍVEL" virar "DISPONÃVEL".
   */
  function decodificarOFX(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^﻿/, ''); }
    catch (e) { try { return new TextDecoder('windows-1252').decode(b); } catch (e2) { return new TextDecoder('latin1').decode(b); } }
  }
  /* Texto que já chegou estragado (UTF-8 lido como Latin-1): "DISPONÃ\u008dVEL" volta a "DISPONÍVEL". */
  function consertarAcentos(s) {
    const t = String(s == null ? '' : s);
    if (!/[ÂÃ][\u0080-¿]/.test(t) || /[^\u0000-ÿ]/.test(t)) return t;
    try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(t, c => c.charCodeAt(0))); } catch (e) { return t; }
  }
  /* Linha de saldo que o Itaú manda como movimento ("SALDO ANTERIOR", "SALDO TOTAL DISPONÍVEL DIA"): não é movimento. */
  const linhaDeSaldo = memo => /^\s*SALDO\b/i.test(String(memo || ''));
  /** Mês do extrato: o do período (DTSTART/DTEND) quando é um mês só; senão o da maioria dos movimentos. */
  function mesDoExtrato(ofx) {
    if (!ofx) return '';
    const i = String(ofx.inicio || '').slice(0, 7), f = String(ofx.fim || '').slice(0, 7);
    if (i && i === f) return i;
    const cont = {}; (ofx.transacoes || []).forEach(t => { const m = String(t.data || '').slice(0, 7); if (m) cont[m] = (cont[m] || 0) + 1; });
    const ms = Object.keys(cont).sort((a, b) => cont[b] - cont[a] || b.localeCompare(a));
    return ms[0] || f || i;
  }
  /** Lê um extrato OFX: período, saldo inicial e final, lançamentos (sem as linhas de saldo) e o mês. */
  function lerOFX(txt) {
    const s = consertarAcentos(String(txt || '')); if (!/<OFX>/i.test(s)) return null;
    const v = (b, t) => { const m = new RegExp('<' + t + '>([^<\\r\\n]*)', 'i').exec(b); return m ? m[1].trim() : ''; };
    const dt = x => x ? x.slice(0, 4) + '-' + x.slice(4, 6) + '-' + x.slice(6, 8) : '';
    /* Há banco (o Itaú, por exemplo) que manda o OFX em SGML, sem fechar o <STMTTRN>: aí cada um vai até o próximo. */
    const blocos = /<\/STMTTRN>/i.test(s) ? (s.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) || []) : s.split(/<STMTTRN>/i).slice(1).map(b => b.split(/<\/BANKTRANLIST>|<LEDGERBAL>/i)[0]);
    const todas = blocos.map(b => ({ data: dt(v(b, 'DTPOSTED')), valor: +String(v(b, 'TRNAMT')).replace(',', '.'), memo: v(b, 'MEMO') || v(b, 'NAME'), id: v(b, 'FITID') }));
    const saldos = todas.filter(t => linhaDeSaldo(t.memo));
    const ant = saldos.filter(t => /ANTERIOR/i.test(t.memo)).sort((a, b) => String(a.data).localeCompare(String(b.data)))[0];
    const out = { banco: v(s, 'ORG') || v(s, 'BANKID'), conta: v(s, 'ACCTID'), inicio: dt(v(s, 'DTSTART')), fim: dt(v(s, 'DTEND')), saldo: +String(v(s, 'BALAMT') || 0).replace(',', '.'),
      saldoInicial: ant && isFinite(ant.valor) ? ant.valor : null, linhasDeSaldo: saldos.length, transacoes: todas.filter(t => !linhaDeSaldo(t.memo)) };
    out.mes = mesDoExtrato(out);
    return out;
  }
  /** Concilia o extrato com o Financeiro: mesmo valor, data até 3 dias de diferença. Com a conta, só os lançamentos dela (ou ainda sem conta). */
  function conciliar(db, transacoes, empresa, contaId) {
    const usados = new Set();
    return (transacoes || []).map(t => {
      const alvo = (db.fin || []).find(l => l && !usados.has(l._id) && realizado(l) && (!empresa || (l.empresa || 'WindGate') === empresa) && (!contaId || !l.contaId || l.contaId === contaId)
        && Math.abs(valorDe(l) - Math.abs(t.valor)) < 0.01 && (t.valor < 0) === !ehReceita(l)
        && Math.abs(diasEntre(soData(l.liquidadoEm || vencDe(l)), t.data) || 0) <= 3);
      if (alvo) usados.add(alvo._id);
      return Object.assign({}, t, { lancId: alvo ? alvo._id : null });
    });
  }


  const tagXml = (xml, nome) => { const m = new RegExp(`<(?:\\w+:)?${nome}[^>]*>([^<]*)</(?:\\w+:)?${nome}>`, 'i').exec(xml); return m ? m[1].trim() : ''; };
  const blocoXml = (xml, nome) => { const m = new RegExp(`<(?:\\w+:)?${nome}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${nome}>`, 'i').exec(xml); return m ? m[1] : ''; };
  /** Lê o essencial de um XML de NF-e. */
  function lerXmlNFe(xml) {
    const s = String(xml || '');
    const id = (/Id="NFe(\d{44})"/i.exec(s) || [])[1] || (/<chNFe>(\d{44})<\/chNFe>/i.exec(s) || [])[1] || '';
    if (!id && !/<infNFe/i.test(s)) return null;
    const emit = blocoXml(s, 'emit'), dest = blocoXml(s, 'dest'), ide = blocoXml(s, 'ide'), tot = blocoXml(s, 'ICMSTot');
    return { chave: id, numero: tagXml(ide, 'nNF'), serie: tagXml(ide, 'serie'), data: (tagXml(ide, 'dhEmi') || tagXml(ide, 'dEmi')).slice(0, 10),
      emitente: tagXml(emit, 'xNome'), emitenteCnpj: tagXml(emit, 'CNPJ') || tagXml(emit, 'CPF'), destinatario: tagXml(dest, 'xNome'), destCnpj: tagXml(dest, 'CNPJ') || tagXml(dest, 'CPF'),
      valor: +(tagXml(tot, 'vNF') || 0), cfop: tagXml(s, 'CFOP'), natureza: tagXml(ide, 'natOp') };
  }
  const soDigitos = x => String(x || '').replace(/\D/g, '');
  /** Entrada ou saída, e de qual empresa do grupo, pelo CNPJ. */
  function classificarNota(n, cnpjs) {
    const nossos = Object.entries(cnpjs || {}).map(([emp, c]) => [emp, soDigitos(c)]).filter(([, c]) => c);
    const e = nossos.find(([, c]) => c === soDigitos(n.emitenteCnpj)), d = nossos.find(([, c]) => c === soDigitos(n.destCnpj));
    if (e) return { tipo: 'saida', empresa: e[0] };
    if (d) return { tipo: 'entrada', empresa: d[0] };
    return { tipo: 'entrada', empresa: '' };
  }


  /* ---------- Reunião semanal · Gestor do Mês ---------- */
  function semanaDe(iso) {
    const d = new Date((iso || hojeISO()) + 'T12:00:00'), dow = (d.getDay() + 6) % 7;
    const seg = new Date(d); seg.setDate(d.getDate() - dow);
    const f = n => { const x = new Date(seg); x.setDate(seg.getDate() + n); return x.toISOString().slice(0, 10); };
    return { ini: f(0), sexta: f(4), fim: f(6) };
  }
  const ROTACAO_PADRAO = { '2026-09': 'davi', '2026-10': 'davi', '2026-11': 'samir' };
  function gestorDoMes(db, mes) { const g = (((db.hubPainel || {})._reuniao || {}).gestores || {}); return g[mes] || ROTACAO_PADRAO[mes] || ''; }
  /** Tudo que a reunião de sexta precisa, calculado do que foi registrado na semana. Sem números financeiros. */
  function resumoSemana(db, ini, fim, hoje) {
    const h = hoje || hojeISO(), na = d => { const x = soData(d); return x >= ini && x <= fim; };
    const ops = (db.ops || []).filter(o => o && o.id && !ehMae(o)), ativas = ops.filter(ativa);
    const etapas = (db.opStatusHist || []).filter(x => x && na(x.em) && x.para && x.tipo !== 'correcao' && x.tipo !== 'herdada');
    const ganhos = (db.crmOps || []).filter(n => n && faseDe(n) === 'ganho' && na(n.fechadoEm || n.faseEm));
    const novosNeg = (db.crmOps || []).filter(n => n && na(n.criadoEm));
    const pedidos = (db.hubPedidos || []).filter(p => p && na(p.em));
    const docsOk = (db.docs || []).filter(d => d && (d.conferencias || []).length >= 2 && na(d.conferencias[d.conferencias.length - 1].em));
    const tarefas = (db.agendaTasks || []).filter(Boolean);
    const feitas = tarefas.filter(t => t.status === 'feita' && na(t.doneAt));
    const proxFim = (() => { const d = new Date(fim + 'T12:00:00'); d.setDate(d.getDate() + 7); return d.toISOString().slice(0, 10); })();
    const abertas = tarefas.filter(t => t.status !== 'feita' && (!t.prazo || t.prazo <= proxFim));
    const atrasadasT = abertas.filter(t => t.prazo && t.prazo < h);
    const atrasadasOps = ativas.filter(o => prazoInfo(db, o, h).sit === 'atrasado');
    const travadas = ativas.filter(o => o.status === 'travada');
    const chegam = ativas.filter(o => { const d = diasEntre(h, o.eta); return d != null && d >= 0 && d <= 14; });
    const parados = (db.crmOps || []).filter(n => n && negocioAberto(n) && slaNegocio(n, h).sit === 'atrasado');
    const porEtapa = STATUS_OP.filter(x => !FINALIZADAS.includes(x.k)).map(x => ({ k: x.k, l: x.l, c: x.c, n: ativas.filter(o => o.status === x.k).length }));
    const pessoas = {};
    const soma = (nome, campo) => { if (!nome) return; const p = pessoas[nome] = pessoas[nome] || { etapas: 0, tarefas: 0, abertas: 0, atrasadas: 0, docs: 0, negocios: 0 }; p[campo]++; };
    etapas.forEach(x => soma(x.por, 'etapas')); feitas.forEach(t => soma(t.resp, 'tarefas')); abertas.forEach(t => soma(t.resp, 'abertas')); atrasadasT.forEach(t => soma(t.resp, 'atrasadas'));
    docsOk.forEach(d => (d.conferencias || []).forEach(c => soma(c.por, 'docs'))); ganhos.forEach(n => soma(n.resp, 'negocios'));
    const preocupacoes = [];
    travadas.forEach(o => preocupacoes.push(`${o.id} travada: ${o.prox || o.obs || 'sem próxima ação'}`));
    atrasadasOps.slice(0, 6).forEach(o => { const p = prazoInfo(db, o, h); preocupacoes.push(`${o.id} em ${stMeta(o.status).l} há ${p.dias} dias (prazo ${p.alvo})`); });
    if (parados.length) preocupacoes.push(`${parados.length} negócio(s) parado(s) no funil além do prazo da fase`);
    if (atrasadasT.length) preocupacoes.push(`${atrasadasT.length} tarefa(s) vencida(s) na agenda`);
    return { ini, fim, etapas, ganhos, novosNeg, pedidos, docsOk, feitas, abertas, atrasadasT, atrasadasOps, travadas, chegam, parados, porEtapa, pessoas, preocupacoes, ativas: ativas.length };
  }

  /** Divergências da conciliação: no banco e não no sistema, e o contrário. */
  function divergencias(db, extrato) {
    if (!extrato || !Array.isArray(extrato.transacoes)) return { semLancamento: [], semBanco: [] };
    const usados = new Set(extrato.transacoes.map(t => t.lancId).filter(Boolean));
    const semLancamento = extrato.transacoes.filter(t => !t.lancId && t.decisao !== 'ignorado');
    const semBanco = (db.fin || []).filter(l => l && realizado(l) && !transferencia(l) && (l.empresa || 'WindGate') === (extrato.empresa || 'WindGate')
      && mesDe(soData(l.liquidadoEm || vencDe(l))) === extrato.mes && !usados.has(l._id));
    return { semLancamento, semBanco };
  }


  /* ---------- Saúde financeira (dashboard) ---------- */
  const mesesAte = (fim, n) => Array.from({ length: n }, (_, i) => mesSoma(fim, i - n + 1));
  function saudeFinanceira(db, hoje, empresa) {
    const h = hoje || hojeISO(), mesAt = h.slice(0, 7), emp = empresa || 'todas';
    const fin = (db.fin || []).filter(l => l && !transferencia(l) && empresaOk(l, emp));
    const meses = mesesAte(mesAt, 12);
    const tl = x => x.prev + x.real;
    const porMes = meses.map(m => { const d = dre(db, m, emp), L = d.linhas; return { mes: m, receita: d.receita, custos: tl(L.custoOps) + tl(L.impostosOps), despesas: tl(L.despesasFixas) + tl(L.impostosGerais), impostos: tl(L.impostosOps) + tl(L.impostosGerais), resultado: d.lucroLiquido, margem: d.receita ? d.lucroBruto / d.receita : null }; });
    const caixa = fin.filter(realizado).reduce((a, l) => a + (ehReceita(l) ? 1 : -1) * valorDe(l), 0);
    const abertasR = fin.filter(l => ehReceita(l) && !realizado(l) && !ehEmprestimo(l));
    const aging = { aVencer: 0, d30: 0, d60: 0, d60mais: 0 };
    abertasR.forEach(l => { const d = diasEntre(vencDe(l), h); const v = valorDe(l); if (d <= 0) aging.aVencer += v; else if (d <= 30) aging.d30 += v; else if (d <= 60) aging.d60 += v; else aging.d60mais += v; });
    const totalReceber = abertasR.reduce((a, l) => a + valorDe(l), 0), vencido = aging.d30 + aging.d60 + aging.d60mais;
    const somaD = n => { const d = new Date(h + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
    const pagar = [30, 60, 90].map(n => fin.filter(l => !ehReceita(l) && !realizado(l) && vencDe(l) <= somaD(n)).reduce((a, l) => a + valorDe(l), 0));
    const receber = [30, 60, 90].map(n => abertasR.filter(l => vencDe(l) <= somaD(n)).reduce((a, l) => a + valorDe(l), 0));
    const ult3 = mesesAte(mesSoma(mesAt, -1), 3);
    const fixasMes = ult3.reduce((a, m) => a + fin.filter(l => !ehReceita(l) && (l.fixo || l.recId) && mesDe(vencDe(l)) === m).reduce((x, l) => x + valorDe(l), 0), 0) / 3;
    const opCli = Object.fromEntries((db.ops || []).filter(Boolean).map(o => [o.id, o.cliente || o.id]));
    const rec12 = {}; let tot12 = 0;
    fin.filter(l => ehReceita(l) && daOperacao(l) && meses.includes(mesDe(vencDe(l)))).forEach(l => { const c = opCli[l.op] || l.op; rec12[c] = (rec12[c] || 0) + valorDe(l); tot12 += valorDe(l); });
    const top = Object.entries(rec12).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([cliente, v]) => ({ cliente, v, pct: tot12 ? v / tot12 : 0 }));
    const pagos = fin.filter(l => ehReceita(l) && realizado(l) && l.liquidadoEm && meses.includes(mesDe(l.liquidadoEm)));
    const atrasoMedio = pagos.length ? pagos.reduce((a, l) => a + Math.max(0, diasEntre(vencDe(l), soData(l.liquidadoEm)) || 0), 0) / pagos.length : null;
    const receita12 = porMes.reduce((a, m) => a + m.receita, 0), impostos12 = porMes.reduce((a, m) => a + m.impostos, 0);
    /* Resultado 12 meses pela MESMA conta do Resultado por operação: lucro inteiro das operações com contrato nos
       últimos 12 meses − despesas fixas e impostos gerais do período. (Antes: competência mês a mês, que punha o custo
       pago agora contra a receita que só vence depois, e dava −R$ 375 mil × +R$ 1,66 mi.) */
    const opsPorId = Object.fromEntries((db.ops || []).filter(o => o && o.id).map(o => [o.id, o]));
    const noPeriodo = id => { const o = opsPorId[id]; if (!o) return false; const c = dataContratoDaOp(db, o.maeId && opsPorId[o.maeId] ? opsPorId[o.maeId] : o); return !!c && meses.includes(c.slice(0, 7)) || (o && emAndamento(o)); };
    const rops = resultadoPorOp(db, emp).filter(r => noPeriodo(r.op));
    const lucroOps12 = rops.reduce((a, r) => a + r.resultado, 0), receitaOps12 = rops.reduce((a, r) => a + r.receita, 0);
    const fixas12 = porMes.reduce((a, m) => a + m.despesas, 0);
    return { caixa, porMes, aging, totalReceber, inadimplencia: totalReceber ? vencido / totalReceber : 0, pagar, receber, fixasMes, folego: fixasMes > 0 ? caixa / fixasMes : null,
      top, concentracaoTop5: top.reduce((a, t) => a + t.pct, 0), atrasoMedio, cargaTributaria: receita12 ? impostos12 / receita12 : null, receita12,
      resultado12: lucroOps12 - fixas12, lucroOps12, receitaOps12, fixas12, resultadoCompetencia12: porMes.reduce((a, m) => a + m.resultado, 0), emprestimos: fin.filter(l => ehEmprestimo(l) && !realizado(l)).reduce((a, l) => a + valorDe(l), 0),
      projecao: fluxoSemanal(db, h, 13, emp, true) };
  }

  /* ---------- Desempenho das operações (dashboard) ---------- */
  function desempenhoOperacoes(db, hoje) {
    const h = hoje || hojeISO(), meses = mesesAte(h.slice(0, 7), 12);
    const ops = (db.ops || []).filter(o => o && o.id && !ehMae(o)), hist = (db.opStatusHist || []).filter(x => x && x.op && x.em);
    const novas = meses.map(m => ops.filter(o => String(o.criadaEm || '').slice(0, 7) === m).length);
    const entregues = meses.map(m => new Set(hist.filter(x => x.para === 'entregue' && String(x.em).slice(0, 7) === m).map(x => x.op)).size);
    const etapas = FLUXO.filter(k => !['entregue', 'concluida'].includes(k)).map(k => {
      const passagens = hist.filter(x => x.de === k && x.deEm).map(x => ({ d: diasEntre(soData(x.deEm), soData(x.em)), alvo: prazoAlvoOp(db, ops.find(o => o.id === x.op), k, x.deEm) })).filter(p => p.d != null && p.d >= 0);
      const durs = passagens.map(p => p.d), alvo = prazoAlvo(db, k), comAlvo = passagens.filter(p => p.alvo);
      return { k, l: stMeta(k).l, c: stMeta(k).c, media: durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null, n: durs.length, alvo, noPrazo: comAlvo.length ? comAlvo.filter(p => p.d <= p.alvo).length / comAlvo.length : null };
    });
    const ativas = ops.filter(ativa);
    const res = resultadoPorOp(db, 'todas').filter(r => r.receita > 0);
    return { meses, novas, entregues, etapas, ativas: ativas.length, noPrazoAgora: ativas.length ? ativas.filter(o => prazoInfo(db, o, h).sit !== 'atrasado').length / ativas.length : null,
      clientes: new Set(ativas.map(o => o.cliente).filter(Boolean)).size, margemMedia: res.length ? res.reduce((a, r) => a + (r.margem || 0), 0) / res.length : null,
      ticketMedio: res.length ? res.reduce((a, r) => a + r.receita, 0) / res.length : null };
  }

  /* ---------- Sourcing: nota do fornecedor ---------- */
  const CHECK_FORNECEDOR = [['fabrica', 'É fábrica (não trading)', 20], ['licenca', 'Licença comercial conferida', 15], ['anos', '3+ anos de mercado', 10], ['auditoria', 'Auditado / verificado na plataforma', 15],
    ['amostra', 'Amostra aprovada', 15], ['inspecao', 'Inspeção na fábrica (Tainan)', 15], ['referencia', 'Já fornecemos dele ou referência confiável', 10]];
  function notaFornecedor(f) { const c = (f && f.checks) || {}; return CHECK_FORNECEDOR.reduce((a, [k, , p]) => a + (c[k] ? p : 0), 0); }

  /* ---------- Formatação ---------- */
  /* 06/12: soma de centavos em ponto flutuante (0,1 + 0,2) arredonda no fim, antes de mostrar. */
  const r2 = v => Math.round((+v + Number.EPSILON) * 100) / 100;
  const fmtBRL = v => r2(+v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtBRLk = v => { const n = +v || 0; return Math.abs(n) >= 1e6 ? 'R$ ' + (n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' mi' : Math.abs(n) >= 1e4 ? 'R$ ' + (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil' : fmtBRL(n); };
  const dataBR = iso => ehISO(iso) ? soData(iso).split('-').reverse().join('/') : '—';

  return {
    mesesAte, valorDe, ehEmprestimo, empresaOk, daOperacao, COLECOES_SYNC, OBJETOS_SYNC, novoId, idDeterministico, prepararBanco, fotografarIds, registrarRemocoes, aplicarSincronizacao,
    fotografarConteudo, diferencas, absorver,
    semanaDe, gestorDoMes, resumoSemana, divergencias, saudeFinanceira, desempenhoOperacoes, CHECK_FORNECEDOR, notaFornecedor,
    lerXmlNFe, classificarNota, trimestreDe, mesesDoTrimestre, fechamentoTrimestre, lerOFX, decodificarOFX, consertarAcentos, mesDoExtrato, conciliar,
    desembolsoOp, cobrancas, PILARES, produtividade, metricasFuncao,
    ehMae, emAndamento, filhasDe, maeDe, etapasPermitidas, sincronizarMaes, virarMae, desfazerMae, proximoCodigoFilha, criarFilha, desligarFilha, CAMPOS_HERDADOS, ETAPAS_DA_MAE, DOCS_DA_MAE, linkPerdido, arquivosPerdidos, CANAIS_DUIMP, canalDuimp, canaisComAcao, caminhoNoStorage, linksDeArquivo, conferirLinks, COLECOES_ARQUIVO, lixeiraParaApagar, DIAS_LIXEIRA, arquivoDeTela, aberturasDaProposta, textoAberturaProposta, followUpsProposta, consolidadoDaMae, lancBatePesquisa, excluirDocumento, bloqueiosExclusao, ligadosDaOp, renomearOperacao, excluirOperacao, DOC_TIPOS, docTipoMeta, tipoDoc, situacaoDoc, completudeDocs, proximaVersao,
    PRECO_ESTUDO, lerPedidoRegras, jaOperado, tarefasDoPedido,
    CRM_FASES, CRM_ABERTAS, CRM_ORIGENS, CRM_MOTIVOS_PERDA, CRM_ATIVIDADES, faseMeta, faseDe, negocioAberto, nomeCliente, ultimoMovimento, diasParado, slaNegocio, scoreNegocio, indicadoresCrm, moverNegocio, ganharNegocio,
    vencimentoDaFixa, PERFIS, PERFIL_PADRAO, perfilDe, pode, PAINEIS, paineisPermitidos, torreDe, desempenho, fechadasNoMes, dataContratoDaOp, etaInvalida, recadosPara,
    STATUS_OP, FLUXO, FINALIZADAS, PRAZO_STATUS, stMeta, ativa, prazoAlvo, prazoInfo, prazoDaOp, prazoAlvoOp, mudancasDePrazo, checklistPct, diasEntre, hojeISO, soData, ehISO,
    ehReceita, realizado, transferencia, vencDe, mesDe, painelMes, contasAbertas, dre, resultadoPorOp, fluxoSemanal,
    novaSerie, realizar, mesSoma, vencDoMes, alertas, fmtBRL, fmtBRLk, dataBR, r2
  };
});
