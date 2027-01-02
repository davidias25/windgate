/**
 * Emissão de NF-e (Focus NFe): montagem de cada cenário (A a G) com números
 * conferidos à mão, pendências que bloqueiam, idempotência da transmissão,
 * webhook, cancelamento, carta de correção, conferência cruzada e permissões
 * no servidor. A Focus é SIMULADA em todos os testes — nenhum chama a API real.
 */
const path = require('path'), fs = require('fs'), os = require('os');
const TMP = path.join(os.tmpdir(), `windgate-nfe-${process.pid}.json`);
process.env.NODE_ENV = 'test';
process.env.SUPABASE_DISABLED = '1';
process.env.WINDGATE_DB_FILE = TMP;
process.env.WINDGATE_DB_SECRET = 'segredo-nfe-' + process.pid;
process.env.FOCUS_NFE_TOKEN_SF = 'tk-sf-secreto';
process.env.FOCUS_NFE_TOKEN_JET = 'tk-jet-secreto';
process.env.FOCUS_NFE_AMBIENTE = 'homologacao';
process.env.FOCUS_WEBHOOK_TOKEN = 'wh-123';

const W = require('../public/hub/js/nfe-regras.js');
const R = Object.assign({}, require('../public/hub/js/regras.js'), W);
let passou = 0, falhou = 0;
const ok = (c, m) => { if (c) { passou++; console.log('  ✅ ' + m); } else { falhou++; console.error('  ❌ ' + m); } };
const igual = (a, b) => Math.abs(a - b) < 0.005;
const clone = x => JSON.parse(JSON.stringify(x));

function banco() {
  const end = (cidade, uf, cod, cep) => ({ logradouro: 'Rua das Indústrias', numero: '100', bairro: 'Centro', cidade, uf, codigoMunicipio: cod, cep });
  return {
    users: { samir: { nome: 'Samir', pin: '1' }, davi: { nome: 'Davi', pin: '2' }, matheus: { nome: 'Matheus', pin: '3' }, ivina: { nome: 'Ívina', pin: '4' }, pedro: { nome: 'Pedro', pin: '5' }, oneide: { nome: 'Oneide', pin: '6' } },
    hubPainel: { _fiscal: { cnpjs: { WindGate: '58.762.606/0001-44', JeT: '11.222.333/0001-81' } },
      _nfeConfig: { urfs: { '0317900': { nome: 'Pecém', uf: 'CE' } }, empresas: { JeT: { nome: 'JeT Import', razaoSocial: 'JET IMPORT LTDA', cnpj: '11222333000181', ie: '082123456', logradouro: 'Av. Jerônimo Monteiro', numero: '100', bairro: 'Centro', municipio: 'Vitória', codigo_municipio: '3205309', uf: 'ES', cep: '29010000' } } } },
    crm: [
      { _id: 'c1', empresa: 'Custódio Máquinas', cnpj: '11.444.777/0001-61', contribuinte: false, email: 'compras@custodio.com.br', end: end('Fortaleza', 'CE', '2304400', '60000-000') },
      { _id: 'c2', empresa: 'Construtora Beta', cnpj: '45.997.418/0001-53', contribuinte: true, ie: '061234567', end: end('Fortaleza', 'CE', '2304400', '60100000') },
      { _id: 'c3', empresa: 'Encomendante AL', cnpj: '33.000.167/0001-01', contribuinte: true, ie: '240000000', end: end('Maceió', 'AL', '2704302', '57000000') }
    ],
    ops: [
      { _id: 'o20', id: 'OP20', cliente: 'Custódio Máquinas', modalidade: 'conta e ordem', empresa: 'WindGate', status: 'chegada', duimp: '26BR0000012345-6', destinoPorto: 'Pecém', fornecedor: 'Shandong Machinery Co',
        duimpDados: retrato(), portalEventos: [{ id: 'e1', de: 'despachante', acao: 'desembaracado', data: '2026-10-22', texto: '', em: '2026-10-22T15:00:00Z' }] },
      { _id: 'o30', id: 'OP30', cliente: 'Encomendante AL', modalidade: 'encomenda', empresa: 'WindGate', status: 'chegada' },
      { _id: 'o40', id: 'OP40', cliente: 'Construtora Beta', modalidade: 'propria', empresa: 'WindGate', status: 'logistica' }
    ],
    quotes: {
      q20: { fields: { opNum: 'OP20', txDesp: '5', txFrete: '5', pctInv: '100', icmsEnt: '1.6', freteUSD: '0', seguro: '0', capatazia: '0', siscomex: '154.23', afrmm: '250' }, items: [{ d: 'Betoneira 400L', ncm: '8474.31.00', q: 2, u: 1000, p: 100, ii: 20, ipi: 0, pis: 2.1, cofins: 9.65 }], preco: 30000 },
      q30: { fields: { opNum: 'OP30', txDesp: '5' }, items: [{ d: 'Escora metálica', ncm: '73089090', q: 100, u: 20, ii: 10.8, ipi: 5, pis: 2.1, cofins: 9.65 }], preco: 20000 },
      q40: { fields: { opNum: 'OP40', txDesp: '5' }, items: [{ d: 'Rolo compactador', ncm: '84294000', q: 1, u: 2000, ii: 12.6, ipi: 0, mono: true }, { d: 'Bateria de lítio', ncm: '85076000', q: 10, u: 100, ii: 14, ipi: 3.25 }], preco: 50000 }
    },
    ncmlib: { '84743100': { ii: 20, ipi: 0, pis: 2.1, cofins: 9.65, c5291: true, mono: false } },
    fin: [{ _id: 'f1', op: 'OP20', tipo: 'Receita', valor: 1000, status: 'Previsto' }],
    docs: [], hubNotas: [], hubExtratos: [], hubNFe: [], _removidos: {}
  };
}
/* Retrato da DUIMP (formato normalizado do Portal Único), com os números conferidos à mão. */
const NUM20 = '26BR00000123456', REF_A = 'wg-sf-duimp-26br00000123456-a-1';
const r2 = v => Math.round(v * 100 + 1e-7) / 100;
function itemDuimp(n, va, sisc, afrmm, o) {
  o = o || {};
  return Object.assign({ numero: n, ncm: '84743100', produtoCodigo: '1001', descricao: 'Betoneira 400L', quantidade: 2, unidadeComercial: 'UN', valorAduaneiroBRL: va, valorMercadoriaBRL: r2(va - (o.frete || 0) - (o.seguro || 0)), freteBRL: o.frete || 0, seguroBRL: o.seguro || 0, taxaSiscomex: sisc, afrmm,
    intermedio: { modalidade: o.modalidade || 'conta e ordem', cnpj: o.cnpj == null ? '11444777000161' : o.cnpj },
    exportador: { codigo: 'EXP1', nome: 'Shandong Machinery Co', pais: 'CN', logradouro: 'No. 8 Industrial Rd', cidade: 'Jinan', noCatalogo: true }, fabricante: { codigo: 'FAB1', noCatalogo: true },
    tributos: { ii: { base: va, aliquota: 20, devido: r2(va * 0.2) }, ipi: { base: r2(va * 1.2), aliquota: 0, devido: 0 }, pis: { base: va, aliquota: 2.1, devido: r2(va * 0.021) }, cofins: { base: va, aliquota: 9.65, devido: r2(va * 0.0965) } }, op: null }, o.item);
}
function retrato(o) {
  o = o || {};
  const itens = o.itens || [itemDuimp(1, 10000, 154.23, 250, Object.assign({ frete: 480, seguro: 20 }, o))];
  const soma = k => r2(itens.reduce((s, i) => s + ((i.tributos[k] || {}).devido || 0), 0));
  return { versao: '1', consultadoEm: '2026-10-28T10:00:00Z', geral: { numero: o.numero || NUM20, versao: '1', dataRegistro: '2026-10-20T10:00:00-0300', unidadeDespacho: '0317900', tipoIdentificacaoCarga: 'CE', viaTransporte: 1,
    importador: { cnpj: '58762606000144' }, taxaCambio: 5, valorAduaneiroBRL: r2(itens.reduce((s, i) => s + i.valorAduaneiroBRL, 0)), totais: { ii: { devido: soma('ii') }, ipi: { devido: 0 }, pis: { devido: soma('pis') }, cofins: { devido: soma('cofins') } } }, itens };
}
const montar = (db, cen, op, extra) => { const e = R.sugerirEntrada(db, { cenario: cen, opId: op }); return R.montarNFe(db, Object.assign({}, e, { ambiente: 'homologacao', dataEmissao: '2026-10-29' }, extra && extra(e))); };
/* Nota autorizada no sistema, para os cenários que dependem dela (B, D, G). */
const autorizada = (db, cen, op, m, chave) => ({ _id: 'n-' + cen + op, ref: 'wg-' + cen + op, op, cenario: cen, empresa: m.empresa, status: 'autorizada', chave, numero: '1', serie: '1', payload: m.payload, totais: m.totais, entrada: m.entrada || {}, criadaEm: '2026-10-29T10:00:00Z' });

