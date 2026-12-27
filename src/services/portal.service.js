/**
 * Links de acesso externo, sem senha, por operação:
 *  - cliente: etapa, ETA, documentos liberados e conta-corrente (nunca custo interno nem margem);
 *  - fornecedor: o pedido, confirmação de produção/embarque e mensagens;
 *  - despachante: dados de desembaraço, contêineres e documentos da operação.
 * O link é assinado com o segredo do servidor e expira: 60 dias, ou 300 para o cliente (a operação dura mais que 60).
 * Gerar um link novo com `renovar` troca a versão e desliga os anteriores daquela operação.
 */
const crypto = require('crypto');
const EV = require('../../public/hub/js/evolucao-regras.js');
const segredo = () => (process.env.WINDGATE_DB_SECRET || 'dev') + ':portal';
const b64 = s => Buffer.from(s).toString('base64url');
const TIPOS = ['cliente', 'fornecedor', 'despachante'];

const diasPadrao = tipo => (tipo === 'cliente' ? EV.VALIDADE_CLIENTE : 60);
function gerar(op, tipo, dias, agora, versao) {
  if (!TIPOS.includes(tipo)) throw new Error('Tipo de portal inválido.');
  const exp = Math.floor(((agora || Date.now()) + (dias || diasPadrao(tipo)) * 864e5) / 1000);
  const corpo = b64(JSON.stringify(Object.assign({ op, tipo, exp }, versao > 1 ? { v: versao } : {})));
  const sig = crypto.createHmac('sha256', segredo()).update(corpo).digest('base64url').slice(0, 32);
  return corpo + '.' + sig;
}
function ler(t, agora) {
  const [corpo, sig] = String(t || '').split('.');
  if (!corpo || !sig) return null;
  const ok = crypto.createHmac('sha256', segredo()).update(corpo).digest('base64url').slice(0, 32);
  if (sig.length !== ok.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(ok))) return null;
  let d; try { d = JSON.parse(Buffer.from(corpo, 'base64url').toString()); } catch (e) { return null; }
  if (!d || !TIPOS.includes(d.tipo) || d.exp * 1000 < (agora || Date.now())) return null;
  return d;
}

/** Link trocado pela equipe: a versão antiga para de abrir. */
const versaoVale = (o, a) => (+a.v || 1) >= (+((o.portalVersao || {})[a.tipo]) || 1);
/* O despachante recebe só o que serve ao despacho: contrato com o cliente, proposta, câmbio e planilha de custo ficam de fora. */
const DOCS_DESPACHO = ['proforma', 'invoice', 'packing', 'bl', 'duimp', 'nfe', 'seguro', 'origem', 'fotos'];
const doDespacho = (W, d) => { const t = W.tipoDoc ? W.tipoDoc(d) : 'outros', n = [d.nome, d.cat].join(' '); return DOCS_DESPACHO.includes(t) && !/contrato|proposta|custo|margem|aditivo/i.test(n); };

function rotuloClasse(W, k) { return (W.CLASSE_ROTULO && W.CLASSE_ROTULO[k]) || 'Despesa da operação'; }
/** O que cada portal enxerga. Nada de custo interno, margem ou outras operações. */
function dados(db, W, acesso, agora) {
  const o = (db.ops || []).find(x => x && (x.id === acesso.op || (x.codigosAnteriores || []).includes(acesso.op)));
  if (!o || !versaoVale(o, acesso)) return null;
  const base = { op: o.id, nome: o.nome || '', etapa: W.stMeta(o.status).l, etapaK: o.status, fluxo: W.FLUXO.filter(k => !['concluida'].includes(k)).map(k => ({ k, l: W.stMeta(k).l })),
    origem: o.origemPorto || '', destino: o.destinoPorto || '', embarque: o.embarque || '', eta: o.eta || '', navio: o.navio || '',
    containers: (o.containers || []).filter(c => c && c.numero).map(c => ({ numero: c.numero, tipo: c.tipo || '' })),
    mensagens: (o.portalEventos || []).filter(e => e && (e.para === acesso.tipo || e.de === acesso.tipo)).slice(-30) };
  if (acesso.tipo === 'cliente') {
    const cc = W.contaCorrente(db, o.id);
    base.cliente = o.cliente || '';
    /* A descrição do lançamento é anotação interna (reajuste, acordo, custo): o cliente recebe só o texto preparado para ele. */
    base.visao = EV.portalCliente(db, o);
    base.documentos = (db.docs || []).filter(d => d && d.op === o.id && d.liberadoCliente && d.link).map(d => ({ nome: d.nome || d.grupo, link: d.link, data: d.data || '' }));
    base.financeiro = { modalidade: cc.modalidade, parcelas: base.visao.financeiro.parcelas,
      recebido: cc.recebido, aReceber: cc.aReceber };
    if (cc.itemizado) Object.assign(base.financeiro, { despesas: cc.movimentos.filter(m => m.saida).map(m => ({ data: m.data, desc: rotuloClasse(W, m.classe), valor: m.saida, pago: m.realizado })), pago: cc.pago, saldo: cc.saldo, saldoFinal: cc.saldoFinal, situacao: cc.situacao });
  }
  if (acesso.tipo === 'fornecedor') { base.pedido = { produto: o.nome || '', incoterm: 'FOB', portoEmbarque: o.origemPorto || '', prontidao: o.prontidao || '', embarquePrevisto: o.embarque || '' }; delete base.destino; }
  if (acesso.tipo === 'despachante') {
    base.cliente = o.cliente || ''; base.modalidade = o.modalidade || ''; base.duimp = o.duimp || ''; base.canal = o.canal || '';
    base.documentos = (db.docs || []).filter(d => d && d.op === o.id && d.link && doDespacho(W, d)).map(d => ({ nome: d.nome || d.grupo, link: d.link, status: d.status || '' }));
  }
  return base;
}
module.exports = { gerar, ler, dados, versaoVale, diasPadrao, TIPOS };
