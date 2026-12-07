/**
 * Dólar do dia: PTAX do Banco Central (API pública Olinda, sem chave).
 * Guarda em memória por 30 minutos. A PTAX é a referência de mercado; a
 * taxa que vale para a operação é sempre a do contrato de câmbio fechado.
 */
const URL_BCB = 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)';
let cache = null;
const mdY = d => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${d.getFullYear()}`;

/* 06/12: qual PTAX vale agora. O Banco Central publica a do dia por volta das 13h (Brasília, UTC−3): antes das 13h
   vale a do dia útil anterior; depois, a do próprio dia (se já saiu). Fim de semana e feriado não têm cotação na série. */
function dataAlvo(agora) {
  const br = new Date((agora || new Date()).getTime() - 3 * 3600 * 1000);
  const hoje = br.toISOString().slice(0, 10);
  if (br.getUTCHours() >= 13) return hoje;
  const ontem = new Date(br.getTime() - 24 * 3600 * 1000); return ontem.toISOString().slice(0, 10);
}
/** Lê a série dos últimos dias e devolve a PTAX (venda) que vale agora, com a variação. */
function interpretar(j, agora) {
  const alvo = dataAlvo(agora);
  const v = ((j && j.value) || []).filter(x => String(x.dataHoraCotacao).slice(0, 10) <= alvo);
  if (!v.length) return null;
  const ult = v[v.length - 1], ant = v.length > 1 ? v[v.length - 2] : null;
  return { venda: +ult.cotacaoVenda, compra: +ult.cotacaoCompra, em: ult.dataHoraCotacao, anterior: ant ? +ant.cotacaoVenda : null,
    variacao: ant ? (+ult.cotacaoVenda - +ant.cotacaoVenda) / +ant.cotacaoVenda : null, serie: v.slice(-10).map(x => ({ em: String(x.dataHoraCotacao).slice(0, 10), venda: +x.cotacaoVenda })) };
}
async function ptax(fetchImpl, agora) {
  const t = (agora || new Date()).getTime();
  if (cache && t - cache.t < 30 * 60 * 1000) return cache.dado;
  const fim = agora || new Date(), ini = new Date(fim); ini.setDate(ini.getDate() - 14);
  const url = `${URL_BCB}?@dataInicial='${mdY(ini)}'&@dataFinalCotacao='${mdY(fim)}'&$format=json&$orderby=dataHoraCotacao%20asc`;
  const r = await (fetchImpl || fetch)(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('Banco Central indisponível (' + r.status + ')');
  const dado = interpretar(await r.json(), agora);
  if (!dado) throw new Error('Sem cotação PTAX no período.');
  cache = { t, dado }; return dado;
}
/* PTAX de uma data: não muda depois de publicada, então fica guardada sem prazo. */
const porData = new Map();
async function ptaxDoDia(data, fetchImpl) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(data || ''));
  if (!m) throw new Error('Data inválida.');
  if (porData.has(data)) return porData.get(data);
  const dia = `${m[2]}-${m[3]}-${m[1]}`;
  const url = `${URL_BCB}?@dataInicial='${dia}'&@dataFinalCotacao='${dia}'&$format=json&$orderby=dataHoraCotacao%20asc`;
  const r = await (fetchImpl || fetch)(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('Banco Central indisponível (' + r.status + ')');
  const v = ((await r.json()).value || []).slice(-1)[0];
  if (!v) return null;
  const dado = { data, compra: +v.cotacaoCompra, venda: +v.cotacaoVenda, em: v.dataHoraCotacao };
  porData.set(data, dado);
  return dado;
}
/** Registro gravado em db.ptax (o mesmo formato que o sistema atual grava): { rate, date dd/mm/aaaa, source, official, ts }. */
function registroBanco(dado) {
  const d = String(dado.em || '').slice(0, 10).split('-');
  return { rate: +dado.venda, date: d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : '', source: 'PTAX · Banco Central', official: true, ts: Date.now(), cotadaEm: String(dado.em || ''), manual: false, automatica: true };
}
/** Atualiza db.ptax. Não troca se já é a mesma cotação, nem por cima de uma PTAX manual informada depois dela. Devolve true se mudou. */
function atualizarBanco(db, dado) {
  if (!db || !dado || !(+dado.venda > 0)) return false;
  const novo = registroBanco(dado), atual = db.ptax || {};
  if (+atual.rate === novo.rate && atual.date === novo.date) return false;
  const cotada = Date.parse(String(dado.em || '').replace(' ', 'T') + '-03:00') || 0;
  if (atual.manual && +atual.ts > cotada) return false;
  db.ptax = novo; return true;
}
module.exports = { ptax, ptaxDoDia, interpretar, dataAlvo, registroBanco, atualizarBanco, _reset: () => { cache = null; porData.clear(); } };