(async () => {
  /* ======================= Montagem por cenário ======================= */
  console.log('\nA · entrada de importação (SF, conta e ordem) — nasce da DUIMP:');
  const db = banco();
  const sA = R.sugerirEntrada(db, { cenario: 'A', opId: 'OP20' });
  ok(sA.duimpNumero === NUM20 && sA.itens.length === 0, 'a entrada aponta a DUIMP da operação; os itens não vêm da cotação');
  const mA = montar(db, 'A', 'OP20');
  const iA = mA.payload.items[0], diA = iA.documentos_importacao[0];
  ok(mA.pendencias.length === 0, 'sem pendências com a DUIMP importada' + (mA.pendencias.length ? ': ' + mA.pendencias.map(p => p.msg).join(' | ') : ''));
  ok(iA.cfop === '3102' && mA.payload.tipo_documento === 0 && mA.payload.local_destino === 3 && mA.payload.indicador_inscricao_estadual_destinatario === 9, 'CFOP 3102, entrada, destino exterior, IE indicador 9');
  // Padrão do Maino (NF 88): produto = mercadoria 9.500 · frete 480 e seguro 20 no item (VA 10.000) · II 2.000 · PIS 210 · COFINS 965 — da DUIMP
  ok(iA.valor_bruto === 9500 && iA.valor_frete === 480 && iA.valor_seguro === 20 && iA.ii_base_calculo === 10000 && iA.ii_valor === 2000 && iA.ii_despesas_aduaneiras === 404.23 && iA.pis_valor === 210 && iA.cofins_valor === 965, 'produto = mercadoria 9.500, frete 480 e seguro 20 no item; II 2.000, PIS 210 e COFINS 965 como na DUIMP; despesas aduaneiras 404,23');
  ok(iA.codigo_produto === '1' && iA.descricao === 'ITEM 1 - Betoneira 400L', 'código = nº do item da DUIMP; descrição "ITEM 1 - …", como no Maino');
  ok(iA.icms_situacao_tributaria === '51' && iA.icms_base_calculo === 0 && iA.icms_valor === 0 && mA.totais.icms === 0, 'ICMS CST 51 zerado (benefício de AL fica fora da nota)');
  // IBS/CBS: base = VA 10.000 + II 2.000 + Siscomex 154,23 + AFRMM 250 = 12.404,23 · CBS 0,9% = 111,64 · IBS 0,1% = 12,40
  ok(iA.ibs_cbs_situacao_tributaria === '000' && iA.ibs_cbs_classificacao_tributaria === '000001' && iA.ibs_cbs_base_calculo === 12404.23 && iA.cbs_valor === 111.64 && iA.ibs_uf_valor === 12.4, 'IBS/CBS CST 000 / 000001 sobre 12.404,23: CBS 111,64 e IBS 12,40');
  // Total como na NF 82 do Maino = 9.500 + 480 + 20 + II 2.000 + Siscomex 154,23 + PIS 210 + COFINS 965 + AFRMM 250 = 13.579,23
  ok(iA.valor_outras_despesas === 154.23 && mA.totais.total === 13579.23 && mA.totais.somaItens === mA.totais.total && mA.payload.valor_total === 13579.23, 'outras despesas = Siscomex 154,23; total 13.579,23 com PIS, COFINS e AFRMM (como na NF 82) = soma dos itens');
  ok(mA.payload.natureza_operacao === 'IMPORTACAO' && mA.payload.modalidade_frete === 0 && mA.payload.volumes[0].quantidade === 2 && mA.payload.volumes[0].especie === 'UNIDADES', 'natureza IMPORTACAO, frete por conta do remetente (0) e volumes: 2 UNIDADES, como na NF 82');
  ok(mA.payload.informacoes_adicionais_contribuinte.includes('II R$ 2.000,00; IPI R$ 0,00; PIS R$ 210,00; COFINS R$ 965,00; AFRMM R$ 250,00; Taxa Siscomex R$ 154,23.'), 'tributos da importação nas informações complementares (o DANFE da Focus não tem quadro de II, PIS e COFINS)');
  ok(diA.numero === NUM20 && diA.valor_afrmm === 250 && diA.via_transporte === 1 && diA.uf_desembaraco_aduaneiro === 'CE' && diA.data_desembaraco_aduaneiro === '2026-10-22' && diA.adicoes[0].numero === 1 && diA.adicoes[0].codigo_fabricante_estrangeiro === 'FAB1', 'DUIMP no item: número (15 posições), AFRMM, via marítima, desembaraço do aviso do despachante e adição = item da DUIMP');
  ok(diA.forma_intermedio === 2 && diA.cnpj === '11444777000161' && diA.uf_terceiro === 'CE', 'conta e ordem pela DUIMP: forma de intermediação 2 com CNPJ do adquirente e UF do CRM');
  ok(mA.payload.nome_destinatario === W.HOMOLOGACAO_NOME && /DUIMP 26BR00000123456/.test(mA.payload.informacoes_adicionais_contribuinte), 'homologação: destinatário com o texto exigido pela SEFAZ; DUIMP nas informações complementares');
  ok(mA.avisos.some(a => /a validar/.test(a)), 'cenário ainda não conferido aparece como "a validar"');

  const db30 = banco(); Object.assign(db30.ops[1], { duimp: '26BR00000222222', duimpDados: retrato({ numero: '26BR00000222222', modalidade: 'encomenda', cnpj: '33000167000101' }) });
  const di30 = R.montarNFe(db30, { cenario: 'A', opId: 'OP30', dataEmissao: '2026-10-29' }).payload.items[0].documentos_importacao[0];
  ok(di30.forma_intermedio === 3 && di30.cnpj === '33000167000101' && di30.uf_terceiro === 'AL', 'encomenda: forma de intermediação 3 com CNPJ do encomendante e UF do CRM');
  const db40 = banco(); Object.assign(db40.ops[2], { duimp: '26BR00000333333', duimpDados: retrato({ numero: '26BR00000333333', modalidade: 'propria', cnpj: '' }) });
  const di40 = R.montarNFe(db40, { cenario: 'A', opId: 'OP40', dataEmissao: '2026-10-29' }).payload.items[0].documentos_importacao[0];
  ok(di40.forma_intermedio === 1 && !di40.cnpj, 'importação própria: forma de intermediação 1, sem terceiro');

  // AFRMM informado pelo despachante (não veio na DUIMP): rateado pelo valor, o último item fecha a conta.
  const dbR2 = banco(); dbR2.ops[0].duimpDados = retrato({ itens: [itemDuimp(1, 3333.33, 0, 0), itemDuimp(2, 6666.67, 0, 0)] });
  const mA2 = R.montarNFe(dbR2, { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29', extras: { duimp: { afrmm: 100.02 } } });
  ok(mA2.payload.items[0].ii_despesas_aduaneiras === 33.34 && mA2.payload.items[1].ii_despesas_aduaneiras === 66.68, 'AFRMM do despachante rateado: 33,34 + 66,68 = 100,02, sem centavo perdido');
  ok(igual(mA2.totais.total, mA2.totais.somaItens) && igual(mA2.payload.items.reduce((s, x) => s + x.valor_bruto + (x.valor_frete || 0) + (x.valor_seguro || 0) + x.ii_valor + x.ipi_valor + x.valor_outras_despesas + x.pis_valor + x.cofins_valor + x.documentos_importacao[0].valor_afrmm, 0), mA2.totais.total), 'total da nota = soma dos itens arredondados a 2 casas');

  console.log('\nA · taxas, pesos e volumes editáveis a partir do automático:');
  {
    const base = () => { const d = banco(); d.ops[0].duimpDados = retrato({ itens: [itemDuimp(1, 3000, 100, 200), itemDuimp(2, 7000, 50, 300)] }); return d; };
    const mAuto = R.montarNFe(base(), { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29' }), au = mAuto.totais.auto;
    ok(au.afrmm === 500 && au.siscomex === 150 && au.volumes === 4 && au.especie === 'UNIDADES', 'o automático fica guardado na nota para a tela mostrar (AFRMM 500, Siscomex 150, 4 volumes)');
    const mEd = R.montarNFe(base(), { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29', extras: { duimp: { afrmm: '600', siscomex: '180', outras: '100', pesoLiquido: '1234,5', pesoBruto: '1300', volumes: '2', especie: 'PALETES' } } });
    const [i1, i2] = mEd.payload.items, vol = mEd.payload.volumes[0];
    ok(i1.documentos_importacao[0].valor_afrmm === 180 && i2.documentos_importacao[0].valor_afrmm === 420 && mEd.totais.afrmm === 600, 'AFRMM digitado (600) vale no lugar do da DUIMP (500), rateado pelo valor: 180 + 420');
    ok(mEd.totais.siscomex === 180 && mEd.totais.outrasAduaneiras === 100 && i1.ii_despesas_aduaneiras === r2(54 + 180 + 30) && i2.ii_despesas_aduaneiras === r2(126 + 420 + 70), 'Taxa Siscomex (180) e outras despesas aduaneiras (100) entram nas despesas aduaneiras de cada item');
    ok(vol.peso_liquido === 1234.5 && vol.peso_bruto === 1300 && vol.quantidade === 2 && vol.especie === 'PALETES', 'peso líquido, peso bruto, quantidade e espécie dos volumes digitados');
    ok(mEd.avisos.some(a => /AFRMM digitado na nota: R\$ 600,00 \(a DUIMP trazia R\$ 500,00\)/.test(a)) && mEd.avisos.some(a => /Taxa Siscomex digitada/.test(a)) && mEd.avisos.some(a => /Peso líquido digitado/.test(a)), 'cada valor editado vira aviso, com o automático ao lado');
    ok(igual(mEd.totais.total, mEd.totais.somaItens), 'o total da nota continua fechando com os itens');
    const mIgual = R.montarNFe(base(), { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29', extras: { duimp: { afrmm: '500', siscomex: '', pesoLiquido: '' } } });
    ok(mIgual.totais.afrmm === 500 && mIgual.totais.siscomex === 150 && !mIgual.avisos.some(a => /digitad/.test(a)), 'campo vazio ou igual ao automático: fica automático, sem aviso');
    /* Frete internacional: o da DUIMP, item a item (não editável). */
    const baseF = () => { const d = banco(); d.ops[0].duimpDados = retrato({ itens: [itemDuimp(1, 3000, 0, 100, { frete: 100 }), itemDuimp(2, 7000, 0, 100, { frete: 300 })] }); return d; };
    const mF0 = R.montarNFe(baseF(), { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29' });
    ok(mF0.totais.frete === 400 && mF0.payload.items[0].valor_frete === 100 && mF0.payload.items[1].valor_frete === 300, 'frete automático da DUIMP, item a item (100 + 300)');
    const torto = baseF(); torto.ops[0].duimpDados.itens[0].freteBRL = 999;
    ok(R.montarNFe(torto, { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29', extras: { duimp: { frete: '999' } } }).pendencias.some(p => p.campo === 'total.produtos'), 'frete não é editável: diferença com o valor aduaneiro bloqueia, e um frete digitado é ignorado');
    /* Frete com várias casas por item: a soma da nota fecha com o total da DUIMP, sem escorregar centavos. */
    {
      const n = 28, porItem = 5218.49 / n, d = banco();
      d.ops[0].duimpDados = retrato({ itens: Array.from({ length: n }, (_, k) => itemDuimp(k + 1, 1000, 1.23456, 7.77777, { frete: porItem, seguro: 0.123456 })) });
      const ingenuo = r2(Array.from({ length: n }).reduce(s => s + r2(porItem), 0));
      const m = R.montarNFe(d, { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29' }), its = m.payload.items;
      const soma = k => r2(its.reduce((s, x) => s + (x[k] || 0), 0));
      ok(ingenuo !== 5218.49 && soma('valor_frete') === 5218.49 && m.totais.frete === 5218.49, `frete: soma da nota = 5.218,49, igual à DUIMP (arredondando item a item daria ${ingenuo.toFixed(2).replace('.', ',')})`);
      ok(its.every(x => Math.abs(x.valor_frete - porItem) < 0.01), 'nenhum item fica mais de 1 centavo longe do frete dele na DUIMP');
      ok(m.totais.siscomex === r2(1.23456 * n) && m.totais.afrmm === r2(7.77777 * n) && soma('valor_seguro') === r2(0.123456 * n), 'Taxa Siscomex, AFRMM e seguro também fecham com a soma da DUIMP');
    }
    /* Informações complementares: o texto inteiro editável. */
    const infA = mAuto.totais.auto.informacoes;
    ok(/^DUIMP 26BR/.test(infA) && /AFRMM R\$/.test(infA) && mAuto.payload.informacoes_adicionais_contribuinte === infA, 'o texto automático das informações complementares fica guardado e é o que sai na nota');
    const novoTxt = 'DUIMP 26BR00000123456. Mercadoria destinada a obra em Fortaleza. Processo OP20.';
    const mInf = R.montarNFe(base(), { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29', extras: { informacoesTexto: novoTxt } });
    ok(mInf.payload.informacoes_adicionais_contribuinte === novoTxt && mInf.avisos.some(a => /Informações complementares editadas/.test(a)), 'texto editado substitui o automático, com aviso');
    const mInfV = R.montarNFe(base(), { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29', extras: { informacoesTexto: '' } });
    ok(mInfV.payload.informacoes_adicionais_contribuinte === infA && !mInfV.avisos.some(a => /editadas/.test(a)), 'vazio: volta ao texto automático');
  }

  console.log('\nPendências que bloqueiam:');
  const pA = mexe => { const d = banco(); mexe(d.ops[0].duimpDados, d); return R.montarNFe(d, { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29' }).pendencias.map(p => p.campo); };
  ok(pA(r => { r.itens[0].ncm = ''; }).includes('items[1].codigo_ncm'), 'item da DUIMP sem NCM: pendência');
  ok(pA((r, d) => { delete d.ops[0].duimpDados; }).includes('duimp'), 'sem DUIMP importada: pendência');
  ok(pA(r => { r.itens[0].afrmm = 0; }).includes('documentos_importacao.valor_afrmm'), 'marítimo sem AFRMM: pendência');
  ok(pA(r => { r.itens[0].fabricante = null; }).some(c => /adicoes/.test(c)), 'item sem fabricante: pendência');
  const prodNC = R.montarNFe(db, { cenario: 'A', opId: 'OP20', ambiente: 'producao', dataEmissao: '2026-10-29' });
  ok(!prodNC.pendencias.some(p => p.campo === 'cenario') && prodNC.avisos.some(x => /Cenário A a validar/.test(x)), 'em produção, cenário não conferido pelo contador só avisa (não trava)');

  console.log('\nB · saída na conta e ordem:');
  const dbB = banco(); dbB.hubNFe.push(autorizada(dbB, 'A', 'OP20', mA, '2'.repeat(44)));
  const mB0 = montar(dbB, 'B', 'OP20');
  ok(mB0.pendencias.some(p => p.campo === 'cfop') && mB0.pendencias.some(p => p.campo === 'pis_situacao_tributaria'), 'CFOP e CST de PIS/COFINS "conforme o contador": pendentes até ele definir');
  dbB.hubPainel._nfeCenarios = { B: { campos: { cfop_interna: '5949', cfop_interestadual: '6949', pis_cst: '49', cofins_cst: '49' } } };
  const mB = montar(dbB, 'B', 'OP20');
  const iB = mB.payload.items[0];
  ok(mB.pendencias.length === 0 && iB.cfop === '6949' && mB.payload.notas_referenciadas[0].chave_nfe === '2'.repeat(44), 'com o cenário definido: CFOP 6949 (SF/AL → adquirente/CE) e referência à NF de entrada');
  // Custo repassado = total da NF de entrada 13.579,23; ICMS 4% = 543,17
  ok(iB.valor_bruto === 13579.23 && iB.icms_valor === 543.17 && iB.icms_aliquota === 4 && mB.totais.total === 13579.23, 'preço = custo de importação repassado (13.579,23); ICMS interestadual 4% = 543,17');
  const dbBsem = banco(); dbBsem.hubPainel._nfeCenarios = dbB.hubPainel._nfeCenarios;
  ok(montar(dbBsem, 'B', 'OP20').pendencias.some(p => p.campo === 'notas_referenciadas'), 'sem NF de entrada autorizada, a saída na conta e ordem não sai');

  console.log('\nC · saída na encomenda (interna em AL):');
  const mC = montar(db, 'C', 'OP30'), iC = mC.payload.items[0];
  // 100 × 200 = 20.000 · IPI 5% = 1.000 (por fora) · ICMS 19% s/ 20.000 = 3.800 · PIS/COFINS s/ (20.000 − 3.800) = 16.200: PIS 267,30 · COFINS 7,6% 1.231,20
  ok(mC.pendencias.length === 0 && iC.cfop === '5102' && mC.payload.local_destino === 1, 'SF (AL) → encomendante (AL): CFOP 5102, operação interna');
  ok(iC.valor_bruto === 20000 && iC.ipi_valor === 1000 && iC.icms_base_calculo === 20000 && iC.icms_valor === 3800 && iC.pis_base_calculo === 16200 && iC.pis_valor === 267.3 && iC.cofins_aliquota_porcentual === 7.6 && iC.cofins_valor === 1231.2, 'IPI 1.000; ICMS 19% = 3.800 sem IPI na base (contribuinte); PIS/COFINS sem o ICMS na base (NF 96): PIS 267,30; COFINS 7,6% 1.231,20');
  ok(mC.totais.total === 21000 && mC.totais.total === mC.totais.somaItens, 'total 21.000 = produtos + IPI');

  console.log('\nD · triangular SF → JeT:');
  const dbD = banco(); dbD.hubNFe.push(autorizada(dbD, 'A', 'OP20', mA, '2'.repeat(44)));
  const mD = montar(dbD, 'D', 'OP20'), iD = mD.payload.items[0];
  // Piso = 13.579,23 ÷ (1 − 4%) = 14.145,03 · ICMS 4% = 565,80 · base PIS/COFINS 13.579,23 · PIS 1,65% = 224,06 · COFINS 7,6% = 1.032,02
  ok(mD.pendencias.length === 0 && iD.cfop === '6102' && iD.icms_origem === '1' && mD.payload.cnpj_destinatario === '11222333000181' && mD.payload.inscricao_estadual_destinatario === '082123456', 'CFOP 6102, origem 1, destinatária JeT com CNPJ e IE da configuração');
  ok(iD.valor_bruto === 14145.03 && iD.icms_valor === 565.8 && iD.pis_base_calculo === 13579.23 && iD.pis_valor === 224.06 && iD.cofins_valor === 1032.02, 'preço no piso 14.145,03; ICMS 4% = 565,80; PIS 224,06; COFINS 1.032,02');
  const mDbaixo = R.montarNFe(dbD, Object.assign(R.sugerirEntrada(dbD, { cenario: 'D', opId: 'OP20' }), { ambiente: 'homologacao', dataEmissao: '2026-10-29' }, { itens: [Object.assign(R.sugerirEntrada(dbD, { cenario: 'D', opId: 'OP20' }).itens[0], { valorUnitario: 6000 })] }));
  ok(mDbaixo.pendencias.some(p => p.campo === 'piso'), 'abaixo do piso (12.000 < 14.145,03): pendência, não transmite');

  console.log('\nVenda a partir da nota (sem depender da cotação):');
  {
    const semCot = () => { const d = banco(); delete d.quotes.q20; d.hubNFe.push(autorizada(d, 'A', 'OP20', mA, '2'.repeat(44))); d.hubPainel._nfeCenarios = { B: { campos: { cfop_interna: '5949', cfop_interestadual: '6949', pis_cst: '49', cofins_cst: '49' } } }; return d; };
    const dbV = semCot(), nA = dbV.hubNFe[0];
    const sD = R.sugerirEntrada(dbV, { cenario: 'D', origemNota: nA._id });
    ok(sD.opId === 'OP20' && sD.itens.length === 1 && sD.itens[0].descricao && sD.itens[0].ncm === '84743100' && sD.itens[0].quantidade === 2 && sD.extras.notaOrigem === nA._id, 'da NF de entrada: operação, itens, NCM e quantidades vêm da própria nota');
    const mDv = R.montarNFe(dbV, Object.assign({}, sD, { ambiente: 'homologacao', dataEmissao: '2026-10-29' }));
    ok(mDv.pendencias.length === 0 && mDv.payload.items[0].valor_bruto === 14145.03 && mDv.payload.tipo_documento === 1, 'SF → JeT sem cotação: venda (tipo 1) no piso de 14.145,03, sem pendência');
    const mBv = R.montarNFe(dbV, Object.assign({}, R.sugerirEntrada(dbV, { cenario: 'B', origemNota: nA._id }), { ambiente: 'homologacao', dataEmissao: '2026-10-29' }));
    ok(mBv.pendencias.length === 0 && mBv.payload.items[0].valor_bruto === 13579.23 && mBv.payload.notas_referenciadas[0].chave_nfe === '2'.repeat(44), 'conta e ordem sem cotação: custo da entrada (13.579,23) e a entrada referenciada');
    const sSemOrigem = R.sugerirEntrada(dbV, { cenario: 'D', opId: 'OP20' });
    ok(sSemOrigem.itens.length === 1 && sSemOrigem.itens[0].quantidade === 2, '"Nova nota" sem cotação na operação: os itens saem da NF de entrada, em vez de vir vazios');
    const sC = R.sugerirEntrada(dbV, { cenario: 'C', origemNota: nA._id });
    const mCv = R.montarNFe(dbV, Object.assign({}, sC, { ambiente: 'homologacao', dataEmissao: '2026-10-29' }));
    ok(sC.itens.length === 1 && Math.abs(sC.itens[0].valorUnitario * 2 - 13579.23) < 0.01 && !mCv.pendencias.some(p => /valor_unitario_comercial/.test(p.campo)), 'venda sem cotação: o valor vem do custo do item na NF de entrada (13.579,23), em vez de ficar em branco');
    const custos = R.custosEntrada(nA);
    ok(custos.total === 13579.23 && custos.itens.length === 1 && Math.abs(custos.itens[0].custo - 13579.23) < 0.01, 'custo do item na entrada: produto + frete + seguro + II + IPI + despesas, rateado até o total da nota (13.579,23)');
    const sC8 = R.sugerirEntrada(dbV, { cenario: 'C', origemNota: nA._id, divisor: '0,8' }), mC8 = R.montarNFe(dbV, Object.assign({}, sC8, { ambiente: 'homologacao', dataEmissao: '2026-10-29' }));
    ok(sC8.extras.divisorEntrada === '0.8' && mC8.payload.items[0].valor_bruto === 16974.04, 'divisor 0,8 sobre a NF de entrada: venda = 13.579,23 ÷ 0,8 = 16.974,04 (e o divisor fica guardado na nota)');
    const ipiEnt = nA.payload.items[0].ipi_aliquota;
    const semCat = semCot(); semCat.ncmlib = {}; const nAc = semCat.hubNFe[0];
    const sCa = R.sugerirEntrada(semCat, { cenario: 'C', origemNota: nAc._id });
    ok(ipiEnt != null && sCa.itens[0].ipi === ipiEnt && sCa.itens[0].pis === nAc.payload.items[0].pis_aliquota_porcentual, `alíquotas da saída sem Catálogo de NCM: vêm da NF de entrada (IPI ${ipiEnt}%)`);
    const vend = { cenario: 'C', op: 'OP20', ambiente: nA.ambiente, entrada: { extras: { notaOrigem: nA._id }, itens: sC.itens } };
    ok(R.entradaDaVenda(dbV, vend) === nA && R.custoDoItem(custos, sC.itens[0], 0) === custos.itens[0] && R.custoDoItem(custos, Object.assign({}, sC.itens[0], { ncm: '11111111' }), 0) === null, 'nota de venda já montada acha a NF de entrada e o custo de cada item (pela posição, conferindo NCM)');
    const nD = autorizada(dbV, 'D', 'OP20', Object.assign({}, mDv, { entrada: sD }), '3'.repeat(44)); dbV.hubNFe.push(nD);
    const sE = R.sugerirEntrada(dbV, { cenario: 'E', origemNota: nD._id });
    ok(sE.itens.length === 1 && Math.abs(sE.itens[0].valorUnitario * sE.itens[0].quantidade - 14145.03) < 0.01 && sE.empresa === 'JeT', 'da NF SF → JeT: a venda da JeT nasce com os mesmos itens e, sem cotação, o valor da nota de origem');
    const canc = semCot(); canc.hubNFe[0].status = 'cancelada';
    ok(!R.sugerirEntrada(canc, { cenario: 'D', origemNota: canc.hubNFe[0]._id }).extras.notaOrigem, 'nota cancelada não serve de origem');
  }

  console.log('\nNota de saída: peso líquido e bruto editáveis:');
  {
    const dbP = banco(), mAp = R.montarNFe(dbP, { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29', extras: { duimp: { pesoBruto: '950' } } });
    dbP.hubNFe.push(autorizada(dbP, 'A', 'OP20', mAp, '2'.repeat(44)));
    const volA = mAp.payload.volumes[0], sD = R.sugerirEntrada(dbP, { cenario: 'D', opId: 'OP20' });
    const mS = R.montarNFe(dbP, Object.assign({}, sD, { ambiente: 'homologacao', dataEmissao: '2026-10-29' })), vS = (mS.payload.volumes || [])[0] || {};
    ok(vS.peso_bruto === 950 && !volA.peso_liquido && vS.peso_liquido === 200, 'automático: bruto da NF de entrada (950); a DUIMP não trouxe o líquido, então ele vem da cotação (2 × 100 kg)');
    const dbL = banco(); dbL.ops[0].duimpDados.itens.forEach(i => { i.pesoLiquido = 321.5; });
    const mAl = R.montarNFe(dbL, { cenario: 'A', opId: 'OP20', dataEmissao: '2026-10-29' }); dbL.hubNFe.push(autorizada(dbL, 'A', 'OP20', mAl, '2'.repeat(44)));
    const mSl = R.montarNFe(dbL, Object.assign({}, R.sugerirEntrada(dbL, { cenario: 'D', opId: 'OP20' }), { ambiente: 'homologacao', dataEmissao: '2026-10-29' }));
    ok(mSl.payload.volumes[0].peso_liquido === 321.5 && mSl.totais.auto.fonte === 'NF de entrada', 'com o líquido na NF de entrada, ele vem de lá');
    const mE = R.montarNFe(dbP, Object.assign({}, sD, { ambiente: 'homologacao', dataEmissao: '2026-10-29', extras: Object.assign({}, sD.extras, { pesoLiquido: '180', pesoBruto: '210,5' }) })), vE = mE.payload.volumes[0];
    ok(vE.peso_liquido === 180 && vE.peso_bruto === 210.5 && mE.avisos.some(a => /Peso líquido digitado/.test(a)) && mE.avisos.some(a => /Peso bruto digitado/.test(a)), 'digitado vale no lugar, com aviso');
    const mV = R.montarNFe(dbP, Object.assign({}, sD, { ambiente: 'homologacao', dataEmissao: '2026-10-29', extras: Object.assign({}, sD.extras, { pesoLiquido: '', pesoBruto: '' }) }));
    ok(mV.payload.volumes[0].peso_bruto === 950 && !mV.avisos.some(a => /digitado/.test(a)), 'vazio: volta ao automático');
    ok(vS.quantidade === volA.quantidade && vS.especie === volA.especie, 'saída: quantidade e espécie dos volumes vêm da NF de entrada');
    const mQ = R.montarNFe(dbP, Object.assign({}, sD, { ambiente: 'homologacao', dataEmissao: '2026-10-29', extras: Object.assign({}, sD.extras, { volumes: '3', especie: 'CAIXAS', marca: 'OZONE' }) })), vQ = mQ.payload.volumes[0];
    ok(vQ.quantidade === 3 && vQ.especie === 'CAIXAS' && vQ.marca === 'OZONE' && vQ.peso_bruto === 950 && mQ.avisos.some(a => /Quantidade de volumes digitada/.test(a)), 'saída: quantidade, espécie e marca digitadas valem no lugar, pesos continuam');
    const semEnt = banco(), mC2 = montar(semEnt, 'C', 'OP30');
    ok(mC2.payload.volumes === undefined || mC2.totais.auto.fonte !== 'NF de entrada', 'sem NF de entrada nem peso na cotação: sem volumes inventados');
    const comPeso = banco(); comPeso.quotes.q30.items[0].p = 2.5;
    const mC3 = montar(comPeso, 'C', 'OP30');
    ok(mC3.payload.volumes[0].peso_liquido === 250 && mC3.totais.auto.fonte === 'cotação', 'sem NF de entrada: peso líquido da cotação (100 × 2,5 kg)');
  }

  console.log('\nH · venda direta SF → cliente contribuinte:');
  {
    const C = require('../public/hub/js/cotacao-regras.js');
    const dbH = banco(), q40 = dbH.quotes.q40, Rq = C.calcular(q40), esperado = r2(50000 * C.precoDesem(Rq) / Rq.preco);
    ok(R.cenarios(dbH).some(c => c.k === 'H' && c.emitente === 'WindGate' && c.destino === 'cliente' && c.tipo_documento === 1), 'cenário H existe: SF emite, para o cliente, nota de saída');
    const mH = montar(dbH, 'H', 'OP40'), iH = mH.payload.items[0];
    ok(mH.pendencias.length === 0 && iH.cfop === '6102' && iH.icms_origem === '1' && iH.icms_aliquota === 4 && mH.payload.cnpj_destinatario === '45997418000153' && mH.payload.tipo_documento === 1, 'SF (AL) → Construtora Beta (CE): CFOP 6102, origem 1, ICMS 4%, destinatário o cliente, sem pendência');
    ok(Math.abs(mH.payload.items.reduce((s, x) => s + x.valor_bruto, 0) - esperado) < 0.02, `valor = preço aprovado sem o DIFAL do cliente (${esperado.toLocaleString('pt-BR')})`);
    const naoContrib = banco(); naoContrib.crm[1].contribuinte = false;
    ok(montar(naoContrib, 'H', 'OP40').pendencias.some(p => p.campo === 'destinatario' && /triangular/.test(p.msg)), 'cliente não contribuinte: pendência, aponta a triangular');
    const dbHA = banco(); delete dbHA.quotes.q40; dbHA.hubNFe.push(autorizada(dbHA, 'A', 'OP40', mA, '4'.repeat(44)));
    const sHA = R.sugerirEntrada(dbHA, { cenario: 'H', origemNota: dbHA.hubNFe[0]._id });
    ok(sHA.itens.length === 1 && Math.abs(sHA.itens[0].valorUnitario * sHA.itens[0].quantidade - R.custosEntrada(dbHA.hubNFe[0]).total) < 0.01 && sHA.empresa === 'WindGate', 'a partir da NF de entrada, sem cotação: itens vêm com o custo da entrada (divisor 1) para ajustar');
  }

  console.log('\nE · JeT → cliente contribuinte:');
  const mE = montar(db, 'E', 'OP40'), [e1, e2] = mE.payload.items;
  // Preço 50.000 rateado pelo FOB (2/3 e 1/3): 33.333,33 + 16.666,67
  ok(mE.pendencias.length === 0 && e1.cfop === '6102' && e1.icms_origem === '2' && mE.payload.indicador_inscricao_estadual_destinatario === 1 && mE.payload.inscricao_estadual_destinatario === '061234567', 'JeT (ES) → contribuinte (CE): CFOP 6102, origem 2, IE do cliente');
  ok(e1.valor_bruto === 33333.33 && e2.valor_bruto === 16666.67 && e1.icms_valor === 1333.33 && e2.icms_valor === 666.67, 'preço rateado 33.333,33 + 16.666,67; ICMS 4% = 1.333,33 + 666,67');
  ok(e1.pis_situacao_tributaria === '04' && e1.pis_valor === undefined && e1.cofins_situacao_tributaria === '04' && e2.pis_situacao_tributaria === '01' && e2.pis_valor === 264 && e2.cofins_valor === 1216, 'item monofásico com CST 04 e sem valor; o outro com PIS 264,00 e COFINS 1.216,00 (base 16.666,67 − 666,67)');
  ok(mE.totais.total === 50000 && mE.totais.total === mE.totais.somaItens && !e1.icms_valor_uf_destino, 'total 50.000 = soma dos itens; sem DIFAL para contribuinte');
  const dbE2 = banco(); dbE2.crm[1].contribuinte = false;
  ok(montar(dbE2, 'E', 'OP40').pendencias.some(p => /cenário F/.test(p.msg)), 'cliente não contribuinte no cenário E: pendência mandando usar o F');

  console.log('\nF · JeT → consumidor final não contribuinte (DIFAL):');
  const mF = montar(db, 'F', 'OP20'), iF = mF.payload.items[0];
  ok(mF.pendencias.length === 0 && iF.cfop === '6108' && mF.payload.consumidor_final === 1 && mF.payload.indicador_inscricao_estadual_destinatario === 9 && !mF.payload.inscricao_estadual_destinatario, 'CFOP 6108, consumidor final 1, IE indicador 9');
  // 30.000 · ICMS 4% = 1.200 · 52/91: base destino = 30.000 × 8,8 ÷ 20 = 13.200 · DIFAL = 13.200 × 20% − 1.200 = 1.440 (= 4,8% do valor)
  ok(iF.icms_valor === 1200 && iF.icms_base_calculo_uf_destino === 13200 && iF.icms_aliquota_interna_uf_destino === 20 && iF.icms_aliquota_interestadual === 4 && iF.icms_percentual_partilha === 100 && iF.icms_valor_uf_destino === 1440, 'Convênio 52/91: base do destino reduzida a 13.200 e DIFAL 1.440 (carga 8,8% − 4%)');
  ok(/Convênio ICMS 52\/91/.test(mF.payload.informacoes_adicionais_contribuinte) && mF.totais.difal === 1440 && mF.totais.total === 30000, 'redução do 52/91 citada nas informações complementares; DIFAL fora do total da nota');
  const mF2 = montar(db, 'F', 'OP20', e => ({ itens: [Object.assign(e.itens[0], { c5291: false, mono: true })] })), iF2 = mF2.payload.items[0];
  ok(iF2.icms_base_calculo_uf_destino === 30000 && iF2.icms_valor_uf_destino === 4800 && iF2.pis_situacao_tributaria === '04' && iF2.pis_valor === undefined, 'sem 52/91: base cheia e DIFAL 4.800 (20% − 4%); item monofásico com CST 04');
  const dbF3 = banco(); dbF3.crm[0].end.uf = 'PI'; dbF3.crm[0].end.codigoMunicipio = '2211001';
  ok(montar(dbF3, 'F', 'OP20').pendencias.some(p => p.campo === 'icms_aliquota_interna_uf_destino'), 'UF sem alíquota interna cadastrada: pendência, nunca um valor padrão');
  const dbF4 = banco(); dbF4.crm[0].contribuinte = true;
  ok(montar(dbF4, 'F', 'OP20').pendencias.some(p => /cenário E/.test(p.msg)), 'cliente contribuinte no cenário F: pendência mandando usar o E');

  console.log('\nG · complementar com referência:');
  const dbG = banco(); dbG.hubNFe.push(autorizada(dbG, 'D', 'OP20', Object.assign({}, mD, { entrada: R.sugerirEntrada(dbD, { cenario: 'D', opId: 'OP20' }) }), '3'.repeat(44)));
  const mG = R.montarNFe(dbG, { cenario: 'G', ambiente: 'homologacao', dataEmissao: '2026-10-29', extras: { referencia: 'n-DOP20', finalidade: 2, cfop: '6102' }, itens: [{ ncm: '84743100', descricao: 'Complemento de preço', quantidade: 1, valorUnitario: 100 }] });
  ok(mG.pendencias.length === 0 && mG.payload.finalidade_emissao === 2 && mG.payload.notas_referenciadas[0].chave_nfe === '3'.repeat(44) && mG.empresa === 'WindGate', 'finalidade 2 com a chave da nota original, emitida pela mesma empresa');
  ok(mG.payload.items[0].icms_valor === 4 && mG.payload.items[0].pis_valor === 1.58 && mG.payload.items[0].cofins_valor === 7.3 && mG.payload.cnpj_destinatario === '11222333000181', 'segue a tributação da original (4%, PIS e COFINS) e o mesmo destinatário');
  const refPy = dbG.hubNFe.find(x => x._id === 'n-DOP20').payload;
  const mGd = R.montarNFe(dbG, { cenario: 'G', ambiente: 'producao', empresa: 'JeT', dataEmissao: '2026-10-29', destinatario: { nome: 'OUTRO', cnpj: '99888777000166', uf: 'SP' }, extras: { referencia: 'n-DOP20', finalidade: 2, cfop: '6102' }, itens: [{ ncm: '84743100', descricao: 'x', quantidade: 1, valorUnitario: 10 }] });
  ok(mGd.empresa === dbG.hubNFe.find(x => x._id === 'n-DOP20').empresa && mGd.payload.cnpj_destinatario === refPy.cnpj_destinatario && mGd.payload.uf_destinatario === refPy.uf_destinatario
    && mGd.payload.logradouro_destinatario === refPy.logradouro_destinatario && mGd.payload.inscricao_estadual_destinatario === refPy.inscricao_estadual_destinatario && mGd.avisos.some(a => /iguais aos da nota original/.test(a)),
    'complementar: remetente e destinatário iguais aos da nota original, mesmo com outros digitados');
  const sG = R.sugerirEntrada(dbG, { cenario: 'G', referencia: 'n-DOP20' });
  ok(sG.itens.length === 1 && sG.itens[0].codigo === '001' && sG.itens[0].descricao === 'NOTA FISCAL COMPLEMENTAR' && sG.itens[0].ncm === refPy.items[0].codigo_ncm && sG.extras.cfop === refPy.items[0].cfop, 'complementar nasce com o item 001 NOTA FISCAL COMPLEMENTAR (NCM e CFOP da original)');
  const mG1 = R.montarNFe(dbG, Object.assign({}, sG, { ambiente: 'homologacao', dataEmissao: '2026-10-29', itens: [Object.assign({}, sG.itens[0], { outras: 300 })] }));
  ok(mG1.pendencias.length === 0 && mG1.payload.items[0].codigo_produto === '001' && mG1.payload.items[0].valor_outras_despesas === 300 && mG1.totais.total === 300, 'item 001 só com outras despesas: sem pendências, total 300');
  const dbGA = banco(); dbGA.hubNFe.push(autorizada(dbGA, 'A', 'OP20', mA, '4'.repeat(44)));
  const sGA = R.sugerirEntrada(dbGA, { cenario: 'G', referencia: 'n-AOP20' });
  const mGA = R.montarNFe(dbGA, Object.assign({}, sGA, { ambiente: 'producao', dataEmissao: '2026-10-29', itens: [Object.assign({}, sGA.itens[0], { outras: 500 })] })), xGA = mGA.payload.items[0];
  ok(!mGA.pendencias.some(p => p.campo === 'icms_aliquota') && xGA.cfop === '3102' && mGA.payload.tipo_documento === 0 && xGA.icms_situacao_tributaria === iA.icms_situacao_tributaria && xGA.valor_outras_despesas === 500,
    'complementar da NF de entrada (A): sem pendência de ICMS interestadual; CST, CFOP 3102 e entrada iguais aos da original' + (mGA.pendencias.length ? ': ' + mGA.pendencias.map(p => p.msg).join(' | ') : ''));
  ok(xGA.icms_valor === 0 && xGA.icms_base_calculo === 0 && xGA.icms_aliquota === 0 && !xGA.pis_valor && !xGA.cofins_valor && mGA.totais.total === 500, 'complementar da entrada: base, alíquota e ICMS zerados como na original e sem PIS/COFINS-importação de novo; total 500');
  ok(JSON.stringify(xGA.documentos_importacao) === JSON.stringify(iA.documentos_importacao) && xGA.documentos_importacao[0].numero && xGA.documentos_importacao[0].adicoes.length && xGA.ii_valor === 0 && xGA.ii_base_calculo === 0,
    'complementar com CFOP 3102: dados da DI (número, registro, desembaraço, adição) copiados da original, II zerado (rejeição 525)');
  const mGsem = R.montarNFe(dbGA, Object.assign({}, sGA, { ambiente: 'producao', dataEmissao: '2026-10-29', extras: Object.assign({}, sGA.extras, { referencia: '5'.repeat(44) }), itens: [Object.assign({}, sGA.itens[0], { outras: 500, cfop: '3102' })] }));
  ok(mGsem.pendencias.some(p => /dados da DI/.test(p.msg)), 'CFOP de importação sem a nota original no sistema: pendência pedindo a NF de entrada, em vez da rejeição na SEFAZ');
  const mGo = R.montarNFe(dbG, { cenario: 'G', ambiente: 'homologacao', dataEmissao: '2026-10-29', extras: { referencia: 'n-DOP20', finalidade: 2, cfop: '6102' }, itens: [{ ncm: '84743100', descricao: 'Complemento de despesas', quantidade: 1, valorUnitario: 0, outras: 250 }] }), xGo = mGo.payload.items[0];
  ok(mGo.pendencias.length === 0 && xGo.valor_outras_despesas === 250 && mGo.totais.outras === 250 && mGo.totais.total === 250 && xGo.icms_base_calculo === 250 && xGo.icms_valor === 10, 'complementar: outras despesas no item (sem valor de produto), no total e na base do ICMS');
  ok(R.montarNFe(dbG, { cenario: 'G', ambiente: 'homologacao', extras: { finalidade: 2, cfop: '6102' }, itens: [{ ncm: '84743100', descricao: 'x', quantidade: 1, valorUnitario: 1 }] }).pendencias.some(p => p.campo === 'notas_referenciadas'), 'sem a nota original: pendência (notas_referenciadas é obrigatório)');

  console.log('\nTributos por data:');
  const m27 = R.montarNFe(db, Object.assign(R.sugerirEntrada(db, { cenario: 'C', opId: 'OP30' }), { ambiente: 'homologacao', dataEmissao: '2027-03-01' }));
  ok(m27.payload.items[0].pis_situacao_tributaria === '08' && m27.payload.items[0].pis_valor === undefined && m27.payload.items[0].ipi_valor === 0 && m27.pendencias.some(p => p.campo === 'ibs_cbs'), '2027: PIS/COFINS extintos (CST 08), IPI zerado e IBS/CBS obrigatório até o contador definir');
  const db26 = banco(); db26.hubPainel._nfeCenarios = { C: { campos: { ibs_cbs_cst: '000', ibs_cbs_classificacao: '000001' } } };
  const i26 = R.montarNFe(db26, Object.assign(R.sugerirEntrada(db26, { cenario: 'C', opId: 'OP30' }), { ambiente: 'homologacao', dataEmissao: '2026-10-29' })).payload.items[0];
  ok(i26.ibs_cbs_base_calculo === 14701.5 && i26.cbs_aliquota === 0.9 && i26.cbs_valor === 132.31 && i26.ibs_uf_aliquota === 0.1 && i26.ibs_uf_valor === 14.7, '2026 com o grupo definido: base = 20.000 − ICMS − PIS − COFINS = 14.701,50; CBS 0,9% = 132,31 e IBS 0,1% = 14,70 (informativos)');

  /* Entrada de importação: vale a data de registro da DUIMP (fato gerador), não a da nota. */
  const entA = (reg, emissao, mexe) => { const d = banco(); const g = d.ops[0].duimpDados.geral; if (reg) g.dataRegistro = reg; if (mexe) d.ops[0].duimpDados.itens.forEach(mexe); return R.montarNFe(d, { cenario: 'A', opId: 'OP20', ambiente: 'homologacao', dataEmissao: emissao }); };
  const e26 = entA('', '2027-01-15'), e26b = entA('', '2027-04-10');
  ok(e26.totais.total === 13579.23 && e26b.totais.total === 13579.23 && e26b.payload.items[0].pis_valor === 210 && e26b.avisos.some(a => /antes do início da CBS/.test(a)), 'DUIMP de 2026 com nota em 2027: PIS 210 e COFINS 965 pagos na DUIMP continuam na nota (total 13.579,23)');
  const eJan = entA('2027-01-11', '2027-01-15', i => { delete i.tributos.cbs; delete i.tributos.ibsUf; delete i.tributos.ibsMun; }), xJ = eJan.payload.items[0];
  ok(eJan.pendencias.length === 0 && eJan.totais.total === 13579.23 && xJ.pis_valor === 210 && xJ.cofins_valor === 965 && xJ.cbs_aliquota === 10.4 && xJ.cbs_valor === 1290.04 && xJ.ibs_uf_aliquota === 0.05 && xJ.ibs_mun_aliquota === 0.05 && xJ.ibs_uf_valor === 6.2 && xJ.ibs_mun_valor === 6.2 && xJ.ibs_valor_total === 12.4, 'DUIMP de janeiro/2027: PIS/COFINS cobrados; CBS 10,4% = 1.290,04 e IBS 6,20 + 6,20 só destacados, fora do total');
  const eMar = entA('2027-03-10', '2027-03-15', i => { delete i.tributos.pis; delete i.tributos.cofins; }), xM = eMar.payload.items[0];
  ok(xM.pis_valor === undefined && xM.pis_situacao_tributaria !== '01' && eMar.totais.pis === 0 && eMar.totais.cofins === 0, 'DUIMP de março/2027: sem PIS/COFINS');
  const dbJ = banco(); dbJ.hubPainel._nfeCenarios = { C: { campos: { ibs_cbs_cst: '000', ibs_cbs_classificacao: '000001' } } };
  const sJ = Object.assign(R.sugerirEntrada(dbJ, { cenario: 'C', opId: 'OP30' }), { ambiente: 'homologacao', dataEmissao: '2027-02-28' }), mJ = R.montarNFe(dbJ, sJ), iJ = mJ.payload.items[0];
  ok(iJ.pis_situacao_tributaria === '01' && iJ.pis_valor > 0 && iJ.cbs_aliquota === 10.4 && iJ.ibs_uf_aliquota === 0.05 && iJ.ibs_mun_aliquota === 0.05 && mJ.payload.valor_total === R.montarNFe(dbJ, Object.assign({}, sJ, { dataEmissao: '2026-10-29' })).payload.valor_total, 'venda em fevereiro/2027: PIS/COFINS normais, CBS e IBS destacados e fora do total da nota');
  const nJ = { entrada: sJ, payload: mJ.payload, ambiente: 'homologacao' };
  ok(R.tributosDesatualizados(dbJ, nJ, '2027-02-28').length === 0 && ['PIS', 'COFINS'].every(x => R.tributosDesatualizados(dbJ, nJ, '2027-03-01').includes(x)), 'nota montada em fevereiro e enviada em março é barrada para recalcular');

  console.log('\nReferência e permissões (regras puras):');
  const dbR = banco(); dbR.hubNFe = [{ ref: 'wg-sf-op20-a-1' }, { ref: 'wg-sf-op20-a-2', refsAnteriores: ['wg-sf-op20-a-3'] }];
  ok(R.proximaRef(dbR, 'WindGate', 'OP20', 'A') === 'wg-sf-op20-a-4' && R.proximaRef(dbR, 'JeT', 'OP20', 'F') === 'wg-jet-op20-f-1', 'referência única por empresa/operação/cenário, sem reaproveitar uma já usada');
  const nt = { status: 'conferida', montadoPor: 'davi', pendencias: [], ambiente: 'producao' };
  ok(!R.podeAcao(dbR, 'davi', nt, 'transmitir', 'producao').ok && R.podeAcao(dbR, 'pedro', nt, 'transmitir', 'producao').ok, 'produção com conferência cruzada: quem montou não transmite; o outro emissor transmite');
  ok(R.podeAcao(dbR, 'davi', Object.assign({}, nt, { ambiente: 'homologacao' }), 'transmitir', 'homologacao').ok, 'homologação: um só basta');
  dbR.hubPainel._nfeConfig = { conferenciaCruzada: false };
  ok(R.podeAcao(dbR, 'davi', nt, 'transmitir', 'producao').ok, 'conferência cruzada desligada pelo Davi: ele mesmo transmite');
  ok(['samir', 'matheus', 'ivina', 'oneide'].every(k => R.podeAcao(dbR, k, null, 'montar', 'homologacao').codigo === 403) && R.pode(dbR, 'samir', 'nfe.ver') && !R.pode(dbR, 'samir', 'nfe.emitir'), 'Samir vê e não emite; Matheus, Ívina e Oneide não emitem');

  /* ======================= Servidor ======================= */
  console.log('\nServidor (Focus simulada):');
  fs.writeFileSync(TMP, JSON.stringify(banco()));
  const app = require('../src/server');
  const focus = require('../src/services/nfe.service');
  const auth = require('../src/services/auth.service');
  const srv = app.listen(0), base = `http://127.0.0.1:${srv.address().port}`;
  const F = { notas: {}, posts: 0, chamadas: [] };
  const resp = (status, corpo, tipo) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => tipo || 'application/json' }, text: async () => typeof corpo === 'string' ? corpo : JSON.stringify(corpo), arrayBuffer: async () => Buffer.from(typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
  focus._usarFetch(async (url, o) => {
    F.chamadas.push({ url, metodo: o.method, auth: o.headers.Authorization });
    const u = new URL(url), m = u.pathname.match(/^\/v2\/nfe\/([^/]+)(\/\w+)?$/);
    if (!url.startsWith('https://homologacao.focusnfe.com.br') && !url.startsWith('https://api.focusnfe.com.br')) return resp(599, 'fora da Focus');
    if (u.pathname.startsWith('/arquivos/')) return resp(200, 'conteudo de ' + u.pathname, 'application/octet-stream');
    if (u.pathname === '/v2/nfe/danfe') return resp(200, '%PDF-1.4 previa', 'application/pdf');
    if (u.pathname === '/v2/nfe' && o.method === 'POST') { F.posts++; const ref = u.searchParams.get('ref'); F.notas[ref] = F.reprovar === ref ? { status: 'erro_autorizacao', status_sefaz: '539', mensagem_sefaz: 'Rejeição: Duplicidade de NF-e com diferença na chave' } : { status: 'processando_autorizacao', ref }; F.ultimoCorpo = JSON.parse(o.body); return resp(202, F.notas[ref]); }
    if (m && o.method === 'GET') return F.notas[decodeURIComponent(m[1])] ? resp(200, F.notas[decodeURIComponent(m[1])]) : resp(404, { codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada.' });
    if (m && o.method === 'DELETE') { F.notas[decodeURIComponent(m[1])] = Object.assign({}, F.notas[decodeURIComponent(m[1])], { status: 'cancelado' }); return resp(200, { status: 'cancelado', status_sefaz: '135', mensagem_sefaz: 'Evento registrado e vinculado a NF-e', caminho_xml_cancelamento: '/arquivos/canc.xml' }); }
    if (m && m[2] === '/carta_correcao') return resp(200, { status: 'autorizado', status_sefaz: '135', mensagem_sefaz: 'Evento registrado', numero_carta_correcao: 1, caminho_xml_carta_correcao: '/arquivos/cce.xml', caminho_pdf_carta_correcao: '/arquivos/cce.pdf' });
    if (m && m[2] === '/email') return resp(200, { mensagem: 'agendado' });
    return resp(400, { codigo: 'requisicao_invalida' });
  });
  focus._usarArmazenamento(async nome => 'https://storage.teste/' + nome);
  const autorizar = (ref, chave, numero) => { F.notas[ref] = { status: 'autorizado', ref, status_sefaz: '100', mensagem_sefaz: 'Autorizado o uso da NF-e', chave_nfe: 'NFe' + chave, numero, serie: '1', protocolo: '1352600000' + numero, caminho_xml_nota_fiscal: `/arquivos/${ref}.xml`, caminho_danfe: `/arquivos/${ref}.pdf` }; };
  const tk = {}; ['samir', 'davi', 'matheus', 'ivina', 'pedro', 'oneide'].forEach(k => { tk[k] = auth.emitirToken(k); });
  const chamar = async (quem, metodo, caminho, corpo) => { const r = await fetch(base + caminho, { method: metodo, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk[quem] }, body: corpo ? JSON.stringify(corpo) : undefined }); const tipo = r.headers.get('content-type') || ''; return { status: r.status, tipo, j: /json/.test(tipo) ? await r.json() : null, texto: /json/.test(tipo) ? '' : await r.text() }; };
  const lerDB = async quem => (await chamar(quem, 'GET', '/api/db')).j.db;
  const respostas = [];

  const corpoA = { cenario: 'A', opId: 'OP20' };
  require('../src/services/portal-unico.service')._usarRequisicao(async url => /autenticar$/.test(new URL(url).pathname)
    ? { status: 200, headers: { 'set-token': 'Bearer sim', 'x-csrf-token': 'c' }, corpo: '' } : { status: 200, headers: {}, corpo: JSON.stringify({ numero: NUM20, versao: '1' }) });
  for (const k of ['samir', 'matheus', 'ivina', 'oneide']) { const r = await chamar(k, 'POST', '/api/nfe/montar', corpoA); ok(r.status === 403, `${k} não monta NF-e (403)`); }
  let r = await chamar('davi', 'POST', '/api/nfe/montar', corpoA); respostas.push(r);
  const nA = r.j.nota;
  ok(r.status === 200 && nA.pendencias.length === 0 && nA.status === 'rascunho' && nA.ref === REF_A && nA.ambiente === 'homologacao' && nA.montadoPor === 'davi', 'Davi monta a entrada no servidor: rascunho, referência estável, homologação, sem pendências');
  ok(nA.totais.total === 13579.23, 'o servidor chega ao mesmo total conferido à mão (13.579,23)');
  r = await chamar('pedro', 'POST', '/api/nfe/montar', { cenario: 'B', opId: 'OP20' }); respostas.push(r);
  const nP = r.j.nota;
  ok(r.status === 200 && nP.pendencias.some(p => p.campo === 'cfop') && nP.ref === 'wg-sf-op20-b-1' && nP.montadoPor === 'pedro', 'o contador monta pelo servidor (sem ler operações nem cotações) e recebe as pendências');
  r = await chamar('davi', 'POST', `/api/nfe/${nP._id}/conferir`);
  ok(r.status === 409, 'nota com pendência não é conferida (409)');
  const chamadasAntes = F.chamadas.length;
  r = await chamar('davi', 'POST', `/api/nfe/${nP._id}/previa`);
  ok(r.status === 409 && /Resolva antes da prévia/.test(r.j.message) && r.j.pendencias.length && F.chamadas.length === chamadasAntes, 'nota com pendência não vai à Focus nem para a prévia: a tela mostra a pendência');
  r = await chamar('davi', 'POST', `/api/nfe/${nP._id}/transmitir`);
  ok(r.status === 409 && F.posts === 0, 'nota com pendência não é transmitida e nada vai à Focus');

  r = await chamar('davi', 'POST', `/api/nfe/${nA._id}/previa`);
  ok(r.status === 200 && /pdf/.test(r.tipo) && /%PDF/.test(r.texto), 'prévia do DANFE volta como PDF, sem transmitir');
  r = await chamar('davi', 'POST', `/api/nfe/${nA._id}/transmitir`);
  ok(r.status === 409 && F.posts === 0, 'rascunho não transmite: precisa conferir antes');
  r = await chamar('davi', 'POST', `/api/nfe/${nA._id}/conferir`);
  ok(r.status === 200 && r.j.nota.status === 'conferida' && r.j.nota.conferidoPor === 'davi', 'homologação: quem montou também confere');
  r = await chamar('davi', 'POST', `/api/nfe/${nA._id}/transmitir`); respostas.push(r);
  ok(r.status === 200 && r.j.nota.status === 'enviada' && F.posts === 1 && r.j.nota.transmitidoPor === 'davi', 'transmitida: um POST na Focus, nota enviada');
  const ultimo = F.chamadas.filter(c => c.metodo === 'POST' && /\/v2\/nfe\?ref=/.test(c.url)).pop();
  ok(/ref=wg-sf-duimp-26br00000123456-a-1$/.test(ultimo.url) && ultimo.auth === 'Basic ' + Buffer.from('tk-sf-secreto:').toString('base64') && /^homologacao/.test(new URL(ultimo.url).host), 'POST com ?ref=, token da SF e servidor de homologação');
  ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/.test(F.ultimoCorpo.data_emissao) && F.ultimoCorpo.items[0].documentos_importacao[0].numero === '26BR00000123456', 'data de emissão do momento do envio (fuso de SP); DUIMP no item');
  const cb = F.ultimoCorpo;
  ok(cb.valor_produtos === 9500 && cb.valor_frete === 480 && cb.valor_seguro === 20 && cb.valor_total_ii === 2000 && cb.valor_ipi === 0 && cb.valor_pis === 210 && cb.valor_cofins === 965 && cb.valor_outras_despesas === 154.23 && cb.icms_valor_total === 0 && cb.valor_total === 13579.23 && cb.data_entrada_saida === cb.data_emissao,
    'totais do cabeçalho enviados à Focus: total 13.579,23 da nota (com PIS, COFINS e AFRMM) e data de entrada = emissão');
  ok(cb.ibs_cbs_base_calculo === 12404.23 && cb.cbs_valor_total === 111.64 && cb.ibs_valor_total === 12.4, 'totais do IBS/CBS no cabeçalho: base 12.404,23, CBS 111,64, IBS 12,40');
  const tF = R.totaisCabecalho(mF.payload.items), tC = R.totaisCabecalho(mC.payload.items);
  ok(tF.valor_total === 30000 && tF.icms_valor_total === 1200 && tF.icms_valor_total_uf_destino === 1440 && tC.valor_total === 21000 && tC.valor_ipi === 1000 && tC.icms_base_calculo === 20000, 'saídas: total 30.000 com DIFAL 1.440 no cabeçalho (fora do total); C com IPI por fora = 21.000');
  r = await chamar('davi', 'POST', `/api/nfe/${nA._id}/transmitir`);
  ok(r.status === 200 && r.j.jaEnviada && F.posts === 1, 'transmitir de novo só consulta: continua 1 POST');
  const [t1, t2] = await Promise.all([chamar('davi', 'POST', `/api/nfe/${nA._id}/transmitir`), chamar('davi', 'POST', `/api/nfe/${nA._id}/transmitir`)]);
  ok(F.posts === 1 && [t1.status, t2.status].every(s => s === 200 || s === 409), 'dois cliques ao mesmo tempo: nenhum POST a mais');

  console.log('\nWebhook e autorização:');
  autorizar(REF_A, '2'.repeat(44), '101');
  r = await fetch(base + '/api/webhooks/focus/errado', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: REF_A }) });
  ok(r.status === 401, 'aviso com token errado é recusado (401)');
  r = await fetch(base + '/api/webhooks/focus/wh-123', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: REF_A, status: 'cancelado' }) });
  const jw = await r.json();
  ok(r.status === 200 && jw.status === 'autorizada', 'aviso da Focus dispara a consulta: o status vem da consulta (autorizada), não do corpo do aviso');
  let dbS = await lerDB('davi'), nAut = dbS.hubNFe.find(n => n._id === nA._id);
  ok(nAut.status === 'autorizada' && nAut.chave === '2'.repeat(44) && nAut.numero === '101' && nAut.protocolo === '1352600000101', 'chave, número e protocolo gravados');
  ok(nAut.xmlLink === 'https://storage.teste/NFe_101_SF.xml' && nAut.danfeLink === 'https://storage.teste/NFe_101_SF.pdf' && nAut.arquivosSalvos, 'XML e DANFE baixados da Focus e guardados no Storage');
  const doc = dbS.docs.find(d => d.nfe === nA._id), notaF = dbS.hubNotas.find(n => n.nfe === nA._id);
  ok(doc && doc.op === 'OP20' && doc.tipo === 'nfe' && doc.link === nAut.danfeLink, 'documento criado no GED da operação');
  ok(notaF && notaF.chave === nAut.chave && notaF.tipo === 'entrada' && notaF.empresa === 'WindGate' && notaF.valor === 13579.23 && notaF.xmlLink === nAut.xmlLink, 'registrada em hubNotas como nota de entrada, para o Fiscal e o contador');
  r = await fetch(base + '/api/webhooks/focus/wh-123', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: REF_A }) });
  dbS = await lerDB('davi');
  ok(dbS.docs.filter(d => d.nfe === nA._id).length === 1 && dbS.hubNotas.filter(n => n.nfe === nA._id).length === 1, 'aviso repetido não duplica documento nem nota fiscal');

  console.log('\nReferência que já existe na Focus vira consulta:');
  r = await chamar('davi', 'POST', '/api/nfe/montar', { cenario: 'C', opId: 'OP30', dataEmissao: '2026-10-29' });
  const nC = r.j.nota; await chamar('davi', 'POST', `/api/nfe/${nC._id}/conferir`);
  autorizar(nC.ref, '4'.repeat(44), '202');
  r = await chamar('davi', 'POST', `/api/nfe/${nC._id}/transmitir`);
  ok(r.status === 200 && r.j.jaExistia && r.j.nota.status === 'autorizada' && F.posts === 1, 'referência já registrada: consulta e autoriza, sem POST novo');

  console.log('\nRejeição:');
  r = await chamar('davi', 'POST', '/api/nfe/montar', { cenario: 'D', opId: 'OP20' });
  const nD = r.j.nota; await chamar('davi', 'POST', `/api/nfe/${nD._id}/conferir`);
  F.reprovar = nD.ref;
  r = await chamar('davi', 'POST', `/api/nfe/${nD._id}/transmitir`);
  ok(r.j.nota.status === 'rejeitada' && /Duplicidade/.test(r.j.nota.mensagemSefaz) && r.j.nota.statusSefaz === '539', 'rejeição mostra a mensagem da SEFAZ em português, com o código');
  r = await chamar('davi', 'POST', '/api/nfe/montar', { id: nD._id });
  ok(r.status === 200 && r.j.nota.status === 'rascunho' && r.j.nota.ref === nD.ref, 'rejeitada volta a rascunho com a MESMA referência');
  F.reprovar = null;

  console.log('\nCancelamento e carta de correção:');
  r = await chamar('samir', 'POST', `/api/nfe/${nA._id}/cancelar`, { justificativa: 'Erro no valor da mercadoria informado' });
  ok(r.status === 403, 'Samir não cancela (403)');
  r = await chamar('davi', 'POST', `/api/nfe/${nA._id}/cancelar`, { justificativa: 'curta' });
  ok(r.status === 400, 'justificativa com menos de 15 caracteres é recusada');
  r = await chamar('davi', 'POST', `/api/nfe/${nC._id}/carta-correcao`, { correcao: 'Corrigir o endereço de entrega para Rua B, 20' });
  ok(r.status === 200 && r.j.nota.cartas.length === 1 && r.j.nota.cartas[0].pdfLink === 'https://storage.teste/NFe_202_CCe1.pdf', 'carta de correção registrada com PDF e histórico');
  r = await chamar('pedro', 'POST', `/api/nfe/${nA._id}/cancelar`, { justificativa: 'Erro no valor da mercadoria informado' });
  ok(r.status === 200 && r.j.nota.status === 'cancelada' && r.j.nota.canceladoPor === 'pedro' && r.j.nota.xmlCancelamentoLink, 'o contador cancela dentro do prazo; XML do cancelamento guardado');
  dbS = await lerDB('davi');
  ok(dbS.hubNotas.find(n => n.nfe === nA._id).cancelada === true && /CANCELADA/.test(dbS.docs.find(d => d.nfe === nA._id).obs), 'cancelamento marcado no Fiscal e no GED (nada apagado)');
  await chamar('davi', 'POST', '/api/nfe/config', { prazoCancelamentoHoras: 0.00001 });
  await new Promise(x => setTimeout(x, 60));
  r = await chamar('davi', 'POST', `/api/nfe/${nC._id}/cancelar`, { justificativa: 'Erro no valor da mercadoria informado' });
  ok(r.status === 409 && /prazo/i.test(r.j.message) && F.chamadas.filter(c => c.metodo === 'DELETE').length === 1, 'fora do prazo de cancelamento: recusado antes de chamar a Focus');
  await chamar('davi', 'POST', '/api/nfe/config', { prazoCancelamentoHoras: 24 });

  console.log('\nProdução e conferência cruzada:');
  process.env.FOCUS_NFE_AMBIENTE = 'producao';
  r = await chamar('davi', 'POST', `/api/nfe/${nD._id}/transmitir`);
  ok(r.status === 409, 'nota montada em homologação não vai para produção (409)');
  r = await chamar('pedro', 'POST', '/api/nfe/cenarios', { k: 'C', conferir: true, obs: 'conferido com a Gil' });
  ok(r.status === 200 && r.j.cenarios.find(c => c.k === 'C').conferido.por === 'pedro', 'o contador marca o cenário C como conferido');
  r = await chamar('davi', 'POST', '/api/nfe/cenarios', { k: 'C', campos: { cfop_interna: '5101' } });
  ok(r.status === 403, 'só a diretoria edita o cenário');
  r = await chamar('davi', 'POST', '/api/nfe/montar', { cenario: 'C', opId: 'OP30' });
  const nPr = r.j.nota;
  ok(nPr.ambiente === 'producao' && nPr.pendencias.length === 0 && nPr.payload.nome_destinatario === 'Encomendante AL', 'produção: nota de cenário conferido, sem o texto de homologação');
  r = await chamar('davi', 'POST', `/api/nfe/${nPr._id}/conferir`);
  ok(r.status === 409, 'produção: quem montou não confere (409)');
  r = await chamar('pedro', 'POST', `/api/nfe/${nPr._id}/conferir`);
  ok(r.status === 200, 'o Pedro confere a nota do Davi');
  const postsAntes = F.posts;
  r = await chamar('davi', 'POST', `/api/nfe/${nPr._id}/transmitir`);
  ok(r.status === 409 && F.posts === postsAntes, 'produção: quem montou não transmite (409) e nada vai à Focus');
  r = await chamar('pedro', 'POST', `/api/nfe/${nPr._id}/transmitir`);
  const ultProd = F.chamadas.filter(c => c.metodo === 'POST' && /\/v2\/nfe\?ref=/.test(c.url)).pop();
  ok(r.status === 200 && F.posts === postsAntes + 1 && /^api\.focusnfe/.test(new URL(ultProd.url).host), 'o Pedro transmite em produção pelo servidor de produção');
  r = await chamar('pedro', 'POST', '/api/nfe/config', { conferenciaCruzada: false });
  ok(r.status === 403, 'só o Davi desliga a conferência cruzada');
  r = await chamar('davi', 'POST', '/api/nfe/config', { conferenciaCruzada: false });
  ok(r.status === 200 && r.j.config.conferenciaCruzada === false, 'o Davi desliga a conferência cruzada');
  process.env.FOCUS_NFE_AMBIENTE = 'homologacao';

  console.log('\nLeitura e gravação por perfil:');
  ok((await lerDB('samir')).hubNFe.length >= 4, 'Samir lê as NF-e');
  for (const k of ['ivina', 'oneide']) ok(!(await lerDB(k)).hubNFe, `${k} não lê hubNFe`);
  r = await chamar('ivina', 'GET', `/api/nfe/${nA._id}/status`);
  ok(r.status === 403, 'Quem não tem nfe.ver não consulta NF-e (403)');
  r = await chamar('samir', 'GET', `/api/nfe/${nC._id}/status`);
  ok(r.status === 200 && r.j.nota.status === 'autorizada', 'Samir acompanha a situação');
  const lp = await lerDB('pedro');
  ok(lp.hubNFe.length >= 4 && !lp.ops && !lp.fin && !lp.quotes && !lp.crm && lp.hubNotas, 'o contador lê hubNFe e notas, e continua sem operações, financeiro, cotações e CRM');
  const antesC = (await lerDB('davi')).hubNFe.find(n => n._id === nC._id);
  r = await chamar('pedro', 'POST', '/api/db', { hubNFe: [Object.assign({}, antesC, { status: 'rascunho', chave: '9'.repeat(44), obs: 'lançada no SPED' }), { _id: 'nfe-forjada', status: 'autorizada' }], ops: [{ _id: 'o20', id: 'OP20', cliente: 'HACK' }], fin: [], _removidos: { o30: Date.now(), [nA._id]: Date.now() } });
  dbS = await lerDB('davi');
  const depoisC = dbS.hubNFe.find(n => n._id === nC._id);
  ok(r.status === 200 && depoisC.obs === 'lançada no SPED' && depoisC.status === 'autorizada' && depoisC.chave === '4'.repeat(44), 'o contador grava hubNFe (a observação) e o servidor preserva status e chave');
  ok(!dbS.hubNFe.some(n => n._id === 'nfe-forjada') && dbS.hubNFe.some(n => n._id === nA._id), 'nota criada pelo /api/db é descartada; NF-e não é excluída');
  ok(dbS.ops.find(o => o.id === 'OP20').cliente === 'Custódio Máquinas' && dbS.ops.some(o => o.id === 'OP30') && dbS.fin.length === 1, 'nada além de hubNFe: operação e financeiro intactos');
  r = await chamar('davi', 'POST', '/api/db', { hubNFe: [Object.assign({}, depoisC, { status: 'cancelada' })], hubPainel: { _nfeConfig: { conferenciaCruzada: true } } });
  dbS = await lerDB('davi');
  ok(dbS.hubNFe.find(n => n._id === nC._id).status === 'autorizada' && dbS.hubPainel._nfeConfig.conferenciaCruzada === false, 'nem quem emite muda status ou configuração pelo /api/db: só pelas rotas');
  const acesso = require('../src/services/acesso.service');
  const gp = acesso.paraGravacao(dbS, { hubNFe: [Object.assign({}, depoisC, { obs: 'x' })], quotes: { q: {} }, crm: [{ _id: 'z' }] }, 'pedro');
  ok(Object.keys(gp).sort().join() === '_removidos,hubNFe' && gp.hubNFe[0].obs === 'x', 'filtro do contador: só hubNFe passa');

  console.log('\nIntegrações e segredo:');
  r = await chamar('davi', 'GET', '/api/integracoes');
  ok(r.j.integracoes.nfeEmissao.ok && /homologação/.test(r.j.integracoes.nfeEmissao.detalhe), 'Integrações mostra a emissão de NF-e ligada e o ambiente');
  r = await chamar('davi', 'GET', '/api/nfe/contexto'); respostas.push(r);
  ok(r.j.tokens.WindGate && r.j.tokens.JeT && r.j.ambiente === 'homologacao', 'contexto diz só se há token, nunca qual');
  const tudo = JSON.stringify(respostas.map(x => x.j)) + JSON.stringify(await lerDB('davi')) + JSON.stringify(await lerDB('pedro'));
  ok(!tudo.includes('tk-sf-secreto') && !tudo.includes('tk-jet-secreto') && !tudo.includes(Buffer.from('tk-sf-secreto:').toString('base64')), 'o token da Focus não aparece em nenhuma resposta nem no banco');
  ok(F.chamadas.every(c => /focusnfe\.com\.br/.test(c.url)), 'todas as chamadas à Focus passaram pelo simulador');

  srv.close(); try { fs.unlinkSync(TMP); fs.unlinkSync(TMP + '.bak'); } catch (e) {}
  console.log(`\n${passou} verificações passaram, ${falhou} falharam.`);
  process.exit(falhou ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
