/* =====================================================================
   WindGate Hub 2.0 — Cotações & Propostas (sem tela).

   O motor de cálculo da cotação foi validado centavo a centavo contra a
   operação AsaSul e NÃO pode mudar. Aqui ele roda sem DOM: as mesmas
   fórmulas do `calc()` / `updatePrice()` do sistema atual, lendo os campos
   gravados na cotação em vez dos inputs da tela. O teste
   test/cotacoes.test.js carrega o sistema atual de verdade, roda o `calc()`
   original e confere que os dois chegam aos mesmos números em centenas de
   cotações. O motor triangular é o MESMO trecho do index.html, copiado entre
   os marcadores triangular-core (o teste confere que é idêntico).

   O formato gravado é exatamente o do sistema atual: `quotes[id]` com
   fields (strings, como vêm dos inputs), items, exps, fotos, blocos, status
   e `qindex` com o resumo da lista. Os dois sistemas abrem as mesmas
   cotações.
   ===================================================================== */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(require('./regras.js'));
  else Object.assign(raiz.WG, fabrica(raiz.WG));
})(typeof self !== 'undefined' ? self : this, function (W) {

  /* Alíquota interna de ICMS por UF (2026) — a mesma tabela do sistema atual. */
  const ICMS_INTERNO = {
    AC: 19, AL: 20, AM: 20, AP: 18, BA: 20.5, CE: 20, DF: 20, ES: 17, GO: 19,
    MA: 23, MG: 18, MS: 17, MT: 17, PA: 19, PB: 20, PE: 20.5, PI: 22.5, PR: 19.5,
    RJ: 20, RN: 20, RO: 19.5, RR: 20, RS: 17, SC: 17, SE: 20, SP: 18, TO: 20
  };
  const SEM_DIFAL = 'Outro (sem ST)';   // valor antigo, preservado nas cotações salvas

  const DEFAULT_EXPS = [
    { l: 'Scanner', v: 600 }, { l: 'Armazenagem porto', v: 0 }, { l: 'Documentation fee (BL)', v: 649 },
    { l: 'THC destino', v: 1376 }, { l: 'Logistic fee', v: 163 }, { l: 'Taxas bancárias', v: 180 }
  ];
  /* Campos gravados em quotes[id].fields — mesma lista e mesma ordem do snapshot() do sistema atual. */
  const CAMPOS = ['tipoOp', 'servFora', 'fabSinal', 'desR1', 'desR2', 'desR3', 'opNum', 'cliente', 'ufDestino', 'mercadoria', 'origem', 'destino', 'incoterm', 'modalCntr', 'qtdCntr', 'prazo', 'validade',
    'txFrete', 'txDesp', 'pctInv', 'icmsEnt', 'icmsDest', 'pisS', 'cofS', 'ipiS', 'mkp', 'mkSF', 'mkJT', 'outrasAdu', 'aliqST',
    'freteUSD', 'seguro', 'capatazia', 'transporte', 'siscomex', 'afrmm', 'honorarios', 'margemPct', 'margemBRL'];
  /* Valores de uma cotação nova (newQuote do sistema atual). */
  const PADRAO = { tipoOp: 'direta', servFora: '0', fabSinal: '30', desR1: '', desR2: '', desR3: '', opNum: '', cliente: '', ufDestino: 'CE', mercadoria: '', origem: '', destino: 'Fortaleza/CE',
    incoterm: 'FOB', modalCntr: 'FCL', qtdCntr: '1', prazo: '60', validade: '7', validadeFrete: '', txFrete: '5.3', txDesp: '5.1', pctInv: '70', icmsEnt: '1.6', icmsDest: '4', pisS: '1.65',
    cofS: '7.6', ipiS: '0', mkp: '1', mkSF: '2000', mkJT: '1000', outrasAdu: '0', aliqST: '16', freteUSD: '0', seguro: '0', capatazia: '0', transporte: '0',
    siscomex: '416.46', afrmm: '0', honorarios: '1630', margemPct: '25', margemBRL: '0',
    /* Triangular: carga do Convênio 52/91 no destino (editável: o CE pode usar outra redução) e DIFAL manual (vazio = automático). */
    cargaConv: '8.8', difalManual: '' };
  /* Cotação salva antes de um campo existir abre com o valor que o sistema atual
     usa nesse caso (loadQuote) — nunca herda o da cotação anterior. */
  const AUSENTES = { ipiS: '0', modalCntr: 'FCL', mkSF: '2000', mkJT: '1000', outrasAdu: '0' };
  const ITEM_PADRAO = () => ({ d: '', ncm: '', q: 1, u: 0, p: 0, ii: 10.8, ipi: 0, pis: 2.1, cofins: 9.65, c5291: false, mono: false });

  /* `N` e `V` do sistema atual leem o input: N = parseFloat(valor) || 0. */
  const N = (f, k) => parseFloat(f && f[k] != null ? f[k] : '') || 0;
  const V = (f, k) => (f && f[k] != null ? String(f[k]) : '');

  /** Campos de uma cotação aberta, com os padrões do sistema atual. */
  function camposDe(q) {
    const f = Object.assign({}, PADRAO);
    const s = (q && q.fields) || {};
    Object.keys(AUSENTES).forEach(k => { if (s[k] === undefined) f[k] = AUSENTES[k]; });
    Object.keys(s).forEach(k => { f[k] = s[k] == null ? '' : String(s[k]); });
    return f;
  }

  /* ==== INÍCIO triangular-core ====
   Funções puras: sem DOM, sem DB, sem USER. test/triangular.test.js e
   scripts/apurar-triangular.js recortam este trecho do HTML e rodam o MESMO
   código, para que proposta, tela e conferência não possam divergir. */

/* Fonte de cada alíquota, exigida no detalhamento interno: número de imposto
   sem origem não dá para conferir nem para defender numa fiscalização. */
const TRI_FONTES = {
  ii:          'Siscomex/TEC — NCM do item',
  ipi:         'TIPI — NCM do item',
  pisCofinsImp:'Lei 10.865/2004 — PIS/COFINS-Importação',
  icmsEntrada: 'Benefício fiscal ICMS/AL — parâmetro da operação',
  icmsInter:   'Resolução SF 13/2012 — importado: 4%',
  icmsInterno: 'RICMS da UF de destino',
  conv5291:    'Convênio ICMS 52/91 — Anexo I (máquinas e equipamentos)',
  difal:       'EC 87/2015 · Convênio ICMS 236/2021',
  pisCofinsSai:'Leis 10.637/2002 e 10.833/2003 — não cumulativo',
  fecop:       'Fundo de combate à pobreza da UF de destino'
};

/* Padrões da estrutura. Todos editáveis: nenhum destes é constante de código.
   `icmsEntradaEfetivo` é 1,6% porque é o que a operação recolhe de fato em AL
   — o mesmo 1,6% que o checklist de desembaraço já cobra. */
const TRI_PADRAO = {
  fatorFrete: 1.02,            // regra WindGate: frete converte com +2%
  fatorInvoice: 100,           // declarar 100% do FOB é o default; ver TRAVA 5
  icmsEntradaEfetivo: 1.6,
  icmsInterestadual: 4,        // importado, Resolução SF 13/2012
  cargaConv5291: 8.8,
  pisSaida: 1.65,
  cofinsSaida: 7.6,            // Lei 10.833/2003 (era 7,65 por engano até 06/12; a conta antiga fica em pisCofinsLegado)
  creditoJetPisCofins: 9.25,   // crédito da JeT na compra da SF: (NF SF→JeT − ICMS destacado) × 9,25% (Lei 14.592/2023)
  // Pendência 2 — o comentário da planilha diz que despesas acessórias não
  // compõem a NF de entrada, mas a fórmula somava. Enquanto Pedro/Wellington
  // não fecham, o default segue a fórmula e a alternativa fica a um flag.
  despesasNaNfEntrada: true,
  // Pendência 3 — para não contribuinte o Convênio 236/2021 prevê base dupla.
  // Default na base simples (o que a planilha fazia); o flag mostra o outro
  // número, que é ~R$ 10 mil maior no caso Diagonal.
  difalBaseDupla: false,
  // Decisão comercial, não correção: se ligado, o markup também sai líquido
  // de ICMS — nf_saida = (nf_entrada + markup) / (1 − alíquota).
  markupLiquidoDeIcms: false
};

const triPct = v => (+v || 0) / 100;
const triNum = v => (typeof v === 'number' && isFinite(v)) ? v : (parseFloat(v) || 0);
/* Arredonda só na APRESENTAÇÃO. Arredondar etapa intermediária desloca o piso
   da NF de saída e a operação passa a fechar alguns centavos abaixo do custo. */
const triCent = v => Math.round((+v || 0) * 100) / 100;

/* Alíquota interna do destino. Com Convênio 52/91 a carga cai para 8,8% (parâmetro
   editável: cargaConv5291); sem UF cadastrada não há palpite possível — quem
   decide é a TRAVA 2. O DIFAL do 52/91 NÃO é "carga − 4%": ver bloco 5. */
function triInternaDestino(uf, tabela, conv5291, cargaConv){
  if (conv5291) return triNum(cargaConv != null ? cargaConv : TRI_PADRAO.cargaConv5291);
  const v = tabela ? tabela[uf] : undefined;
  return (typeof v === 'number') ? v : null;
}

/* ---------- MOTOR ---------- */
/* Devolve os sete blocos, a memória de cálculo linha a linha, as travas que
   bloqueiam e os alertas que só avisam. Nada aqui decide sozinho emitir nada:
   quem chama é que lê `travas` e resolve. */
function triCalcular(e){
  const op = Object.assign({}, TRI_PADRAO, e.opcoes || {});
  const travas = [], alertas = [], memoria = [];
  const reg = (bloco, rotulo, valor, formula, fonte) =>
    memoria.push({ bloco, rotulo, valor, formula, fonte: fonte || '' });

  /* ---- Câmbio ---- */
  const txDesp = triNum(e.taxaUsdDespesas);
  const txFrete = triNum(e.taxaUsdFrete) || txDesp * triNum(op.fatorFrete || TRI_PADRAO.fatorFrete);
  reg('câmbio', 'Taxa USD despesas/mercadoria', txDesp, 'parâmetro');
  reg('câmbio', 'Taxa USD frete', txFrete, `${txDesp} × ${op.fatorFrete} (regra WindGate +2%)`);

  /* ---- Itens ---- */
  const fatorInvoice = triPct(e.fatorInvoice != null ? e.fatorInvoice : op.fatorInvoice);
  const itens = (e.itens || []).map(it => {
    const bruto = triNum(it.valorUnitarioUsd) * triNum(it.qtd);
    const fobUsd = bruto * (1 - triPct(it.descontoPct));
    return Object.assign({}, it, { fobUsd, fobBrl: fobUsd * txDesp });
  });
  const fobBrlTotal = itens.reduce((a, it) => a + it.fobBrl, 0);
  const pesoTotal = itens.reduce((a, it) => a + triNum(it.pesoKg), 0);
  // Rateio pelo peso do item no FOB: é o critério que a DI usa para distribuir
  // frete, seguro e despesas entre as adições.
  itens.forEach(it => { it.share = fobBrlTotal > 0 ? it.fobBrl / fobBrlTotal : 0; });

  const fobDeclarado = fobBrlTotal * fatorInvoice;
  reg('itens', 'FOB integral (pago ao fornecedor)', fobBrlTotal, `USD ${triCent(itens.reduce((a,i)=>a+i.fobUsd,0))} × ${txDesp}`);
  reg('itens', 'FOB declarado na DI', fobDeclarado, `FOB integral × ${triCent(fatorInvoice * 100)}%`);

  /* TRAVA 5 — subfaturamento. O valor declarado tem de ser o de transação
     (Acordo de Valoração Aduaneira). Declarar menos expõe a multa e a pena de
     perdimento, e alcança a DI já registrada. O campo existe, mas nunca calado. */
  if (fatorInvoice < 1) {
    alertas.push({
      codigo: 'INVOICE_REDUZIDA',
      gravidade: 'alta',
      msg: `Invoice declarada a ${triCent(fatorInvoice * 100)}% do FOB — R$ ${triCent(fobBrlTotal - fobDeclarado)} fora da base. `
         + 'O valor declarado deve ser o valor de transação (Acordo de Valoração Aduaneira). '
         + 'Exposição: multa e pena de perdimento, e vulnerabilidade do benefício fiscal de AL a glosa.',
      log: { fatorInvoice: triCent(fatorInvoice * 100), fobIntegral: triCent(fobBrlTotal), fobDeclarado: triCent(fobDeclarado),
             usuario: e.usuario || '(não informado)', em: e.agora || new Date().toISOString() }
    });
  }

  /* ---- BLOCO 1 — importação / nacionalização (SF, AL) ---- */
  const freteIntBrl = triNum(e.freteIntUsd) * txFrete;
  const seguro = triNum(e.seguroBrl), capatazia = triNum(e.capataziaBrl);
  const siscomex = triNum(e.siscomex), afrmm = triNum(e.afrmm), honorarios = triNum(e.honorarios);

  const baseImportacao = fobDeclarado + freteIntBrl + seguro + capatazia;
  reg('1. importação', 'Base impostos importação (CIF declarado)', baseImportacao,
      'FOB declarado + frete int. + seguro + capatazia');

  // Por item, porque II/IPI/PIS/COFINS são da NCM e não da operação.
  let II = 0, IPI = 0, PISimp = 0, COFimp = 0;
  itens.forEach(it => {
    const base_i = baseImportacao * it.share;
    const ii_i  = base_i * triPct(it.ii);
    const ipi_i = (base_i + ii_i) * triPct(it.ipi);
    II += ii_i; IPI += ipi_i;
    PISimp += base_i * triPct(it.pisImp);
    COFimp += base_i * triPct(it.cofinsImp);
    it.impostos = { base: base_i, ii: ii_i, ipi: ipi_i,
                    pis: base_i * triPct(it.pisImp), cofins: base_i * triPct(it.cofinsImp) };
  });
  reg('1. importação', 'II', II, 'base × II% da NCM', TRI_FONTES.ii);
  reg('1. importação', 'IPI', IPI, '(base + II) × IPI% da NCM', TRI_FONTES.ipi);
  reg('1. importação', 'PIS-Importação', PISimp, 'base × PIS% da NCM', TRI_FONTES.pisCofinsImp);
  reg('1. importação', 'COFINS-Importação', COFimp, 'base × COFINS% da NCM', TRI_FONTES.pisCofinsImp);

  const icmsEntPct = triPct(e.icmsEntradaEfetivo != null ? e.icmsEntradaEfetivo : op.icmsEntradaEfetivo);
  /* A base do ICMS de importação leva as "demais despesas aduaneiras", não só
     as três que costumam aparecer destacadas. Armazenagem, scanner, THC e
     taxas do terminal entram aqui — por isso o campo é explícito: deixá-las
     de fora reduz a base e recolhe ICMS a menos, e somá-las sem dizer de onde
     vieram faz o número não bater com a planilha e ninguém saber por quê. */
  const outrasAduaneiras = triNum(e.outrasDespesasAduaneiras);
  const numeradorICMS = fobDeclarado + freteIntBrl + II + IPI + PISimp + COFimp
                      + siscomex + afrmm + honorarios + outrasAduaneiras;
  // ICMS "por dentro": integra a própria base, por isso divide.
  const baseICMSimp = numeradorICMS / (1 - icmsEntPct);
  const ICMSimp = baseICMSimp * icmsEntPct;
  reg('1. importação', 'Base ICMS importação', baseICMSimp,
      `(FOB decl. + frete + II + IPI + PIS + COFINS + Siscomex + AFRMM + honorários`
      + (outrasAduaneiras ? ` + outras despesas aduaneiras ${triCent(outrasAduaneiras)}` : '')
      + `) ÷ (1 − ${triCent(icmsEntPct*100)}%)`,
      TRI_FONTES.icmsEntrada);
  reg('1. importação', 'ICMS importação', ICMSimp, `base × ${triCent(icmsEntPct*100)}%`, TRI_FONTES.icmsEntrada);

  const totalImpostosImp = II + IPI + PISimp + COFimp + ICMSimp;
  reg('1. importação', 'Total impostos importação', totalImpostosImp, 'II + IPI + PIS + COFINS + ICMS');

  /* ---- BLOCO 2 — NF de ENTRADA (SF) ---- */
  const despNac = triNum(e.despesasNacionalizacao);
  const nfEntrada = fobDeclarado + freteIntBrl + seguro + totalImpostosImp
                  + (op.despesasNaNfEntrada ? despNac : 0);
  reg('2. NF entrada', 'NF de ENTRADA', nfEntrada,
      'FOB decl. + frete int. + seguro + impostos importação'
      + (op.despesasNaNfEntrada ? ' + despesas de nacionalização' : ' (despesas acessórias FORA — pendência 2)'));

  /* ---- BLOCO 3 — piso da NF de SAÍDA (SF/AL → JeT/ES) ---- */
  const icmsInterPct = triPct(e.icmsInterestadual != null ? e.icmsInterestadual : op.icmsInterestadual);
  const markup = triNum(e.markupComercialBrl);
  const pisoSaida = nfEntrada / (1 - icmsInterPct);
  const nfSaida = op.markupLiquidoDeIcms
    ? (nfEntrada + markup) / (1 - icmsInterPct)
    : pisoSaida + markup;
  const icmsDestacado = nfSaida * icmsInterPct;
  reg('3. NF saída', 'Piso da NF de saída', pisoSaida,
      `NF entrada ÷ (1 − ${triCent(icmsInterPct*100)}%)`, TRI_FONTES.icmsInter);
  reg('3. NF saída', 'NF de SAÍDA', nfSaida,
      op.markupLiquidoDeIcms ? `(NF entrada + markup) ÷ (1 − ${triCent(icmsInterPct*100)}%)` : 'piso + markup comercial');
  reg('3. NF saída', 'ICMS destacado na saída', icmsDestacado,
      `NF de saída cheia × ${triCent(icmsInterPct*100)}%`, TRI_FONTES.icmsInter);

  /* TRAVA 1 — piso de saída. */
  if (triCent(nfSaida) < triCent(pisoSaida) - 0.005) {
    travas.push({ codigo: 'PISO_SAIDA', msg: `NF de saída abaixo do piso. Mínimo: R$ ${triCent(pisoSaida)}.` });
  }

  /* ---- BLOCO 4 — PIS/COFINS da saída (não cumulativo) ---- */
  // A base é a MESMA nf_saida do bloco 3, sem o ICMS destacado (STF Tema 69, como a Mainô faz).
  // O IPI sai por fora, sobre o valor dos produtos, e não entra na base do PIS/COFINS.
  // pisCofinsLegado: a conta de antes de 06/12 (base cheia e COFINS 7,65%), só para cotação aprovada.
  const legadoPC = !!op.pisCofinsLegado;
  const pisSaiPct = e.pisSaida != null ? e.pisSaida : op.pisSaida;
  const cofSaiPct = e.cofinsSaida != null ? e.cofinsSaida : (legadoPC && (e.opcoes || {}).cofinsSaida == null ? 7.65 : op.cofinsSaida);
  const baseSaida = legadoPC ? nfSaida : nfSaida - icmsDestacado;
  const PISsai = baseSaida * triPct(pisSaiPct);
  const COFsai = baseSaida * triPct(cofSaiPct);
  const ipiSaidaPct = itens.reduce((a, it) => a + it.share * triPct(it.ipi), 0);
  const IPIsai = nfSaida * ipiSaidaPct;
  const creditos = IPI + PISimp + COFimp;
  const resultanteBruta = (PISsai + COFsai + IPIsai) - creditos;
  // Resultante negativa não é custo negativo: é crédito a compensar depois.
  const resultante = Math.max(resultanteBruta, 0);
  const creditoAcumulado = resultanteBruta < 0 ? -resultanteBruta : 0;

  reg('4. saída', 'Base PIS/COFINS saída', baseSaida, legadoPC ? 'a MESMA NF de saída do bloco 3 (regra antiga)' : 'NF de saída do bloco 3 − ICMS destacado (STF Tema 69)');
  reg('4. saída', 'PIS saída', PISsai, `base × ${triCent(pisSaiPct)}%`, TRI_FONTES.pisCofinsSai);
  reg('4. saída', 'COFINS saída', COFsai, `base × ${triCent(cofSaiPct)}%`, TRI_FONTES.pisCofinsSai);
  reg('4. saída', 'IPI saída', IPIsai, 'NF de saída (valor dos produtos) × IPI% ponderado das NCMs · por fora', TRI_FONTES.ipi);
  reg('4. saída', 'Créditos da importação', creditos, 'IPI + PIS-imp + COFINS-imp', TRI_FONTES.pisCofinsSai);
  reg('4. saída', 'Resultante de impostos (desembolso)', resultante, '(PIS + COFINS + IPI saída) − créditos');
  if (creditoAcumulado > 0) {
    reg('4. saída', 'Crédito acumulado a compensar', creditoAcumulado, 'resultante negativa não vira custo negativo');
    alertas.push({ codigo: 'CREDITO_ACUMULADO', gravidade: 'baixa',
      msg: `Créditos superam os débitos em R$ ${triCent(creditoAcumulado)} — registrado como crédito a compensar, não como custo negativo.` });
  }
  // O ICMS destacado de 4% aparece na NF mas é neutralizado pelo crédito
  // presumido do benefício de AL: não é desembolso e por isso não entra no custo.
  reg('4. saída', 'ICMS destacado — NÃO entra no custo', icmsDestacado,
      'neutralizado pelo crédito presumido do benefício AL (confirmar — pendência 1)');

  /* ---- BLOCO 5 — DIFAL (JeT/ES → cliente final) ---- */
  const tabelaUF = e.tabelaIcmsInterno || {};
  const cargaConv = triNum(e.cargaConv5291 != null ? e.cargaConv5291 : op.cargaConv5291);
  /* O Convênio 52/91 é POR PRODUTO: numa mesma DI cabe máquina industrial com
     carga reduzida ao lado de item comum. A alíquota do DIFAL sai ponderada
     pelo peso de cada um no FOB — aplicar a do primeiro item a todos erra a
     guia inteira. O flag global continua valendo quando a operação é toda de
     um tipo só. */
  const itensConv = itens.some(it => it.conv5291);
  const convGlobal = !!e.conv5291;
  const conv = convGlobal || itensConv;
  const internaTabela = triInternaDestino(e.ufDestino, tabelaUF, false, null);

  /* TRAVA 2 — UF sem alíquota cadastrada. Nunca assumir default. */
  if (internaTabela === null) {
    travas.push({ codigo: 'UF_SEM_ALIQUOTA',
      msg: `Alíquota interna de ICMS não cadastrada para a UF "${e.ufDestino || '(vazia)'}". Cadastre antes de apurar — não há default.` });
  }
  const internaDestino = internaTabela === null ? null
    : ((convGlobal && !itensConv) ? cargaConv : internaTabela);

  /* 52/91 no destino (SEFAZ-CE, conferido na OP20: R$ 7.795,40 sobre NF de R$ 110.730,10): a base é reduzida
     na proporção carga ÷ interna e se aplica a diferença CHEIA (interna − interestadual):
       DIFAL% = (carga 52/91 ÷ interna da UF) × (interna − 4%)   → CE: (8,8 ÷ 20) × 16% = 7,04%
     A conta antiga (carga − 4% = 4,8%) fica só em opcoes.difal5291Legado, para recalcular cotações aprovadas.
     DIFAL manual (difalManualPct > 0) vale por cima do automático. */
  let difalPct = 0, difalFormula = '';
  const manualPct = triNum(e.difalManualPct);
  if (internaTabela !== null) {
    const cheia = Math.max(triPct(internaTabela) - icmsInterPct, 0);
    const reducao = internaTabela > 0 ? Math.min(cargaConv / internaTabela, 1) : 0;
    const reduzida = op.difal5291Legado ? Math.max(triPct(cargaConv) - icmsInterPct, 0) : reducao * cheia;
    difalPct = itensConv
      ? itens.reduce((a, it) => a + it.share * (it.conv5291 ? reduzida : cheia), 0)
      : (convGlobal ? reduzida : cheia);
    const pc = v => triCent(v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
    const n1 = v => (+v).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    const todos52 = convGlobal || (itensConv && itens.every(it => it.conv5291));
    difalFormula = !conv ? `DIFAL ${e.ufDestino} · ${pc(difalPct)} (${n1(internaTabela)}% − ${n1(icmsInterPct * 100)}%)`
      : todos52 ? `DIFAL 52/91 ${e.ufDestino} · ${pc(difalPct)} ((${n1(cargaConv)} ÷ ${n1(internaTabela)}) × ${n1(internaTabela - icmsInterPct * 100)}%)`
      : `DIFAL ${e.ufDestino} ponderado · ${pc(difalPct)} (52/91 ${pc(reduzida)} e cheio ${pc(cheia)}, pelo FOB)`;
    if (manualPct > 0) { difalPct = triPct(manualPct); difalFormula = `DIFAL manual · ${pc(difalPct)} (automático seria ${difalFormula.split(' · ')[1]})`; }
  }
  // Interna efetiva reconstituída da ponderação — é ela que a base dupla usa.
  const internaPct = difalPct + icmsInterPct;
  const contribuinte = !!e.clienteContribuinte;

  /* A JeT revende ao cliente com markup próprio, e é ESSA nota que gera o
     DIFAL — a obrigação nasce na saída dela, não na nota que a SF lhe vendeu.
     Calcular o DIFAL sobre a nota SF→JeT subestima a base em todo o markup da
     JeT, e a conta só aparece depois, na guia. */
  const markupJet = triNum(e.markupJetBrl);
  const nfJetCliente = nfSaida + markupJet;
  /* Na perna do ES a JeT debita 4% na venda e credita os 4% que a SF destacou
     na compra. Sobra imposto só sobre o markup dela — esse sim é desembolso. */
  const icmsJetLiquido = markupJet * icmsInterPct;
  reg('5. DIFAL', 'NF da JeT ao cliente', nfJetCliente,
      'NF SF→JeT + markup da JeT — é a base do DIFAL');
  reg('5. DIFAL', 'ICMS líquido da perna ES', icmsJetLiquido,
      `markup da JeT × ${triCent(icmsInterPct*100)}% (débito da saída − crédito da compra)`,
      TRI_FONTES.icmsInter);

  /* ---- PIS/COFINS/IPI da JeT (Lucro Real, não cumulativo) ----
     Débito na NF JeT→cliente: (NF − ICMS destacado) × PIS/COFINS de saída; IPI por fora sobre a NF.
     Crédito na compra da SF: (NF SF→JeT − ICMS destacado) × 9,25% (Lei 14.592/2023) + o IPI destacado pela SF.
     Resultante negativa não é custo negativo: fica como crédito acumulado da JeT. */
  let PISjet = 0, COFjet = 0, IPIjet = 0, creditosJet = 0, resultanteJet = 0, creditoAcumuladoJet = 0;
  if (!legadoPC) {
    const icmsDestJet = nfJetCliente * icmsInterPct, baseJet = nfJetCliente - icmsDestJet;
    PISjet = baseJet * triPct(pisSaiPct); COFjet = baseJet * triPct(cofSaiPct); IPIjet = nfJetCliente * ipiSaidaPct;
    creditosJet = (nfSaida - icmsDestacado) * triPct(op.creditoJetPisCofins) + IPIsai;
    const brutaJet = PISjet + COFjet + IPIjet - creditosJet;
    resultanteJet = Math.max(brutaJet, 0); creditoAcumuladoJet = brutaJet < 0 ? -brutaJet : 0;
    reg('5. JeT', 'Base PIS/COFINS saída JeT', baseJet, 'NF JeT→cliente − ICMS destacado', TRI_FONTES.pisCofinsSai);
    reg('5. JeT', 'PIS + COFINS + IPI saída JeT', PISjet + COFjet + IPIjet, `base × ${triCent(pisSaiPct)}% + ${triCent(cofSaiPct)}% · IPI por fora`, TRI_FONTES.pisCofinsSai);
    reg('5. JeT', 'Créditos da JeT (compra da SF)', creditosJet, `(NF SF→JeT − ICMS destacado) × ${triCent(op.creditoJetPisCofins)}% + IPI destacado pela SF`, 'Lei 14.592/2023');
    reg('5. JeT', 'Resultante de impostos JeT', resultanteJet, '(PIS + COFINS + IPI saída JeT) − créditos');
    if (creditoAcumuladoJet > 0) reg('5. JeT', 'Crédito acumulado da JeT', creditoAcumuladoJet, 'resultante negativa não vira custo negativo');
  }

  let DIFAL = 0, baseDifal = 0;
  if (internaTabela !== null) {
    if (op.difalBaseDupla) {
      // Convênio 236/2021: para não contribuinte o ICMS interno integra a
      // própria base — tira-se o destacado e recompõe-se por dentro.
      const destacadoJet = nfJetCliente * icmsInterPct;
      baseDifal = (nfJetCliente - destacadoJet) / (1 - internaPct);
      DIFAL = baseDifal * internaPct - destacadoJet;
    } else {
      baseDifal = nfJetCliente;
      DIFAL = baseDifal * difalPct;
    }
  }
  const fecopPct = triPct(e.fecopPct);
  const FECOP = fecopPct > 0 ? baseDifal * fecopPct : 0;

  reg('5. DIFAL', `Alíquota interna ${e.ufDestino || '?'}`, internaDestino,
      conv ? 'carga reduzida do Convênio 52/91' : 'tabela por UF',
      conv ? TRI_FONTES.conv5291 : TRI_FONTES.icmsInterno);
  reg('5. DIFAL', 'DIFAL %', triCent(difalPct * 100), difalFormula || 'sem DIFAL', TRI_FONTES.difal);
  reg('5. DIFAL', 'Base do DIFAL', baseDifal,
      op.difalBaseDupla ? '(NF JeT→cliente − ICMS destacado) ÷ (1 − interna) — base dupla, Conv. 236/2021' : 'NF da JeT ao cliente — base simples',
      TRI_FONTES.difal);
  reg('5. DIFAL', 'DIFAL', DIFAL,
      (contribuinte ? 'recolhido pelo CLIENTE — informativo, fora do custo' : 'recolhido pelo REMETENTE (JeT) — entra no custo'),
      TRI_FONTES.difal);
  if (FECOP > 0) reg('5. DIFAL', 'FECOP', FECOP, `base do DIFAL × ${triCent(fecopPct*100)}%`, TRI_FONTES.fecop);

  if (conv) {
    alertas.push({ codigo: 'CONV_5291', gravidade: 'media',
      msg: 'Convênio 52/91 aplicado: validar cada NCM contra o Anexo I antes de emitir.' });
  }
  const difalNoCusto = contribuinte ? 0 : (DIFAL + FECOP);

  /* ---- BLOCO 6 — custo total da operação (WindGate) ---- */
  const freteTerrestre = triNum(e.freteTerrestreBrl);
  // O custo usa o FOB INTEGRAL: o que sai do caixa é o que se paga ao
  // fornecedor, não o que se declarou na DI. São campos diferentes, e confundir
  // os dois é o que faz a operação parecer mais barata do que é.
  // Capatazia, Siscomex, AFRMM e honorários NÃO entram aqui: eles já estão
  // dentro de `despesas_nacionalizacao`. Aparecem soltos na entrada só porque
  // a base do ICMS de importação precisa de cada um separado. Somá-los de novo
  // seria a mesma duplicidade que fez o frete terrestre ser contado três vezes.
  const acessoriasNaBase = capatazia + siscomex + afrmm + honorarios;
  const parcelasCusto = [
    ['FOB integral',                    fobBrlTotal],
    ['Frete internacional',             freteIntBrl],
    ['Seguro',                          seguro],
    ['Impostos de importação',          totalImpostosImp],
    ['Despesas de nacionalização',      despNac],
    ['Resultante de impostos (saída)',  resultante],
    ['ICMS líquido da perna ES',        icmsJetLiquido],
    ['Resultante de impostos JeT',      resultanteJet],
    ['DIFAL' + (contribuinte ? ' (cliente contribuinte — fora)' : ''), difalNoCusto],
    ['Frete terrestre',                 freteTerrestre]
  ];
  const custo = parcelasCusto.reduce((a, [, v]) => a + v, 0);
  parcelasCusto.forEach(([nome, v]) => reg('6. custo', nome, v, ''));
  reg('6. custo', 'CUSTO WINDGATE', custo, 'soma das parcelas acima, cada uma UMA vez');

  /* TRAVA 3 — duplicidade. Frete terrestre contado três vezes custou R$ 12 mil
     na planilha antiga; a trava confere que nenhum valor entra duas vezes. */
  const vistos = new Map();
  parcelasCusto.forEach(([nome, v]) => {
    if (v <= 0) return;
    const k = triCent(v).toFixed(2);
    if (vistos.has(k)) {
      travas.push({ codigo: 'DUPLICIDADE',
        msg: `Valor R$ ${k} aparece em duas linhas do custo ("${vistos.get(k)}" e "${nome}"). Confira se não é a mesma despesa somada duas vezes.` });
    } else vistos.set(k, nome);
  });
  // As acessórias têm de caber dentro do balaio que as contém. Se não cabem,
  // ou está faltando despesa no total ou alguém as somou em dois lugares.
  if (acessoriasNaBase > despNac + 0.005) {
    travas.push({ codigo: 'ACESSORIAS_FORA',
      msg: `Capatazia + Siscomex + AFRMM + honorários somam R$ ${triCent(acessoriasNaBase)}, mais que as despesas de nacionalização `
         + `(R$ ${triCent(despNac)}). Elas deveriam estar dentro desse total — confira se não ficaram de fora do custo ou se foram somadas duas vezes.` });
  }

  /* ---- BLOCO 7 — preço ao cliente ---- */
  const servico = e.servicoWindgateBrl != null && e.servicoWindgateBrl !== ''
    ? triNum(e.servicoWindgateBrl)
    : custo * triPct(e.servicoWindgatePct);
  const preco = custo + servico;
  reg('7. preço', 'Serviço WindGate', servico,
      e.servicoWindgateBrl != null && e.servicoWindgateBrl !== '' ? 'valor fixo' : `custo × ${triCent(triNum(e.servicoWindgatePct))}%`);
  reg('7. preço', 'PREÇO FINAL AO CLIENTE', preco, 'custo + serviço');

  // Rateio por produto, pelo custo nacionalizado de cada um.
  const custoNacItem = itens.map(it => it.share * (custo - servico * 0));
  const totalNac = custoNacItem.reduce((a, v) => a + v, 0);
  const porProduto = itens.map((it, i) => ({
    descricao: it.descricao, ncm: it.ncm, qtd: it.qtd,
    custoNacionalizado: custoNacItem[i],
    preco: totalNac > 0 ? (custoNacItem[i] / totalNac) * preco : 0
  }));

  /* TRAVA 6 — conferência cruzada do rateio. */
  const somaRateio = porProduto.reduce((a, p) => a + p.preco, 0);
  if (Math.abs(somaRateio - preco) > 0.01) {
    travas.push({ codigo: 'RATEIO',
      msg: `Soma do rateio por produto (R$ ${triCent(somaRateio)}) não bate com o preço final (R$ ${triCent(preco)}).` });
  }

  return {
    entrada: { txDesp, txFrete, fatorInvoice, fobBrlTotal, fobDeclarado, itens },
    bloco1: { baseImportacao, II, IPI, PISimp, COFimp, baseICMSimp, ICMSimp, totalImpostosImp },
    bloco2: { nfEntrada },
    bloco3: { pisoSaida, nfSaida, icmsDestacado, markup },
    bloco4: { baseSaida, PISsai, COFsai, IPIsai, creditos, resultante, creditoAcumulado, legado: legadoPC,
              jet: { PIS: PISjet, COFINS: COFjet, IPI: IPIjet, creditos: creditosJet, resultante: resultanteJet, creditoAcumulado: creditoAcumuladoJet } },
    bloco5: { ufDestino: e.ufDestino, internaDestino, difalPct: difalPct * 100, difalFormula, cargaConv5291: cargaConv, difalManual: manualPct > 0, baseDifal, DIFAL, FECOP,
            markupJet, nfJetCliente, icmsJetLiquido,
              clienteContribuinte: contribuinte, difalNoCusto, baseDupla: !!op.difalBaseDupla },
    bloco6: { parcelas: parcelasCusto, custo, freteTerrestre },
    bloco7: { servico, preco, porProduto,
              margemSobreCusto: custo > 0 ? servico / custo * 100 : 0,
              margemSobrePreco: preco > 0 ? servico / preco * 100 : 0 },
    opcoes: op, travas, alertas, memoria
  };
}
  /* ==== FIM triangular-core ==== */

  /**
   * O cálculo da tela de cotação, sem tela. `modo` = 'pct' (margem em % sobre o
   * custo, o padrão: é o que o `calc()` faz sempre) ou 'brl' (o serviço digitado
   * em reais, como no campo Margem R$). Devolve o mesmo objeto `R` do sistema atual.
   */
  /** Cotação aprovada continua na conta de PIS/COFINS de antes de 06/12 até o Samir aplicar a regra nova (q.regraPisCofins0612). */
  function pisCofinsLegadoDe(q) { return !!q && q.status === 'ok' && !q.regraPisCofins0612; }
  function calcular(q, opcoes) {
    const o = opcoes || {}, f = camposDe(q), Nf = k => N(f, k);
    const items = ((q && q.items) || []).map(it => Object.assign({}, it, { q: +it.q || 0, u: +it.u || 0, p: +it.p || 0, ii: +it.ii || 0, ipi: +it.ipi || 0 }));
    const exps = ((q && q.exps) || []).map(e => ({ l: e.l, v: +e.v || 0 }));
    const txF = Nf('txFrete'), txD = Nf('txDesp'), pctInv = Nf('pctInv') / 100, icmsE = Nf('icmsEnt') / 100;
    const icmsD = Nf('icmsDest') / 100, pisS = Nf('pisS') / 100, cofS = Nf('cofS') / 100, mkp = Nf('mkp') / 100, aliqST = Nf('aliqST') / 100;
    const ipiS = Nf('ipiS') / 100;
    const freteBRL = Nf('freteUSD') * txF;
    const terrestre = Nf('transporte');
    const seguro = Nf('seguro'), capat = Nf('capatazia'), sisc = Nf('siscomex'), afrmm = Nf('afrmm'), honor = Nf('honorarios');

    let fobBRLtot = 0, pesoTot = 0;
    items.forEach(it => { fobBRLtot += it.q * it.u * txD; pesoTot += it.q * it.p; });
    let II = 0, IPI = 0, PIS = 0, COF = 0, CEtot = 0, ICMSent = 0, CHtot = 0;
    const fobItens = [];
    items.forEach(it => {
      const fob = it.q * it.u * txD; fobItens.push(fob);
      if (fobBRLtot <= 0) return;
      const share = fob / fobBRLtot, pesoShare = pesoTot > 0 ? (it.q * it.p) / pesoTot : share;
      const invRed = fob * pctInv;
      const frete_i = share * freteBRL, seg_i = share * seguro, cap_i = share * capat;
      const cif = invRed + frete_i + seg_i + cap_i;
      const ii = cif * (it.ii / 100), ipi = (cif + ii) * (it.ipi / 100);
      const pis = cif * ((it.pis != null ? it.pis : 2.1) / 100), cof = cif * ((it.cofins != null ? it.cofins : 9.65) / 100);
      const ce = (invRed + frete_i + ii + ipi + pis + cof + share * sisc + pesoShare * afrmm + share * honor) / (1 - icmsE);
      const icmsent = ce * icmsE, ch = ce - ipi - icmsent;
      II += ii; IPI += ipi; PIS += pis; COF += cof; CEtot += ce; ICMSent += icmsent; CHtot += ch;
    });
    const despExtra = exps.reduce((s, e) => s + e.v, 0);
    const compra = fobBRLtot + freteBRL + seguro;
    const impostos = II + IPI + PIS + COF + ICMSent;
    const despesas = despExtra + sisc + afrmm + honor + capat + terrestre;
    const totalNac = compra + II + IPI + PIS + COF + despesas;
    const creditos = IPI + PIS + COF;
    const baseSaida = totalNac;
    /* PIS/COFINS/IPI da saída (06/12). Regra antiga (pisCofinsLegado): só para cotação aprovada, até o Samir decidir. */
    const legPC = o.pisCofinsLegado != null ? !!o.pisCofinsLegado : pisCofinsLegadoDe(q);
    let icmsDestV, pisSaida, cofSaida, ipiSaida, resultante, nfSaida, nfProdutos, creditoAcumulado = 0;
    if (legPC) {
      const baseICMS = baseSaida / (1 - icmsD);
      icmsDestV = baseICMS * icmsD;
      const fator = 1 - icmsD - pisS - cofS - mkp;
      const nfSaidaItens = fator > 0 ? CHtot / fator : 0;
      pisSaida = nfSaidaItens * pisS; cofSaida = nfSaidaItens * cofS; ipiSaida = nfSaidaItens * ipiS;
      resultante = (pisSaida + cofSaida + ipiSaida) - creditos;
      nfSaida = nfProdutos = baseSaida + resultante + icmsDestV;
    } else {
      /* A base dos débitos é a NF de saída exibida. Valor dos produtos P = custo nacionalizado + PIS/COFINS a pagar
         + ICMS destacado (por dentro: ICMS = P × alíquota). PIS/COFINS = (P − ICMS) × alíquota; IPI = P × TIPI, por fora,
         fora da base do PIS/COFINS. Créditos da importação (IPI + PIS + COFINS da DUIMP) abatem os débitos; o que
         sobra de crédito não vira custo negativo: é crédito acumulado. P depende do PIS/COFINS e vice-versa: ponto fixo. */
      /* COFINS não cumulativa é 7,6% (Lei 10.833). 7,65 era o padrão errado de antes: rascunho gravado com ele vai a 7,6. */
      const cofN = Math.abs(cofS - 0.0765) < 1e-9 ? 0.076 : cofS, p = pisS + cofN, deIcms = 1 - icmsD;
      let P = deIcms > 0 ? baseSaida / deIcms : 0;
      for (let k = 0; k < 100 && deIcms > 0 && p < 1; k++) {
        const credLivre = Math.max(creditos - P * ipiS, 0), rpc = Math.max((baseSaida * p - credLivre) / (1 - p), 0), novo = (baseSaida + rpc) / deIcms;
        const fim = Math.abs(novo - P) < 1e-9; P = novo; if (fim) break;
      }
      icmsDestV = P * icmsD;
      const baseIC = P - icmsDestV;
      pisSaida = baseIC * pisS; cofSaida = baseIC * cofN; ipiSaida = P * ipiS;
      const bruta = pisSaida + cofSaida + ipiSaida - creditos;
      resultante = Math.max(bruta, 0); creditoAcumulado = bruta < 0 ? -bruta : 0;
      nfProdutos = P; nfSaida = P + ipiSaida;
    }
    const st = (ICMS_INTERNO[V(f, 'ufDestino')] != null) ? Math.max(nfSaida * aliqST - icmsDestV, 0) : 0;
    const custoReal = compra + impostos + despesas + resultante;
    const comp = { fob: fobBRLtot, freteInt: Nf('freteUSD') * txF, terrestre: Nf('transporte'), seguro, portuarias: capat + sisc + afrmm + despExtra, honorarios: honor };
    const R = { comp, compra, impostos, despesas, resultante, custoReal, st, nfSaida, chTot: CHtot, fob: fobBRLtot, __ii: II, __ipi: IPI, __pis: PIS, __cof: COF, __icms: ICMSent,
      saida: { nfProdutos, icms: icmsDestV, base: nfProdutos - icmsDestV, pis: pisSaida, cofins: cofSaida, ipi: ipiSaida, creditos, resultante, creditoAcumulado, legado: legPC } };
    R.fobShares = []; if (fobBRLtot > 0) items.forEach(it => R.fobShares.push({ share: (it.q * it.u * txD) / fobBRLtot, c5291: !!it.c5291, mono: !!it.mono }));
    R.fobItens = fobItens;
    R.ncmCurto = items.some(it => it.ncm && String(it.ncm).replace(/\D/g, '').length < 8);

    /* Margem: como o marginFromPct / marginFromBRL do sistema atual. */
    const brl = o.modo === 'brl';
    const pct = Nf('margemPct') / 100;
    const m = brl ? Nf('margemBRL') : (R.custoReal || 0) * pct;
    // Em reais, o % da tela vira só informação (m ÷ custo, 1 casa), como no marginFromBRL.
    R.margemPctCampo = brl ? ((R.custoReal || 0) > 0 ? +((m / R.custoReal) * 100).toFixed(1) : 0) : Nf('margemPct');
    R.margemBRLCampo = +m.toFixed(2);
    R.warnMargem = false;

    if (V(f, 'tipoOp') !== 'triangular') {
      const preco = (R.custoReal || 0) + (R.st || 0) + m;
      R.margem = m; R.preco = preco; R.tri = null;
      R.margemSobrePreco = preco > 0 ? (m / preco) * 100 : null;
      R.warnMargem = (R.margemPctCampo < 10 && (R.custoReal || 0) > 0);
    } else {
      const t = triCalcular({
        taxaUsdDespesas: Nf('txDesp'), taxaUsdFrete: Nf('txFrete'),
        itens: items.map(it => ({ descricao: it.d, ncm: it.ncm, qtd: it.q, valorUnitarioUsd: it.u, pesoKg: it.p, ii: it.ii, ipi: it.ipi,
          pisImp: it.pis != null ? it.pis : 2.1, cofinsImp: it.cofins != null ? it.cofins : 9.65, conv5291: !!it.c5291 })),
        fatorInvoice: Nf('pctInv'), freteIntUsd: Nf('freteUSD'), seguroBrl: Nf('seguro'), capataziaBrl: Nf('capatazia'),
        siscomex: Nf('siscomex'), afrmm: Nf('afrmm'), honorarios: Nf('honorarios'), outrasDespesasAduaneiras: Nf('outrasAdu'),
        icmsEntradaEfetivo: Nf('icmsEnt'), icmsInterestadual: Nf('icmsDest'),
        despesasNacionalizacao: exps.reduce((a, x) => a + x.v, 0) + Nf('siscomex') + Nf('afrmm') + Nf('honorarios') + Nf('capatazia'),
        markupComercialBrl: Nf('mkSF'), markupJetBrl: Nf('mkJT'), ufDestino: V(f, 'ufDestino'), tabelaIcmsInterno: ICMS_INTERNO,
        cargaConv5291: Nf('cargaConv') > 0 ? Nf('cargaConv') : undefined, difalManualPct: Nf('difalManual'),
        opcoes: (o.difal5291Legado || legPC) ? Object.assign({}, o.difal5291Legado ? { difal5291Legado: true } : {}, legPC ? { pisCofinsLegado: true } : {}) : undefined,
        clienteContribuinte: false, freteTerrestreBrl: Nf('transporte'),
        servicoWindgateBrl: brl ? m : '', servicoWindgatePct: Nf('margemPct'),
        usuario: o.usuario || '', agora: o.agora
      });
      if (brl && t.bloco6.custo > 0) R.margemPctCampo = +((m / t.bloco6.custo) * 100).toFixed(1);
      const P = t.bloco7.preco, margemR = t.bloco7.servico;
      R.margem = margemR; R.preco = P;
      R.margemSobrePreco = P > 0 ? t.bloco7.margemSobrePreco : null;
      if (!brl) R.margemBRLCampo = +margemR.toFixed(2);
      R.warnMargem = (R.margemPctCampo < 10 && t.bloco6.custo > 0);
      R.tri = { P, nfSF: t.bloco3.nfSaida, nfJT: t.bloco5.nfJetCliente, difal: t.bloco5.DIFAL, icmsES: t.bloco5.icmsJetLiquido,
        custoGrupo: t.bloco6.custo, dEff: t.bloco5.difalPct / 100, piso: t.bloco3.pisoSaida, nfEntrada: t.bloco2.nfEntrada,
        resultante: t.bloco4.resultante, apuracao: t };
    }
    return R;
  }

  /* ==== Cronograma de desembolso — regra: recebimento cobre a saída em toda etapa ==== */
  /* Cliente de cotação com vários clientes: as parcelas são sem o DIFAL (R.aReceber), que é reembolsado em linha própria. Cotação de um cliente: como sempre. */
  const precoDesem = R => (R.aReceber != null ? R.aReceber : R.tri ? (R.preco || 0) : Math.max((R.preco || 0) - (R.st || 0), 0));
  /** Marca no R do cliente triangular o que fica fora das parcelas: o DIFAL do próprio cliente. */
  function separarDifal(R) {
    if (!R || !R.tri) return R;
    const d = R.tri.apuracao.bloco5.difalNoCusto || 0;
    R.difalCliente = d; R.custoParcelas = R.tri.custoGrupo - d; R.aReceber = (R.preco || 0) - d;
    return R;
  }
  function desemOuts(q, R) {
    const f = camposDe(q), fob = R.fob || 0;
    const sin = Math.min(100, Math.max(0, N(f, 'fabSinal') || 30)) / 100;
    const base = R.custoParcelas != null ? R.custoParcelas : (R.tri ? R.tri.custoGrupo : (R.custoReal || 0));
    return { o1: fob * sin, o2: fob * (1 - sin), o3: Math.max(base - fob, 0), base };
  }
  function desemSugerir(q, R) {
    const { o1, o2, o3 } = desemOuts(q, R);
    const M = Math.max(precoDesem(R) - (o1 + o2 + o3), 0);
    const r1 = o1 + M * 0.21, r2 = o2 + M * 0.14, r3 = precoDesem(R) - r1 - r2;
    return { desR1: r1.toFixed(2), desR2: r2.toFixed(2), desR3: r3.toFixed(2) };
  }
  const fmt = v => (isFinite(v) ? v : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  /* ==== Parcelas do cronograma: de 1 a 8 ====
     A lista fica em q.parcelas. Cotação antiga, sem a lista, é lida como as 3 etapas de sempre (desR1..desR3),
     com os mesmos números, sem gravar nada. desR1..desR3 continuam espelhados (1ª, 2ª e o resto somado na 3ª)
     para o sistema antigo e para o que ainda lê esses campos. Cotação com vários clientes segue com 3 por cliente. */
  const MAX_PARCELAS = 8;
  const VINCULOS = [['sinal', 'Sinal à fábrica'], ['saldo', 'Saldo à fábrica'], ['chegada', 'Frete, impostos e despesas'], ['entrega', 'Entrega'], ['nenhuma', 'Nenhuma']];
  const NOMES_ETAPA = ['Sinal', 'Produção concluída', 'Embarque', 'Chegada ao porto', 'Entrega na obra', 'Outra'];
  const ETAPAS_PADRAO = [
    { nome: 'Assinatura', gatilho: 'sinal à fábrica → produção', vinculo: 'sinal' },
    { nome: 'Produto pronto', gatilho: 'saldo à fábrica · pré-embarque', vinculo: 'saldo' },
    { nome: 'Chegada ao porto', gatilho: 'frete · impostos · despesas · entrega', vinculo: 'chegada' }];
  const DIAS_PADRAO = [5, 35, 95];
  /* Valor digitado do jeito brasileiro ("109.264,00", "109264,00") ou com ponto decimal ("109264.00"). Com vírgula, o ponto
     é de milhar; sem vírgula, ponto seguido de grupos de 3 dígitos ("109.264") também é milhar. */
  const num2 = v => {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    let s = String(v == null ? '' : v).replace(/R\$|\s/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const x = parseFloat(s); return isFinite(x) ? x : 0;
  };
  function normalizarParcela(p, i) {
    const o = p || {};
    const out = { id: String(o.id || ('p' + (i + 1))), nome: String(o.nome || ('Parcela ' + (i + 1))).trim(), gatilho: String(o.gatilho || '').trim(),
      vinculo: VINCULOS.some(([k]) => k === o.vinculo) ? o.vinculo : 'nenhuma', valor: +num2(o.valor).toFixed(2), reajuste: +num2(o.reajuste).toFixed(2),
      reajusteObs: String(o.reajusteObs || '').trim(), data: W.ehISO(o.data) ? String(o.data).slice(0, 10) : '' };
    if (o.diasAposAnterior !== '' && o.diasAposAnterior != null && isFinite(+o.diasAposAnterior)) out.diasAposAnterior = Math.max(0, Math.round(+o.diasAposAnterior));
    if (o.ouDepois) out.ouDepois = true;
    return out;
  }
  const espelhoDesR = ps => { const v = ps.map(p => p.valor); return [v[0] || 0, v[1] || 0, v.slice(2).reduce((a, b) => a + b, 0)].map(x => x.toFixed(2)); };
  /* Cliente de cotação compartilhada: cotacaoDoCliente já põe aqui só a lista DELE (ou nenhuma). */
  const temListaPropria = q => !!(q && Array.isArray(q.parcelas) && q.parcelas.length);
  /** As parcelas da cotação, sempre como lista. */
  function parcelasDe(q) {
    const f = camposDe(q), desR = [f.desR1, f.desR2, f.desR3];
    if (temListaPropria(q)) {
      const lista = q.parcelas.slice(0, MAX_PARCELAS).map(normalizarParcela), esp = espelhoDesR(lista);
      /* Mudou no sistema antigo, que só conhece 3 campos: a lista de até 3 acompanha. */
      if (lista.length <= 3 && desR.some(v => String(v).trim() !== '') && desR.some((v, i) => Math.abs(num2(v) - +esp[i]) > 0.005)) lista.forEach((p, i) => { p.valor = +num2(desR[i]).toFixed(2); });
      return lista;
    }
    return ETAPAS_PADRAO.map((e, i) => normalizarParcela(Object.assign({ id: 'p' + (i + 1), valor: desR[i] }, e), i));
  }
  /** Lista de parcelas de um cliente da cotação compartilhada; espelha desR1..desR3 do cliente. */
  function definirParcelasCliente(c, lista) {
    const ps = (lista || []).slice(0, MAX_PARCELAS).map(normalizarParcela);
    if (!ps.length) ps.push(normalizarParcela({ nome: 'Sinal', vinculo: 'sinal' }, 0));
    c.parcelas = ps; const esp = espelhoDesR(ps); c.desR1 = esp[0]; c.desR2 = esp[1]; c.desR3 = esp[2];
    return ps;
  }
  /** Grava a lista (1 a 8) e espelha desR1..desR3. Devolve a lista gravada. */
  function definirParcelas(q, lista) {
    const ps = (lista || []).slice(0, MAX_PARCELAS).map(normalizarParcela);
    if (!ps.length) ps.push(normalizarParcela({ nome: 'Sinal', vinculo: 'sinal' }, 0));
    q.parcelas = ps; q.fields = q.fields || {};
    const esp = espelhoDesR(ps); q.fields.desR1 = esp[0]; q.fields.desR2 = esp[1]; q.fields.desR3 = esp[2];
    return ps;
  }
  /**
   * Nossa saída em cada parcela. Cada saída (sinal, saldo, chegada, entrega) entra uma vez, na primeira parcela
   * ligada a ela. "Entrega" separa o frete nacional dos custos de chegada; sem parcela de entrega, ele fica na chegada.
   * `soltos`: saída que não está em nenhuma parcela.
   */
  function saidasPorParcela(q, R, lista) {
    const ps = lista || parcelasDe(q), o = desemOuts(q, R);
    const temEntrega = ps.some(p => p.vinculo === 'entrega');
    const nac = temEntrega ? classesDaChegada(q, R).find(c => c[0] === 'nacional') : null, entrega = nac ? nac[2] : 0;
    const balde = { sinal: o.o1, saldo: o.o2, chegada: Math.max(o.o3 - entrega, 0), entrega };
    const usado = {};
    const saidas = ps.map(p => { if (!balde.hasOwnProperty(p.vinculo) || usado[p.vinculo]) return 0; usado[p.vinculo] = true; return balde[p.vinculo]; });
    return { saidas, balde, soltos: Object.keys(balde).filter(k => balde[k] > 0.004 && !usado[k]) };
  }
  /* Padrão da casa: cobertura acumulada. "Por etapa" é opção por operação, e só o Samir troca. */
  const modoCobertura = q => (q && q.coberturaDesembolso === 'etapa' ? 'etapa' : 'acumulada');
  /**
   * Cobertura do cronograma. Por etapa: o recebimento de cada parcela cobre a saída dela.
   * Acumulada: a soma dos recebimentos menos a soma das saídas, até cada parcela, nunca fica negativa.
   */
  function coberturaDesembolso(q, R) {
    const ps = parcelasDe(q), sp = saidasPorParcela(q, R, ps), modo = modoCobertura(q);
    let acum = 0;
    const linhas = ps.map((p, i) => {
      const recebe = +(p.valor + p.reajuste).toFixed(2), saida = +sp.saidas[i].toFixed(2); acum += recebe - saida;
      const saldoAcum = +acum.toFixed(2);
      return { i, n: i + 1, parcela: p, recebe, saida, saldoAcum, cobre: modo === 'acumulada' ? saldoAcum >= -0.005 : recebe >= saida - 0.01 };
    });
    const base = +ps.reduce((a, p) => a + p.valor, 0).toFixed(2), reajustes = +ps.reduce((a, p) => a + p.reajuste, 0).toFixed(2);
    return { modo, linhas, soltos: sp.soltos, base, reajustes, total: +(base + reajustes).toFixed(2), alvo: +precoDesem(R).toFixed(2) };
  }
  /** Troca o modo da cobertura. Só o Samir troca, e fica registrado quem e quando. */
  function mudarCobertura(q, modo, por, podeTrocar, agora) {
    if (!podeTrocar) return { ok: false, msg: 'Só o Samir troca a regra de cobertura.' };
    const novo = modo === 'acumulada' ? 'acumulada' : 'etapa', antes = modoCobertura(q);
    if (novo === antes) return { ok: true, mudou: false };
    q.coberturaDesembolso = novo;
    q.coberturaHist = (q.coberturaHist || []).concat([{ de: antes, para: novo, por: por || '', em: agora || new Date().toISOString() }]);
    return { ok: true, mudou: true };
  }
  const SAIDA_TXT = { sinal: 'o sinal da fábrica', saldo: 'o saldo da fábrica', chegada: 'os custos de chegada', entrega: 'a entrega' };
  /**
   * O que bloqueia: cronograma vazio e soma diferente do valor a receber. Saída maior que o recebimento não bloqueia:
   * aparece como aviso, com a diferença (desemAvisos).
   */
  function desemErros(q, R) {
    const c = coberturaDesembolso(q, R), errs = [];
    if (!c.linhas.some(l => l.parcela.valor)) { errs.push('preencha o cronograma de desembolso (use Sugerir).'); return errs; }
    if (Math.round(Math.abs(c.base - precoDesem(R)) * 100) > 1) errs.push('A soma das parcelas (' + fmt(c.base) + ') difere do valor a receber (' + fmt(precoDesem(R)) + (R.aReceber != null ? ' = preço aprovado ' + fmt(R.preco || 0) + ' − DIFAL ' + fmt(R.difalCliente || 0) : R.tri && q && q.clienteId ? ' = preço cheio: o DIFAL está dentro e a JeT recolhe em GNRE' : R.st > 0 ? ' = preço aprovado ' + fmt(R.preco || 0) + ' − DIFAL ' + fmt(R.st || 0) : '') + ').');
    return errs;
  }
  /** Avisos de cobertura: a parcela que não cobre a saída, com a diferença, e a saída sem parcela ligada. Não bloqueiam. */
  function desemAvisos(q, R) {
    const c = coberturaDesembolso(q, R), errs = [];
    if (!c.linhas.some(l => l.parcela.valor)) return errs;
    c.soltos.forEach(k => errs.push('A saída com ' + SAIDA_TXT[k] + ' (' + fmt(saidasPorParcela(q, R).balde[k]) + ') não está ligada a nenhuma parcela.'));
    c.linhas.filter(l => !l.cobre).forEach(l => {
      if (c.modo === 'acumulada') return errs.push('Parcela ' + l.n + ' (' + l.parcela.nome + '): o saldo acumulado fica negativo (' + fmt(l.saldoAcum) + ').');
      const v = l.parcela.vinculo, ini = 'Parcela ' + l.n + ' (' + fmt(l.recebe) + ') MENOR que ';
      const dif = ' Diferença: ' + fmt(l.saida - l.recebe) + '.';
      errs.push((v === 'sinal' ? ini + 'a saída da etapa (' + fmt(l.saida) + ') — o cliente precisa cobrir o sinal da fábrica.' : v === 'saldo' ? ini + 'o saldo da fábrica (' + fmt(l.saida) + ').' : v === 'chegada' ? ini + 'os custos de chegada (' + fmt(l.saida) + ').' : ini + 'a saída da etapa (' + fmt(l.saida) + ').') + dif);
    });
    return errs;
  }
  /** Sugestão: cada parcela cobre a sua saída; da margem, 21% vai no sinal, 14% no saldo e o resto nas demais. */
  function sugerirParcelas(q, R) {
    const ps = parcelasDe(q), { saidas } = saidasPorParcela(q, R, ps), alvo = precoDesem(R);
    const M = Math.max(alvo - saidas.reduce((a, b) => a + b, 0), 0);
    const iS = ps.findIndex(p => p.vinculo === 'sinal'), iD = ps.findIndex(p => p.vinculo === 'saldo');
    const outros = ps.map((p, i) => i).filter(i => i !== iS && i !== iD), quota = ps.map(() => 0);
    let resto = M;
    if (iS >= 0) { quota[iS] = M * 0.21; resto -= quota[iS]; }
    if (iD >= 0) { quota[iD] = M * 0.14; resto -= quota[iD]; }
    (outros.length ? outros : [ps.length - 1]).forEach((i, _, arr) => { quota[i] += resto / arr.length; });
    const vals = ps.map((p, i) => +(saidas[i] + quota[i]).toFixed(2));
    const ult = ps.length - 1; vals[ult] = +(alvo - vals.slice(0, ult).reduce((a, b) => a + b, 0)).toFixed(2);
    return ps.map((p, i) => Object.assign({}, p, { valor: vals[i] }));
  }
  /** Vencimento de cada parcela: a data, ou N dias depois da anterior, ou os dias de sempre (5, 35, 95, e +20 depois). */
  function vencimentosDasParcelas(ps, base) {
    const out = [];
    ps.forEach((p, i) => out.push(p.data ? p.data : (i > 0 && p.diasAposAnterior != null) ? somaDias(out[i - 1], p.diasAposAnterior) : i < DIAS_PADRAO.length ? somaDias(base, DIAS_PADRAO[i]) : somaDias(out[i - 1], 20)));
    return out;
  }
  /** Filha de contêiner compartilhado: a parcela da chegada vence no ETA da mãe (nunca numa data contada a partir de hoje). */
  function parcelasComEta(ps, eta) {
    const e = String(eta || '').slice(0, 10);
    return W.ehISO(e) ? ps.map(p => (p.vinculo === 'chegada' && !p.data ? Object.assign({}, p, { data: e }) : p)) : ps;
  }
  const etaDoConteiner = (db, o) => { const m = o && o.maeId ? (db.ops || []).find(x => x && x.id === o.maeId) : null; return String((m && m.eta) || (o && o.eta) || '').slice(0, 10); };
  /** Prazo em texto, para a proposta e o contrato. */
  function prazoDaParcela(p) {
    if (p.data) return W.dataBR ? W.dataBR(p.data) : p.data;
    if (p.diasAposAnterior != null) return p.diasAposAnterior + ' dias após a parcela anterior' + (p.ouDepois ? ' ou ' + (p.gatilho || 'no evento') + ', o que ocorrer depois' : '');
    return '';
  }

  /* ==== Alíquotas da NCM: Catálogo (conferido pela equipe) → tabela interna → capítulo ==== */
  const NCM_TABELA = {
    '73089090': { ii: 10.8, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Escoras e estruturas de ferro ou aço', c5291: true, mono: false },
    '84743100': { ii: 20.0, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Betoneiras e misturadores de concreto', c5291: true, mono: false },
    '84262000': { ii: 20.0, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Guindastes de torre', c5291: false, mono: false },
    '84279000': { ii: 12.6, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Empilhadeiras — outras', c5291: true, mono: false },
    '84271019': { ii: 12.6, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Empilhadeiras elétricas', c5291: false, mono: false },
    '84294000': { ii: 12.6, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Rolos compactadores', c5291: false, mono: true },
    '84295190': { ii: 12.6, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Pás carregadeiras', c5291: false, mono: true },
    '84295900': { ii: 12.6, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Retro/escavadeiras', c5291: false, mono: true },
    '85076000': { ii: 14.0, ipi: 3.25, pis: 2.1, cofins: 9.65, desc: 'Baterias de íon de lítio', c5291: false, mono: false },
    '39269090': { ii: 11.2, ipi: 3.25, pis: 2.1, cofins: 9.65, desc: 'Obras de plásticos', c5291: false, mono: false },
    '82055990': { ii: 14.0, ipi: 5.0, pis: 2.1, cofins: 9.65, desc: 'Ferramentas manuais', c5291: false, mono: false },
    '95030099': { ii: 18.0, ipi: 6.5, pis: 2.1, cofins: 9.65, desc: 'Outros brinquedos', c5291: false, mono: false }
  };
  const NCM_CAPITULO = {
    '72': { ii: 10.8, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Ferro fundido, ferro e aço' }, '73': { ii: 10.8, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Obras de ferro ou aço (estruturas/tubos)' },
    '84': { ii: 12.6, ipi: 3.25, pis: 2.1, cofins: 9.65, desc: 'Reatores, máquinas e aparelhos mecânicos' }, '85': { ii: 14.0, ipi: 5.0, pis: 2.1, cofins: 9.65, desc: 'Máquinas, aparelhos e materiais elétricos' },
    '39': { ii: 11.2, ipi: 3.25, pis: 2.1, cofins: 9.65, desc: 'Plásticos e suas obras' }, '40': { ii: 12.6, ipi: 5.0, pis: 2.1, cofins: 9.65, desc: 'Borracha e suas obras' },
    '82': { ii: 14.0, ipi: 5.0, pis: 2.1, cofins: 9.65, desc: 'Ferramentas, cutelaria e talheres' }, '90': { ii: 12.6, ipi: 3.25, pis: 2.1, cofins: 9.65, desc: 'Instrumentos de óptica, medição e precisão' },
    '95': { ii: 18.0, ipi: 6.5, pis: 2.1, cofins: 9.65, desc: 'Brinquedos, jogos e artigos para entretenimento' }, '68': { ii: 10.8, ipi: 3.25, pis: 2.1, cofins: 9.65, desc: 'Obras de pedra, gesso ou cimento' },
    '69': { ii: 12.6, ipi: 5.0, pis: 2.1, cofins: 9.65, desc: 'Produtos cerâmicos' }, '70': { ii: 10.8, ipi: 3.25, pis: 2.1, cofins: 9.65, desc: 'Vidro e suas obras' }
  };
  /** Mesmo critério do getNCMAliquotas do sistema atual; `origem` diz de onde veio. */
  function aliquotasNCM(db, ncmCode) {
    const clean = String(ncmCode || '').replace(/\D/g, '');
    if (clean.length < 2) return { ii: 10.8, ipi: 0, pis: 2.1, cofins: 9.65, desc: 'Mercadoria geral', origem: 'default' };
    const salvo = ((db && db.ncmlib) || {})[clean];
    if (salvo && salvo.ii != null) return { ii: +salvo.ii, ipi: +salvo.ipi || 0, pis: salvo.pis != null ? +salvo.pis : 2.1, cofins: salvo.cofins != null ? +salvo.cofins : 9.65, desc: salvo.d || `NCM ${clean}`, c5291: !!salvo.c5291, mono: !!salvo.mono, origem: 'lib', por: salvo.por || '', em: salvo.em || '' };
    if (NCM_TABELA[clean]) return Object.assign({ origem: 'tabela' }, NCM_TABELA[clean]);
    const cap = clean.slice(0, 2);
    if (NCM_CAPITULO[cap]) return Object.assign({ origem: 'capitulo' }, NCM_CAPITULO[cap]);
    return { ii: 10.8, ipi: 3.25, pis: 2.1, cofins: 9.65, desc: `Mercadoria NCM Cap. ${cap}`, origem: 'estimativa' };
  }
  /** Registro do Catálogo de NCM a partir de um item (mesmo formato do ncmSave). */
  function registroNCM(it, por, hoje) {
    return { d: it.d || 'salvo do uso', ii: +it.ii || 0, ipi: +it.ipi || 0, pis: it.pis != null ? +it.pis : 2.1, cofins: it.cofins != null ? +it.cofins : 9.65, c5291: !!it.c5291, mono: !!it.mono, por: por || '', em: hoje || W.hojeISO() };
  }

  /* ==== Cotação com vários clientes no mesmo contêiner ====
     Cotação antiga não é reescrita: vira 1 cliente só na leitura (clientesDe) e, com 1 cliente,
     calcularPorCliente devolve o `calcular` puro, sem nenhuma conta nova.

     Com N clientes há duas divisões, de propósito:
     - FISCAL: o motor roda para cada cliente com a parte dele pelo FOB (AFRMM pelo peso, como já é
       por item). É o critério da DI, então II, IPI, PIS, COFINS e ICMS somam o mesmo da cotação inteira.
     - COMERCIAL: a regra de rateio (CBM, peso...) só decide quem paga cada custo. Entra como ajuste
       no custo do cliente, sem mudar imposto nenhum.
     Na triangular com vários clientes não há mark-up fixo: a NF de saída é a de entrada ÷ (1 − 4%). */
  const GRUPOS_RATEIO = [['frete', 'Frete internacional'], ['seguro', 'Seguro'], ['capatazia', 'Capatazia'], ['terrestre', 'Transporte terrestre'], ['siscomex', 'Taxa Siscomex'], ['afrmm', 'AFRMM'], ['honorarios', 'Honorários do despachante'], ['demais', 'Demais despesas']];
  const REGRAS_RATEIO = [['fob', 'Valor FOB'], ['peso', 'Peso'], ['cbm', 'CBM'], ['igual', 'Igual por cliente'], ['manual', 'Percentual manual']];
  const RATEIO_PADRAO = { frete: 'cbm', seguro: 'fob', capatazia: 'cbm', terrestre: 'cbm', siscomex: 'cbm', afrmm: 'cbm', honorarios: 'cbm', demais: 'cbm' };
  const CAMPO_GRUPO = { frete: 'freteUSD', seguro: 'seguro', capatazia: 'capatazia', terrestre: 'transporte', siscomex: 'siscomex', afrmm: 'afrmm', honorarios: 'honorarios' };

  /** Clientes da cotação. A antiga vira um cliente com os campos de sempre, sem gravar nada. */
  function clientesDe(q) {
    if (q && Array.isArray(q.clientes) && q.clientes.length) return q.clientes;
    const f = camposDe(q), tri = f.tipoOp === 'triangular';
    return [{ id: 'c1', nome: f.cliente, ufDestino: f.ufDestino, tipoOperacao: tri ? 'triangular' : 'direta', clienteContribuinte: !tri, margemPct: f.margemPct, margemRS: f.margemBRL,
      aliqST: f.aliqST, opNum: f.opNum, mercadoria: f.mercadoria, desR1: f.desR1, desR2: f.desR2, desR3: f.desR3, status: (q && q.status) || 'draft', aprovadoPor: (q && q.aprovadoPor) || null }];
  }
  const ehMultiCliente = q => !!(q && Array.isArray(q.clientes) && q.clientes.length > 1);
  const donoDoItem = (q, it) => (ehMultiCliente(q) ? it.clienteId : clientesDe(q)[0].id);
  const itensDoCliente = (q, id) => ((q && q.items) || []).filter(it => it && donoDoItem(q, it) === id);
  const somaItens = (its, fn) => its.reduce((a, it) => a + (+it.q || 0) * fn(it), 0);
  const medidas = {
    fob: it => +it.u || 0,
    peso: it => +it.p || 0,
    cbm: it => +it.cbm || 0
  };
  /** Uma medida só vale se TODOS os itens a têm: com um item zerado, o dono dele sairia sem pagar nada. */
  const medidaCompleta = (itens, k) => itens.length > 0 && itens.every(it => (+it.q || 0) * medidas[k](it) > 0);
  /** Regra que vale de fato: CBM cai para peso e depois FOB; peso cai para FOB. Devolve também o aviso. */
  function regraEfetiva(q, grupo) {
    const r = (q.regraRateio && q.regraRateio[grupo]) || RATEIO_PADRAO[grupo];
    const itens = (q.items || []).filter(Boolean);
    if (r === 'cbm') {
      if (medidaCompleta(itens, 'cbm')) return { regra: 'cbm' };
      if (medidaCompleta(itens, 'peso')) return { regra: 'peso', aviso: 'CBM' };
      return { regra: 'fob', aviso: 'CBM e peso' };
    }
    if (r === 'peso') return medidaCompleta(itens, 'peso') ? { regra: 'peso' } : { regra: 'fob', aviso: 'peso' };
    return { regra: r };
  }
  /** Parte de cada cliente (soma 1) pela regra. */
  function partes(q, regra) {
    const cs = clientesDe(q), iguais = () => Object.fromEntries(cs.map(c => [c.id, 1 / cs.length]));
    if (regra === 'igual') return iguais();
    if (regra === 'manual') {
      const pc = (q.regraRateio && q.regraRateio.percentuais) || {}, tot = cs.reduce((a, c) => a + (+pc[c.id] || 0), 0);
      return tot > 0 ? Object.fromEntries(cs.map(c => [c.id, (+pc[c.id] || 0) / tot])) : iguais();
    }
    const fn = medidas[regra] || medidas.fob, tot = somaItens((q.items || []).filter(Boolean), fn);
    if (!(tot > 0)) return iguais();
    return Object.fromEntries(cs.map(c => [c.id, somaItens(itensDoCliente(q, c.id), fn) / tot]));
  }
  /** Erros que impedem o cálculo por cliente e avisos de rateio que caiu para outra regra. */
  function conferirClientes(q) {
    const erros = [], avisos = [], cs = clientesDe(q);
    if (!ehMultiCliente(q)) return { erros, avisos };
    const ids = new Set(cs.map(c => c.id));
    if (ids.size !== cs.length) erros.push('Há clientes com o mesmo código.');
    cs.forEach(c => { if (!String(c.nome || '').trim()) erros.push('Há cliente sem nome.'); });
    const semDono = (q.items || []).filter(it => it && !ids.has(it.clienteId));
    if (semDono.length) erros.push(`${semDono.length} item(ns) sem cliente: todo item precisa de um dono.`);
    cs.forEach(c => { if (!itensDoCliente(q, c.id).length) erros.push(`${c.nome || c.id} está sem itens.`); });
    GRUPOS_RATEIO.forEach(([g, rot]) => {
      const e = regraEfetiva(q, g);
      if (e.aviso) avisos.push(`${rot}: ${e.aviso} sem preencher em algum item, rateado por ${e.regra === 'peso' ? 'peso' : 'FOB'}.`);
      if (e.regra === 'manual') {
        const pc = (q.regraRateio && q.regraRateio.percentuais) || {}, tot = cs.reduce((a, c) => a + (+pc[c.id] || 0), 0);
        if (Math.abs(tot - 100) > 0.001) erros.push(`${rot}: os percentuais manuais somam ${tot.toLocaleString('pt-BR')}%, e precisam somar 100%.`);
      }
    });
    return { erros: [...new Set(erros)], avisos };
  }
  /** Cotação de um cliente só, no formato de sempre: o motor, o desembolso e a proposta a leem sem mudar nada. */
  function cotacaoDoCliente(q, clienteId) {
    const c = clientesDe(q).find(x => x.id === clienteId); if (!c) return null;
    const f = camposDe(q), fob = partes(q, 'fob')[c.id], pesoCompleto = (q.items || []).some(it => it && (+it.q || 0) * (+it.p || 0) > 0);
    const peso = pesoCompleto ? partes(q, 'peso')[c.id] : fob, fatia = (k, p) => String(N(f, k) * p);
    const tri = c.tipoOperacao === 'triangular';
    const fields = Object.assign({}, f, { cliente: c.nome || '', ufDestino: c.ufDestino || '', tipoOp: tri ? 'triangular' : 'direta', opNum: c.opNum || '', mercadoria: c.mercadoria != null ? c.mercadoria : f.mercadoria,
      margemPct: String(c.margemPct != null ? c.margemPct : f.margemPct), margemBRL: String(c.margemRS != null ? c.margemRS : 0), aliqST: String(c.aliqST != null ? c.aliqST : f.aliqST),
      desR1: c.desR1 != null ? String(c.desR1) : '', desR2: c.desR2 != null ? String(c.desR2) : '', desR3: c.desR3 != null ? String(c.desR3) : '',
      mkSF: String(c.mkSF != null && c.mkSF !== '' ? c.mkSF : 0), mkJT: String(c.mkJT != null && c.mkJT !== '' ? c.mkJT : 0), icmsEnt: String(c.icmsEnt != null && c.icmsEnt !== '' ? c.icmsEnt : f.icmsEnt), freteUSD: fatia('freteUSD', fob), seguro: fatia('seguro', fob), capatazia: fatia('capatazia', fob), transporte: fatia('transporte', fob), siscomex: fatia('siscomex', fob), honorarios: fatia('honorarios', fob), outrasAdu: fatia('outrasAdu', fob), afrmm: fatia('afrmm', peso) });
    return Object.assign({}, q, { fields, items: itensDoCliente(q, c.id), exps: (q.exps || []).map(e => Object.assign({}, e, { v: (+e.v || 0) * fob })), fotos: (q.fotos || []).filter(ft => ft && (!ft.clienteId || ft.clienteId === c.id)),
      status: c.status || 'draft', aprovadoPor: c.aprovadoPor || null, regraPisCofins0612: c.regraPisCofins0612 || q.regraPisCofins0612 || undefined, clienteId: c.id, clientes: undefined, regraRateio: undefined, parcelas: Array.isArray(c.parcelas) && c.parcelas.length ? c.parcelas : undefined, preco: 0 });
  }
  /**
   * Cálculo da cotação inteira. { multi, clientes: [{ id, nome, R, q }], total, travas, avisos, erros }.
   * Cada `R` tem o formato do `calcular`; com 1 cliente é exatamente o que ele devolve.
   */
  function calcularPorCliente(q, opcoes) {
    const cs = clientesDe(q);
    if (!ehMultiCliente(q)) {
      const R = calcular(q, opcoes);
      return { multi: false, clientes: [{ id: cs[0].id, nome: cs[0].nome, R, q }], total: { custo: R.tri ? R.tri.custoGrupo : R.custoReal, preco: R.preco, st: R.st, margem: R.margem, fob: R.fob }, travas: [], avisos: [], erros: [] };
    }
    const conf = conferirClientes(q);
    if (conf.erros.length) return { multi: true, clientes: [], total: null, travas: [], avisos: conf.avisos, erros: conf.erros };
    const f = camposDe(q), txF = N(f, 'txFrete');
    const expsTot = (q.exps || []).reduce((a, e) => a + (+e.v || 0), 0);
    const valorGrupo = { frete: N(f, 'freteUSD') * txF, seguro: N(f, 'seguro'), capatazia: N(f, 'capatazia'), terrestre: N(f, 'transporte'), siscomex: N(f, 'siscomex'), afrmm: N(f, 'afrmm'), honorarios: N(f, 'honorarios'), demais: expsTot };
    const parteFiscal = { fob: partes(q, 'fob'), peso: (q.items || []).some(it => it && (+it.q || 0) * (+it.p || 0) > 0) ? partes(q, 'peso') : partes(q, 'fob') };
    const parteComercial = Object.fromEntries(GRUPOS_RATEIO.map(([g]) => [g, partes(q, regraEfetiva(q, g).regra)]));
    const clientes = cs.map(c => {
      const qc = cotacaoDoCliente(q, c.id), brl = c.margemModo === 'brl';
      const R = calcular(qc, Object.assign({}, opcoes, { modo: brl ? 'brl' : 'pct' }));
      const custoPor = {}; let ajuste = 0;
      GRUPOS_RATEIO.forEach(([g]) => { const fis = (g === 'afrmm' ? parteFiscal.peso : parteFiscal.fob)[c.id], com = parteComercial[g][c.id];
        custoPor[g] = valorGrupo[g] * com; ajuste += valorGrupo[g] * (com - fis); });
      const custoBase = R.tri ? R.tri.custoGrupo : R.custoReal, custo = custoBase + ajuste, m = brl ? N(qc.fields, 'margemBRL') : custo * (N(qc.fields, 'margemPct') / 100);
      R.custoReal = R.custoReal + ajuste;
      R.compra += custoPor.frete + custoPor.seguro - (valorGrupo.frete * parteFiscal.fob[c.id] + valorGrupo.seguro * parteFiscal.fob[c.id]);
      R.despesas = custoPor.demais + custoPor.siscomex + custoPor.afrmm + custoPor.honorarios + custoPor.capatazia + custoPor.terrestre;
      R.comp = { fob: R.fob, freteInt: custoPor.frete, terrestre: custoPor.terrestre, seguro: custoPor.seguro, portuarias: custoPor.capatazia + custoPor.siscomex + custoPor.afrmm + custoPor.demais, honorarios: custoPor.honorarios };
      R.margem = m; R.margemBRLCampo = +m.toFixed(2); R.margemPctCampo = brl ? (custo > 0 ? +((m / custo) * 100).toFixed(1) : 0) : N(qc.fields, 'margemPct');
      R.warnMargem = R.margemPctCampo < 10 && custo > 0;
      /* Triangular: o DIFAL está dentro do preço e a JeT recolhe em GNRE. O cliente paga o preço cheio e as parcelas
         somam o preço cheio, igual à cotação de um cliente só. Cliente direto: preço − DIFAL, como sempre. */
      if (R.tri) { R.tri.custoGrupo = custo; R.tri.P = custo + m; R.preco = custo + m; }
      else R.preco = custo + (R.st || 0) + m;
      R.margemSobrePreco = R.preco > 0 ? (m / R.preco) * 100 : null;
      R.ajusteRateio = ajuste; R.custoPor = custoPor;
      return { id: c.id, nome: c.nome, cliente: c, R, q: qc, custo };
    });
    const soma = fn => clientes.reduce((a, c) => a + fn(c), 0);
    const total = { custo: soma(c => c.custo), preco: soma(c => c.R.preco), st: soma(c => c.R.tri ? 0 : c.R.st || 0), margem: soma(c => c.R.margem), fob: soma(c => c.R.fob) };
    /* TRAVA: cada grupo de custo fecha com o total do contêiner, e os impostos com os da cotação inteira. */
    const travas = [], cent = v => (Math.round(v * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    const confere = (rot, a, b) => { if (Math.abs(a - b) > 0.01) travas.push({ codigo: 'RATEIO_CLIENTES', msg: `${rot}: a soma dos clientes (R$ ${cent(a)}) não bate com o total do contêiner (R$ ${cent(b)}).` }); };
    GRUPOS_RATEIO.forEach(([g, rot]) => confere(rot, soma(c => c.R.custoPor[g]), valorGrupo[g]));
    const inteira = calcular(Object.assign({}, q, { fields: Object.assign({}, f, { tipoOp: 'direta', ufDestino: cs[0].ufDestino }) }), opcoes);
    confere('FOB', total.fob, inteira.fob);
    const tributo = (c, k, chave) => (c.R.tri ? c.R.tri.apuracao.bloco1[k] : c.R[chave]);
    [['II', 'II', '__ii'], ['IPI', 'IPI', '__ipi'], ['PIS', 'PISimp', '__pis'], ['COFINS', 'COFimp', '__cof']].forEach(([rot, k, chave]) => confere(rot, soma(c => tributo(c, k, chave)), inteira[chave]));
    /* Todos diretos: não há perna de saída diferente, então o custo total tem de bater inteiro. */
    /* Com ICMS de entrada diferente entre clientes, o custo da cotação inteira deixa de ser referência. */
    /* A resultante de PIS/COFINS/IPI da saída é por NF (cada cliente zera a sua se der negativa — o resto vira crédito acumulado), então ela fica fora da comparação. */
    const semSaida = R => (R.saida && !R.saida.legado ? R.saida.resultante : 0);
    if (clientes.every(c => !c.R.tri && N(c.q.fields, 'icmsEnt') === N(f, 'icmsEnt'))) confere('Custo total', total.custo - soma(c => semSaida(c.R)), inteira.custoReal - semSaida(inteira));
    return { multi: true, clientes, total, travas, avisos: conf.avisos, erros: [] };
  }

  /* Ligado para todos. A diretoria ainda pode desligar na lista de cotações: desligado, cotação com vários clientes abre só para leitura. */
  const multiClienteLigado = db => !(db && db.hubPainel && db.hubPainel._flags && db.hubPainel._flags.multiCliente === false);
  /** Acrescenta um cliente. A 1ª vez, os campos de hoje viram o cliente 1 e todos os itens ficam dele. */
  function adicionarCliente(q) {
    if (!Array.isArray(q.clientes) || !q.clientes.length) {
      const c1 = Object.assign({}, clientesDe(q)[0], { margemModo: 'pct' });
      q.clientes = [c1];
      (q.items || []).forEach(it => { if (it) it.clienteId = c1.id; });
      q.regraRateio = Object.assign({}, RATEIO_PADRAO, { percentuais: {} });
    }
    const usados = new Set(q.clientes.map(c => c.id)); let n = q.clientes.length + 1;
    while (usados.has('c' + n)) n++;
    const base = q.clientes[0];
    const novo = { id: 'c' + n, nome: '', ufDestino: base.ufDestino, tipoOperacao: base.tipoOperacao, clienteContribuinte: base.clienteContribuinte, margemPct: base.margemPct, margemRS: '0', margemModo: 'pct', aliqST: base.aliqST, opNum: '', mercadoria: '', desR1: '', desR2: '', desR3: '', status: 'draft', aprovadoPor: null };
    q.clientes.push(novo);
    return novo;
  }
  /** Tira um cliente. Os itens dele ficam sem dono; se sobrar um cliente só, a cotação volta ao formato de sempre. */
  function removerCliente(q, id) {
    if (!Array.isArray(q.clientes)) return;
    q.clientes = q.clientes.filter(c => c.id !== id);
    q.items = (q.items || []).filter(it => !it || it.clienteId !== id);
    q.fotos = (q.fotos || []).filter(ft => !ft || ft.clienteId !== id);
    if (q.regraRateio && q.regraRateio.percentuais) delete q.regraRateio.percentuais[id];
    if (q.clientes.length > 1) return;
    const c = q.clientes[0];
    if (c) Object.assign(q.fields, { cliente: c.nome || '', ufDestino: c.ufDestino || '', tipoOp: c.tipoOperacao === 'triangular' ? 'triangular' : 'direta', opNum: c.opNum || '', mercadoria: c.mercadoria || '', margemPct: String(c.margemPct != null ? c.margemPct : ''), margemBRL: String(c.margemRS != null ? c.margemRS : '0'), mkSF: String(c.mkSF != null && c.mkSF !== '' ? c.mkSF : q.fields.mkSF), mkJT: String(c.mkJT != null && c.mkJT !== '' ? c.mkJT : q.fields.mkJT), icmsEnt: String(c.icmsEnt != null && c.icmsEnt !== '' ? c.icmsEnt : q.fields.icmsEnt), aliqST: String(c.aliqST != null ? c.aliqST : ''), desR1: c.desR1 != null ? String(c.desR1) : '', desR2: c.desR2 != null ? String(c.desR2) : '', desR3: c.desR3 != null ? String(c.desR3) : '' });
    delete q.clientes; delete q.regraRateio;
    (q.items || []).forEach(it => { if (it) delete it.clienteId; });
  }
  /** Nomes juntos nos campos da cotação: é o que a lista e o sistema antigo mostram. */
  function resumirClientes(q) {
    if (!ehMultiCliente(q)) return;
    const junta = k => q.clientes.map(c => String(c[k] || '').trim()).filter(Boolean).join(' + ');
    q.fields = Object.assign({}, q.fields, { cliente: junta('nome'), opNum: junta('opNum'), mercadoria: junta('mercadoria') });
  }

  /* ==== Aprovação por cliente ==== */
  /** A cotação acompanha os clientes: aprovada com todos aprovados; em aprovação com algum enviado. */
  function statusDaCotacao(q) {
    const cs = clientesDe(q);
    if (cs.length && cs.every(c => c.status === 'ok')) return 'ok';
    return cs.some(c => c.status === 'ok' || c.status === 'wait') ? 'wait' : 'draft';
  }
  function enviarClientes(q, id) { clientesDe(q).forEach(c => { if (c.status !== 'ok' && (!id || c.id === id)) c.status = 'wait'; }); }
  function devolverCliente(q, id) { const c = clientesDe(q).find(x => x.id === id); if (!c) return false; c.status = 'draft'; c.aprovadoPor = null; return true; }
  /** Custo rateado pelo que não está preenchido: não passa sem confirmação explícita. */
  function pendenciasRateio(q) {
    if (!ehMultiCliente(q)) return [];
    return GRUPOS_RATEIO.map(([g, rot]) => { const e = regraEfetiva(q, g); return e.aviso ? rot + ': falta ' + e.aviso + ' em algum item, rateado por ' + (e.regra === 'peso' ? 'peso' : 'FOB') + '.' : ''; }).filter(Boolean);
  }
  /** O Samir aprova cada cliente. Com o último, a cotação inteira fica aprovada. Guarda o preço aprovado. */
  function aprovarCliente(q, clienteId, por, agora) {
    const c = clientesDe(q).find(x => x.id === clienteId); if (!c) return { ok: false, msg: 'Cliente não encontrado.' };
    const rm = calcularPorCliente(q), cc = rm.clientes.find(x => x.id === clienteId);
    if (!cc) return { ok: false, msg: rm.erros[0] || 'Complete a cotação antes de aprovar.' };
    if (rm.travas.length) return { ok: false, msg: rm.travas[0].msg };
    const pend = pendenciasRateio(q);
    if (pend.length && !q.aceitaRateioSemMedida) return { ok: false, rateio: true, msg: pend.join(' ') };
    const errs = desemErros(cc.q, cc.R); if (errs.length) return { ok: false, msg: errs[0] };
    Object.assign(c, { status: 'ok', aprovadoPor: por || '', aprovadoEm: agora || new Date().toISOString(), precoAprovado: +cc.R.preco.toFixed(2), regraPisCofins0612: true });
    return { ok: true, todos: clientesDe(q).every(x => x.status === 'ok') };
  }
  /** Depois de editar: cliente cujo preço mudou volta para aprovação. Devolve os nomes. */
  function revisarAprovacoes(q) {
    if (!ehMultiCliente(q)) return [];
    const rm = calcularPorCliente(q); if (!rm.clientes.length) return [];
    const mudaram = [];
    rm.clientes.forEach(cc => { const c = cc.cliente; if (c.status === 'ok' && Math.abs(+cc.R.preco.toFixed(2) - (+c.precoAprovado || 0)) > 0.005) { c.status = 'wait'; c.aprovadoPor = null; mudaram.push(c.nome || c.id); } });
    return mudaram;
  }

  /* ==== Lista (qindex) e gravação ==== */
  /** Monta o registro de quotes[id] e a entrada de qindex — mesmo formato do saveQuote. */
  /**
   * Cotação gravada antes de existir o "último campo editado": se o R$ guardado não é o que o % daria, quem digitou
   * foi o R$ (o % é que foi arredondado). Fica 'brl', e a margem em R$ não muda ao reabrir. Vale para cada cliente.
   */
  function inferirModoMargem(q) {
    if (!q || !q.fields) return q;
    try {
      if (ehMultiCliente(q)) {
        clientesDe(q).forEach(c => {
          if (c.margemModo) return;
          const rs = parseFloat(String(c.margemRS || '').replace(',', '.'));
          if (!(rs > 0)) return;
          const t = clonar(q), tc = clientesDe(t).find(x => x.id === c.id); tc.margemModo = 'pct';
          const cc = calcularPorCliente(t).clientes.find(x => x.id === c.id);
          if (cc && Math.abs(cc.R.margemBRLCampo - rs) > 0.01) c.margemModo = 'brl';
        });
      } else if (!q.margemModo) {
        const rs = parseFloat(String(q.fields.margemBRL || '').replace(',', '.'));
        if (rs > 0) { const R = calcular(q, { modo: 'pct' }); if (Math.abs(R.margemBRLCampo - rs) > 0.01) q.margemModo = 'brl'; }
      }
    } catch (e) { /* cotação incompleta: fica como está */ }
    return q;
  }
  /**
   * Correção do DIFAL 52/91 (24/11): cotação APROVADA, triangular, com item 52/91, mantém o PREÇO; só a margem cai
   * pelo DIFAL que faltava (ex.: betoneira do Custódio, R$ 40.551,51 → R$ 34.526,69). Uma vez por cotação: o que
   * era antes fica em q.ajuste5291. Margem em R$ e em % ficam coerentes (quem calcula por % chega ao mesmo preço).
   */
  function recalcularMargem5291(q, por, agora) {
    if (!q || !q.fields || q.status !== 'ok' || q.ajuste5291 || !(q.items || []).some(it => it && it.c5291)) return null;
    const t = agora || new Date().toISOString(), r2 = v => Math.round(v * 100) / 100, mud = [];
    const ajustar = (ler, gravar, guardar, nome, custoDe) => {
      const antes = guardar();
      const a = ler(true); if (!a || !a.R.tri) return;
      const m0 = a.R.margem, p0 = a.R.preco;
      gravar(m0, null); const b = ler(false); const delta = b.R.preco - p0;
      if (Math.abs(delta) < 0.005) { gravar(null, null, antes); return; }
      const mT = m0 - delta; gravar(mT, null); const c = ler(false);
      gravar(mT, mT / custoDe(c) * 100);
      const conf = ler(false);
      if (Math.abs(conf.R.preco - p0) > 0.05) { gravar(null, null, antes); mud.push({ cliente: nome, erro: 'preço não fechou: ficou como estava' }); return; }
      mud.push({ cliente: nome, preco: r2(p0), margemAntes: r2(m0), margemDepois: r2(conf.R.margem), difalAntes: r2(a.R.tri.difal), difalDepois: r2(conf.R.tri.difal), antes });
    };
    if (!ehMultiCliente(q)) {
      if (V(camposDe(q), 'tipoOp') !== 'triangular') return null;
      const modo0 = q.margemModo === 'brl' ? 'brl' : 'pct';
      ajustar(legado => ({ R: calcular(q, { modo: legado ? modo0 : 'brl', difal5291Legado: legado }) }),
        (m, pct, volta) => { if (volta) { q.margemModo = volta.margemModo; q.fields.margemBRL = volta.margemBRL; q.fields.margemPct = volta.margemPct; if (volta.margemModo === undefined) delete q.margemModo; return; }
          q.margemModo = 'brl'; q.fields.margemBRL = m.toFixed(2); if (pct != null) q.fields.margemPct = String(+pct.toFixed(8)); },
        () => ({ margemModo: q.margemModo, margemBRL: q.fields.margemBRL, margemPct: q.fields.margemPct }), V(camposDe(q), 'cliente'), c => c.R.tri.custoGrupo);
    } else {
      clientesDe(q).filter(c => c && c.tipoOperacao === 'triangular' && (q.items || []).some(it => it && it.c5291 && it.clienteId === c.id)).forEach(c => {
        const cli = () => q.clientes.find(x => x && x.id === c.id);
        ajustar(legado => calcularPorCliente(q, legado ? { difal5291Legado: true } : undefined).clientes.find(x => x.id === c.id),
          (m, pct, volta) => { const x = cli(); if (volta) { Object.assign(x, volta); if (volta.margemModo === undefined) delete x.margemModo; return; }
            x.margemModo = 'brl'; x.margemRS = m.toFixed(2); if (pct != null) x.margemPct = String(+pct.toFixed(8)); },
          () => { const x = cli(); return { margemModo: x.margemModo, margemRS: x.margemRS, margemPct: x.margemPct }; }, c.nome, cc => cc.custo);
      });
    }
    if (!mud.length) return null;
    q.ajuste5291 = { em: t, por: por || 'sistema', motivo: 'DIFAL do Convênio 52/91 = (carga ÷ interna da UF) × (interna − 4%); preço mantido, margem recalculada', clientes: mud };
    return q.ajuste5291;
  }
  /** Todas as cotações aprovadas. Devolve [{ id, ajuste }] do que mudou. */
  function recalcularAprovadas5291(db, por, agora) {
    return Object.entries((db && db.quotes) || {}).map(([id, q]) => ({ id, ajuste: recalcularMargem5291(q, por, agora) })).filter(x => x.ajuste);
  }
  /* ===== 06/12 · 5.4 — PIS/COFINS/IPI da saída nas cotações aprovadas =====
     Aprovada continua na conta antiga até o Samir decidir. Aqui só se LISTA a diferença; aplicar é um clique dele,
     cotação por cotação, com o preço aprovado mantido (a margem absorve). Lançamentos existentes não mudam. */
  const custoDoR = R => (R.tri ? R.tri.custoGrupo : R.custoReal);
  const pendentePisCofins = q => !!q && !!q.fields && q.status === 'ok' && !q.regraPisCofins0612;
  /* Passa a cotação para a regra nova segurando o preço de cada cliente: a margem em R$ é ajustada até o preço
     fechar no centavo. Devolve por cliente { nome, antes: R antigo, depois: R novo } ou { erro }. Grava na q recebida. */
  function segurarPrecoPisCofins(q) {
    const res = [];
    const fixar = (ler, gravar, guardar, nome) => {
      const volta = guardar(), a = ler(true), p0 = a.R.preco;
      let m = a.R.margem;
      for (let k = 0; k < 12; k++) { gravar(m); const delta = ler(false).R.preco - p0; if (Math.abs(delta) < 0.005) break; m -= delta; }
      const fim = ler(false);
      if (Math.abs(fim.R.preco - p0) > 0.05) { gravar(null, volta); res.push({ nome, erro: 'o preço não fechou: ficou como estava' }); return; }
      const custo = fim.custo != null ? fim.custo : custoDoR(fim.R);
      gravar(m, null, custo ? m / custo * 100 : null);
      res.push({ nome, antes: a, depois: fim, custoAntes: a.custo != null ? a.custo : custoDoR(a.R), custoDepois: custo, volta });
    };
    if (!ehMultiCliente(q)) {
      const modo0 = q.margemModo === 'brl' ? 'brl' : 'pct';
      fixar(leg => ({ R: calcular(q, { modo: leg ? modo0 : 'brl', pisCofinsLegado: leg }) }),
        (m, volta, pct) => { if (volta) { q.margemModo = volta.margemModo; q.fields.margemBRL = volta.margemBRL; q.fields.margemPct = volta.margemPct; if (volta.margemModo === undefined) delete q.margemModo; return; }
          q.margemModo = 'brl'; q.fields.margemBRL = m.toFixed(2); if (pct != null) q.fields.margemPct = String(+pct.toFixed(8)); },
        () => ({ margemModo: q.margemModo, margemBRL: q.fields.margemBRL, margemPct: q.fields.margemPct }), V(camposDe(q), 'cliente'));
    } else {
      clientesDe(q).forEach(c => {
        const cli = () => q.clientes.find(x => x && x.id === c.id);
        fixar(leg => calcularPorCliente(q, { pisCofinsLegado: leg }).clientes.find(x => x.id === c.id),
          (m, volta, pct) => { const x = cli(); if (volta) { Object.assign(x, volta); if (volta.margemModo === undefined) delete x.margemModo; return; }
            x.margemModo = 'brl'; x.margemRS = m.toFixed(2); if (pct != null) x.margemPct = String(+pct.toFixed(8)); },
          () => { const x = cli(); return { margemModo: x.margemModo, margemRS: x.margemRS, margemPct: x.margemPct }; }, c.nome);
      });
    }
    return res;
  }
  /** Antes × depois de uma cotação aprovada, com o preço aprovado mantido (simulado numa cópia). null se já está na regra nova. */
  function diferencaPisCofins(q) {
    if (!pendentePisCofins(q)) return null;
    const r2 = v => Math.round((+v + Number.EPSILON) * 100) / 100, f = camposDe(q);
    const sim = segurarPrecoPisCofins(JSON.parse(JSON.stringify(q)));
    const erro = sim.find(x => x.erro);
    const resul = R => (R.saida ? R.saida.resultante : R.tri ? R.tri.apuracao.bloco4.resultante + ((R.tri.apuracao.bloco4.jet || {}).resultante || 0) : 0);
    const credAc = R => (R.saida ? R.saida.creditoAcumulado || 0 : R.tri ? (R.tri.apuracao.bloco4.creditoAcumulado || 0) + ((R.tri.apuracao.bloco4.jet || {}).creditoAcumulado || 0) : 0);
    const clientes = sim.filter(x => !x.erro).map(x => {
      const preco = x.antes.R.preco, ma = x.antes.R.margem, md = x.depois.R.margem;
      return { cliente: x.nome, preco: r2(preco), custoAntes: r2(x.custoAntes), custoDepois: r2(x.custoDepois), dif: r2(x.custoDepois - x.custoAntes),
        margemAntes: r2(ma), margemDepois: r2(md), pctAntes: preco ? ma / preco : null, pctDepois: preco ? md / preco : null,
        resultanteAntes: r2(resul(x.antes.R)), resultanteDepois: r2(resul(x.depois.R)), creditoAcumulado: r2(credAc(x.depois.R)) };
    });
    const soma = k => r2(clientes.reduce((t, c) => t + c[k], 0));
    return { id: q.id, opNum: V(f, 'opNum'), cliente: clientes.map(c => c.cliente).filter(Boolean).join(' + ') || V(f, 'cliente'), tipoOp: V(f, 'tipoOp'), erro: erro ? erro.nome + ': ' + erro.erro : null,
      preco: soma('preco'), custoAntes: soma('custoAntes'), custoDepois: soma('custoDepois'), dif: soma('dif'), margemAntes: soma('margemAntes'), margemDepois: soma('margemDepois'), clientes };
  }
  /** Lista para o Samir decidir: aprovadas ainda na conta antiga com diferença, maior impacto primeiro. Não grava nada. */
  function diferencasPisCofins(db) {
    return Object.values((db && db.quotes) || {}).map(q => { try { return diferencaPisCofins(q); } catch (e) { return null; } })
      .filter(x => x && (x.erro || Math.abs(x.dif) >= 0.01 || Math.abs(x.margemDepois - x.margemAntes) >= 0.01)).sort((a, b) => Math.abs(b.margemDepois - b.margemAntes) - Math.abs(a.margemDepois - a.margemAntes));
  }
  /**
   * Decisão do Samir para UMA cotação: passa para a regra de 06/12 mantendo o preço aprovado (a margem em R$ absorve a
   * diferença). O que era antes fica em q.regraPisCofins0612.antes. Não mexe em lançamento nem em parcela.
   */
  function aplicarRegraPisCofins(q, por, agora) {
    const d = diferencaPisCofins(q); if (!d) return { ok: false, msg: 'Cotação já está na regra de 06/12 (ou não está aprovada).' };
    if (d.erro) return { ok: false, msg: d.erro };
    const res = segurarPrecoPisCofins(q), ruim = res.filter(x => x.erro);
    if (ruim.length) { res.filter(x => !x.erro).forEach(x => { /* desfaz quem já tinha mudado */ x.volta && (ehMultiCliente(q) ? Object.assign(q.clientes.find(c => c && c.nome === x.nome) || {}, x.volta) : Object.assign(q.fields, { margemBRL: x.volta.margemBRL, margemPct: x.volta.margemPct })); });
      return { ok: false, msg: ruim.map(x => x.nome + ': ' + x.erro).join(' · ') }; }
    q.regraPisCofins0612 = { em: agora || new Date().toISOString(), por: por || 'Samir', motivo: 'PIS/COFINS/IPI da saída pela regra de 06/12; preço aprovado mantido, margem recalculada', antes: d,
      margens: res.map(x => ({ cliente: x.nome, antes: x.volta })) };
    if (ehMultiCliente(q)) clientesDe(q).forEach(c => { const x = q.clientes.find(y => y && y.id === c.id); if (x && x.status === 'ok') x.regraPisCofins0612 = true; });
    return { ok: true, diferenca: d };
  }
  function snapshot(q, R) {
    const f = camposDe(q), fields = {};
    CAMPOS.forEach(k => { fields[k] = f[k]; });
    if (f.validadeFrete) fields.validadeFrete = f.validadeFrete;
    return Object.assign({}, q, { fields: Object.assign({}, (q && q.fields) || {}, fields), items: (q.items || []), exps: (q.exps || []), fotos: q.fotos || [], blocos: q.blocos || propostaBlocosPadrao(),
      status: q.status || 'draft', id: q.id, criadoPor: q.criadoPor, aprovadoPor: q.aprovadoPor, preco: (R && R.preco) || 0 });
  }
  function entradaIndice(q, R, anterior, por) {
    const f = camposDe(q);
    return Object.assign({}, anterior || {}, { id: q.id, label: (f.opNum || 'sem nº') + ' · ' + (f.cliente || 'sem cliente'), cliente: f.cliente, status: q.status || 'draft', preco: (R && R.preco) || 0, criadoPor: q.criadoPor || por || '', ts: Date.now() });
  }
  /**
   * Regras de gravação de uma cotação aprovada (saveQuote): aprovada só se
   * altera em modo de edição; se o PREÇO mudou, a aprovação cai e volta para o
   * Samir. Devolve { ok, revogou, registro } ou { ok:false, msg }.
   */
  function prepararGravacao(q, R, anterior, editando, por, agora) {
    const eraAprovada = !!(anterior && anterior.status === 'ok');
    if (eraAprovada && q.status === 'ok' && !editando) return { ok: false, msg: 'Cotação aprovada: clique em Editar cotação para alterar.' };
    let revogou = false;
    const n = Object.assign({}, q);
    if (eraAprovada && editando) {
      const antes = +(+anterior.preco || 0).toFixed(2), agoraP = +(+(R.preco || 0)).toFixed(2);
      if (Math.abs(agoraP - antes) > 0.005) { n.aprovadoPor = null; n.status = 'wait'; revogou = true; }
    }
    if (!n.id) n.id = 'q_' + Date.now();
    const s = snapshot(n, R);
    if (eraAprovada && editando) {
      s.editadoPor = por || ''; s.editadoEm = agora || new Date().toISOString();
      s.precoAprovado = revogou ? null : (anterior.precoAprovado != null ? anterior.precoAprovado : +(+anterior.preco || 0));
    }
    return { ok: true, revogou, registro: s };
  }

  /* ==== 3ª despesa do cronograma por classe ====
     Lê do motor, e a soma fecha com os custos de chegada ao centavo (a sobra de arredondamento fica na maior classe). */
  const ROTULO_CHEGADA = { frete: 'Frete internacional', seguro: 'Seguro', impostos: 'Impostos de importação', porto: 'Porto, armazenagem e despachante', nacional: 'Frete nacional', impVenda: 'Imposto de venda (resultante e DIFAL)' };
  function classesDaChegada(q, R) {
    const { o3 } = desemOuts(q, R); if (!(o3 > 0)) return [];
    let v;
    if (R.tri) {
      const parc = R.tri.apuracao.bloco6.parcelas, de = re => parc.filter(([n]) => re.test(n)).reduce((a, [, x]) => a + x, 0);
      v = { frete: de(/^Frete internacional/), seguro: de(/^Seguro/), impostos: de(/^Impostos de importa/), porto: de(/^Despesas de nacional/), nacional: de(/^Frete terrestre/), impVenda: de(/^Resultante|^ICMS l[ií]quido|^DIFAL/) };
    } else {
      const c = R.comp || {};
      v = { frete: c.freteInt || 0, seguro: c.seguro || 0, impostos: R.impostos || 0, porto: (c.portuarias || 0) + (c.honorarios || 0), nacional: c.terrestre || 0, impVenda: R.resultante || 0 };
    }
    /* Resultante negativo é crédito dos impostos de importação: abate deles, e a despesa de cada classe fica positiva. */
    if (v.impVenda < 0) { v.impostos += v.impVenda; v.impVenda = 0; }
    const linhas = Object.keys(ROTULO_CHEGADA).map(k => [k, ROTULO_CHEGADA[k], +Math.max(v[k] || 0, 0).toFixed(2)]).filter(x => x[2] > 0);
    if (!linhas.length) return [['outros', 'Custos de chegada', +o3.toFixed(2)]];
    const maior = linhas.reduce((a, b) => (b[2] > a[2] ? b : a));
    maior[2] = +(maior[2] + (+o3.toFixed(2) - linhas.reduce((a, x) => a + x[2], 0))).toFixed(2);
    return linhas;
  }
  /* ==== Operação + cronograma no Financeiro a partir da cotação aprovada (criarOpDaCotacao) ==== */
  const CRONO_OP = [{ dias: 5, rot: '1º' }, { dias: 35, rot: '2º' }, { dias: 95, rot: '3º' }];
  const somaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  /**
   * Devolve { op (nova ou null se já existe), lancamentos[], jaLancado, relancar, jaExistem, existentes[], outraOp, emOutraOp[] }.
   * A marca é da cotação, e a mesma cotação pode ter sido reaproveitada para outro número: lançamento
   * em outra operação não conta como "já lançado", mas é mostrado, porque pode ser a mesma operação renomeada.
   * Aprovar de novo não duplica o cronograma (marca origem 'cotacao:<id>'): só volta o que foi
   * excluído, com as datas do cronograma original. Lançamento que continua lá não é tocado.
   * A 3ª despesa sai separada por classe, com a classe gravada em `custo`. Cronograma antigo, com a linha
   * única de custos de chegada, conta como lançado: não duplica. Lançamento da cotação ainda sem operação
   * é devolvido em `soltos`, para ser ligado a esta.
   */
  function operacaoDaCotacao(db, q, R, por, hoje) {
    const f = camposDe(q);
    const id = (f.opNum || ('OP' + Math.floor(Math.random() * 90 + 10))).toUpperCase();
    const existe = (db.ops || []).find(o => o && o.id === id);
    const op = existe ? null : { _id: W.novoId(), id, nome: f.mercadoria || f.cliente, cliente: f.cliente, status: '', prox: 'Emitir contrato e cobrar 1ª parcela', resp: 'Davi', obs: 'Criada a partir da cotação aprovada', criadaEm: new Date().toISOString(), quoteId: q.id };
    const marca = 'cotacao:' + (q.id || id);
    const daCotacao = (db.fin || []).filter(l => l && l.origem === marca), mesmaOp = l => String(l.op || '').trim().toUpperCase() === id.trim();
    const soltos = daCotacao.filter(l => !String(l.op || '').trim());
    const existentes = daCotacao.filter(mesmaOp).concat(soltos), emOutraOp = daCotacao.filter(l => !mesmaOp(l) && String(l.op || '').trim());
    /* Lançamentos da operação que NÃO vieram desta cotação (feitos à mão, ou de outra cotação): aprovar não pode duplicar (OP26.2, 18/11). */
    const daOperacao = existe ? (db.fin || []).filter(l => l && mesmaOp(l) && l.origem !== marca && !String(l.origem || '').startsWith(marca + ':')) : [];
    // Mesma parcela: mesmo tipo e o começo da descrição ("2º pagamento"), que é o que o sistema antigo também grava.
    const jaTem = (tipo, rot, palavra) => existentes.some(l => l.tipo === tipo && String(l.desc || '').startsWith(rot + ' ' + palavra));
    const origens = existentes.map(l => l.data).filter(W.ehISO).sort();
    const hj = origens[0] || hoje || W.hojeISO();
    const { o1, o2 } = desemOuts(q, R);
    const ps = parcelasComEta(parcelasDe(q), existe ? etaDoConteiner(db, existe) : ''), venc = vencimentosDasParcelas(ps, hj), propria = temListaPropria(q);
    const recebe = ps.map(p => p.valor + p.reajuste);
    if (recebe.reduce((a, b) => a + b, 0) <= 0) recebe.forEach((v, i) => { recebe[i] = i === 0 ? R.preco || 0 : 0; });
    const vencDe = (vinc, k) => { const i = ps.findIndex(p => p.vinculo === vinc); return i >= 0 ? venc[i] : somaDias(hj, DIAS_PADRAO[k]); };
    const comEntrega = ps.some(p => p.vinculo === 'entrega');
    const descPag = ['Sinal da fábrica (' + (N(f, 'fabSinal') || 30) + '% do FOB)', 'Saldo da fábrica · pré-embarque'];
    const out = [];
    const lancar = (venc, tipo, desc, valor, custo) => { if (!(valor > 0)) return; const l = { _id: W.novoId(), data: hj, vencimento: venc, op: id, tipo, categoria: '', fixo: false, empresa: 'WindGate', desc, valor: +(+valor).toFixed(2), status: 'Previsto', comp: '', nf: '', por: por || '', origem: marca }; if (custo) l.custo = custo; out.push(l); };
    /* 3ª despesa por classe. A linha antiga e única já cobre tudo; só volta o que foi excluído da divisão nova. */
    const linhaUnica = existentes.some(l => l.tipo === 'Despesa' && String(l.desc || '').startsWith('3º pagamento') && !l.custo);
    const classes3 = classesDaChegada(q, R);
    /* Uma receita por parcela (base + reajuste cambial), com o nome da etapa quando a lista é própria. */
    /* As despesas continuam as de sempre (1º, 2º e 3º pagamento), na data da parcela ligada a cada saída,
       e entram logo depois do recebimento dessa parcela (a mesma ordem de antes). */
    const iDe = (vinc, k) => { const i = ps.findIndex(p => p.vinculo === vinc); return i >= 0 ? i : Math.min(k, ps.length - 1); };
    const despesas = [];
    if (!jaTem('Despesa', '1º', 'pagamento')) despesas.push([iDe('sinal', 0), vencDe('sinal', 0), '1º pagamento — ' + descPag[0], o1, 'fob']);
    if (!jaTem('Despesa', '2º', 'pagamento')) despesas.push([iDe('saldo', 1), vencDe('saldo', 1), '2º pagamento — ' + descPag[1], o2, 'fob']);
    if (!linhaUnica) classes3.forEach(([custo, rot, valor]) => { if (!existentes.some(l => l.tipo === 'Despesa' && l.custo === custo && String(l.desc || '').startsWith('3º pagamento'))) { const ent = custo === 'nacional' && comEntrega; despesas.push([ent ? iDe('entrega', 2) : iDe('chegada', 2), ent ? vencDe('entrega', 2) : vencDe('chegada', 2), '3º pagamento — ' + rot, valor, custo]); } });
    ps.forEach((p, k) => {
      const rot = (k + 1) + 'º';
      if (!jaTem('Receita', rot, 'recebimento')) lancar(venc[k], 'Receita', rot + ' recebimento do cliente — parcela ' + (k + 1) + (propria ? ' · ' + p.nome : ''), recebe[k]);
      despesas.filter(d => d[0] === k).forEach(d => lancar(d[1], 'Despesa', d[2], d[3], d[4]));
    });
    return { id, op, lancamentos: out, soltos, daOperacao, jaTemOutros: daOperacao.length > 0 && !existentes.length && out.length > 0, jaLancado: existentes.length > 0 && !out.length, relancar: existentes.length > 0 && out.length > 0, jaExistem: existentes.length, existentes, outraOp: !existentes.length && emOutraOp.length > 0, emOutraOp };
  }

  /* ==== Cotação com vários clientes vira mãe e filhas ====
     A mãe é o contêiner e não tem lançamento. Cada filha tem as parcelas e os custos só do seu cliente, e a cotação
     nunca cria uma operação com o contêiner inteiro. Marca de origem: cotacao:<quoteId>:<clienteCotId>. */
  /** Código do contêiner: o já criado, o digitado ou o começo do código do cliente (OP227.1 → OP227). */
  function codigoDaMae(db, q) {
    const ja = (db.ops || []).find(o => o && o.quoteId === q.id && W.ehMae(o)); if (ja) return ja.id;
    if (String(q.fields && q.fields.opMae || '').trim()) return String(q.fields.opMae).trim().toUpperCase();
    const n = clientesDe(q).map(c => String(c.opNum || '').trim().toUpperCase()).find(x => /\./.test(x));
    return n ? n.split('.')[0] : '';
  }
  /** Lançamentos previstos de um cliente, sem gravar nada. */
  function linhasDoCliente(cc, eta) {
    const R = cc.R, f = camposDe(cc.q), o = desemOuts(cc.q, R), out = [];
    const add = (k, tipo, desc, valor, custo) => { if (valor > 0.004) out.push({ k, tipo, desc, valor: +(+valor).toFixed(2), custo: custo || '' }); };
    const ps = parcelasComEta(parcelasDe(cc.q), eta), propria = temListaPropria(cc.q), rec = ps.map(p => p.valor), ult = rec.length - 1;
    if (rec.reduce((a, b) => a + b, 0) <= 0) rec.forEach((v, i) => { rec[i] = i === 0 ? precoDesem(R) : 0; });
    /* Parcelas abaixo do preço: a diferença entra em linha própria. Acima: sai da última. A receita sempre fecha com o preço. */
    const difPreco = +(precoDesem(R) - rec.reduce((a, b) => a + b, 0)).toFixed(2);
    if (difPreco < 0) rec[ult] = Math.max(0, rec[ult] + difPreco);
    rec.forEach((v, i) => add(i, 'Receita', (i + 1) + 'º recebimento do cliente — parcela ' + (i + 1) + (propria ? ' · ' + ps[i].nome : ''), v + ps[i].reajuste));
    if (difPreco > 0) add(ult, 'Receita', 'Ajuste de valor — junto à ' + (ult + 1) + 'ª parcela', difPreco);
    const naParcela = (vinc, k) => { const i = ps.findIndex(p => p.vinculo === vinc); return i >= 0 ? i : Math.min(k, ult); };
    add(naParcela('sinal', 0), 'Despesa', '1º pagamento — Sinal da fábrica (' + (N(f, 'fabSinal') || 30) + '% do FOB)', o.o1, 'fob');
    add(naParcela('saldo', 1), 'Despesa', '2º pagamento — Saldo da fábrica · pré-embarque', o.o2, 'fob');
    const p = R.custoPor, parc = R.tri ? R.tri.apuracao.bloco6.parcelas : null, de = re => parc.filter(([n]) => re.test(n)).reduce((a, [, x]) => a + x, 0);
    const v = { frete: p.frete, seguro: p.seguro, impostos: parc ? de(/^Impostos de importa/) : R.impostos || 0, porto: p.capatazia + p.siscomex + p.afrmm + p.honorarios + p.demais, nacional: p.terrestre, impVenda: parc ? de(/^Resultante|^ICMS l[ií]quido/) : R.resultante || 0 };
    if (v.impVenda < 0) { v.impostos += v.impVenda; v.impVenda = 0; }
    const linhas = Object.keys(ROTULO_CHEGADA).map(k => [k, +Math.max(v[k] || 0, 0).toFixed(2)]).filter(x => x[1] > 0);
    /* Triangular: o DIFAL está no custo (e no preço) e é pago pela JeT em GNRE na chegada: linha de despesa própria. */
    const difal = R.tri ? +(R.tri.apuracao.bloco5.difalNoCusto || 0) : 0;
    if (linhas.length) { const m = linhas.reduce((a, b) => (b[1] > a[1] ? b : a)); m[1] = +(m[1] + (+(o.o3 - difal).toFixed(2) - linhas.reduce((a, x) => a + x[1], 0))).toFixed(2); }
    const comEntrega = ps.some(p => p.vinculo === 'entrega');
    linhas.forEach(([k, val]) => add(k === 'nacional' && comEntrega ? naParcela('entrega', 2) : naParcela('chegada', 2), 'Despesa', '3º pagamento — ' + (k === 'impVenda' ? 'Imposto de venda (resultante)' : ROTULO_CHEGADA[k]), val, k));
    if (difal > 0.004) add(naParcela('chegada', 2), 'Despesa', '3º pagamento — DIFAL (guia da JeT)', difal, 'impVenda');
    const venc = vencimentosDasParcelas(ps, W.hojeISO());
    /* Parcela com data fixa (digitada, ou o ETA da mãe): vale a data, não "dias a partir de hoje". */
    out.forEach(x => { if (venc[x.k]) x.dias = Math.max(0, W.diasEntre(W.hojeISO(), venc[x.k]) || 0); if (ps[x.k] && ps[x.k].data && W.ehISO(ps[x.k].data)) x.dataFixa = ps[x.k].data; });
    return out;
  }
  /** Deixa os previstos iguais às linhas: realizado não é tocado, e nada duplica. */
  function sincronizarLancamentos(db, opId, marca, linhas, por, hoje) {
    const doOp = (db.fin || []).filter(l => l && l.op === opId && String(l.origem || '').startsWith(marca.split(':').slice(0, 2).join(':')));
    const datas = doOp.map(l => l.data).filter(W.ehISO).sort(), hj = datas[0] || hoje || W.hojeISO(), novos = [];
    linhas.forEach(x => {
      const a = doOp.find(l => l.tipo === x.tipo && l.desc === x.desc);
      if (a) { if (!W.realizado(a) && !a.ajusteCambial) a.valor = x.valor; a.origem = marca; if (x.custo) a.custo = x.custo; return; }
      const l = { _id: W.novoId(), data: hj, vencimento: x.dataFixa || somaDias(hj, x.dias != null ? x.dias : CRONO_OP[x.k] ? CRONO_OP[x.k].dias : 95 + 20 * (x.k - 2)), op: opId, tipo: x.tipo, categoria: '', fixo: false, empresa: 'WindGate', desc: x.desc, valor: x.valor, status: 'Previsto', comp: '', nf: '', por: por || '', origem: marca };
      if (x.custo) l.custo = x.custo; novos.push(l);
    });
    const validas = new Set(linhas.map(x => x.tipo + '|' + x.desc));
    const sobra = doOp.filter(l => !W.realizado(l) && !validas.has(l.tipo + '|' + l.desc)).map(l => l._id);
    db.fin = novos.concat((db.fin || []).filter(l => !l || !sobra.includes(l._id)));
    return { novos, removidos: sobra.length };
  }
  /**
   * Mesmo cliente com operação de mesmo valor de contrato (±0,5%): pode ser aditivo, nova operação ou duplicado.
   * Ex.: OP229.1 (Marquise) com o mesmo preço da OP228 (R$ 431.680). Só avisa: quem decide é quem aprova.
   */
  const semAcento = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function operacoesParecidas(db, cliente, preco, exceto) {
    const c = semAcento(cliente), fora = exceto || [];
    if (c.length < 3 || !(+preco > 0)) return [];
    const mesmo = o => { const x = semAcento(o.cliente); return x.length >= 3 && (x === c || x.startsWith(c) || c.startsWith(x)); };
    return (db.ops || []).filter(o => o && o.id && !fora.includes(o.id) && !W.ehMae(o) && !/^(ESTUDO|EXPO)/i.test(o.id) && mesmo(o))
      .map(o => ({ op: o.id, cliente: o.cliente, status: o.status, valor: Math.round((db.fin || []).filter(l => l && l.op === o.id && l.tipo === 'Receita' && !l.aditivo && !/reembolso do difal/i.test(l.desc || ''))
        .reduce((a, l) => a + (l.valorContrato != null ? +l.valorContrato : +l.valor || 0), 0) * 100) / 100 }))
      .filter(x => x.valor > 0 && Math.abs(x.valor - preco) <= Math.max(1, preco * 0.005));
  }
  /** Cria a mãe, se faltar, e a filha do cliente aprovado, com os lançamentos dele. */
  function criarOperacaoDoCliente(db, q, clienteId, opcoes) {
    const o = opcoes || {}, t = o.agora || new Date().toISOString(), por = o.por || '';
    const rm = calcularPorCliente(q); if (rm.erros.length) return { ok: false, msg: rm.erros[0] };
    if (rm.travas.length) return { ok: false, msg: rm.travas[0].msg };
    const cc = rm.clientes.find(x => x.id === clienteId); if (!cc) return { ok: false, msg: 'Cliente não encontrado.' };
    const maeId = String(o.maeId || codigoDaMae(db, q)).trim().toUpperCase();
    if (!maeId) return { ok: false, semCodigo: true, msg: 'Informe o código do contêiner (operação-mãe).' };
    let mae = (db.ops || []).find(x => x && x.id === maeId), criouMae = false;
    if (mae && !W.ehMae(mae)) { if (mae.maeId) return { ok: false, msg: maeId + ' é filha de outro contêiner.' }; if ((db.fin || []).some(l => l && l.op === maeId)) return { ok: false, msg: maeId + ' já é uma operação com lançamentos: use outro código para o contêiner.' }; W.virarMae(db, maeId); }
    if (!mae) { mae = { _id: W.novoId(), id: maeId, papel: 'mae', nome: 'Contêiner compartilhado', cliente: '', status: 'contrato', statusEm: t, statusPor: por, resp: 'Davi', prox: '', obs: 'Criada a partir da cotação aprovada', criadaEm: t, quoteId: q.id }; db.ops.unshift(mae); criouMae = true; if (Array.isArray(db.opStatusHist)) db.opStatusHist.push({ _id: W.novoId(), op: maeId, de: '', para: 'contrato', em: t, por, tipo: 'mudanca', origem: 'hub2-cotacao', motivo: 'Cotação aprovada' }); }
    if (!mae.quoteId) mae.quoteId = q.id;
    const c = cc.cliente, cod = String(c.opNum || '').trim().toUpperCase();
    let f = (db.ops || []).find(x => x && x.quoteId === q.id && (x.clienteCotId || x.quoteClienteId) === cc.id), criouFilha = false;
    /* Operação solta com o mesmo código, sem outra cotação: passa a ser a filha, em vez de dar erro. */
    if (!f && cod) { const solta = (db.ops || []).find(x => x && x.id === cod && !W.ehMae(x) && (!x.maeId || x.maeId === maeId) && (!x.quoteId || x.quoteId === q.id)); if (solta) { f = solta; f.maeId = maeId; f.quoteId = q.id; if (!f.cliente) f.cliente = cc.nome; } }
    /* Filha nova de cliente que já tem operação com o mesmo valor: perguntar antes (aditivo, nova operação ou duplicado). */
    if (!f) {
      const decidido = (o.duplicados || {})[cc.id], linhas0 = linhasDoCliente(cc), preco = Math.round(linhas0.filter(x => x.tipo === 'Receita' && !/difal/i.test(x.desc || '')).reduce((a, x) => a + (+x.valor || 0), 0) * 100) / 100;
      const parecidas = decidido === 'nova' ? [] : operacoesParecidas(db, cc.nome, preco, [maeId]);
      if (parecidas.length && criouMae) db.ops = db.ops.filter(x => x !== mae);   // nada fica criado antes da resposta
      if (parecidas.length) return { ok: false, confirmarDuplicado: true, clienteId: cc.id, cliente: cc.nome, preco, parecidas, msg: `${cc.nome} já tem a operação ${parecidas[0].op} com o mesmo valor: é aditivo, nova operação ou duplicado?` };
    }
    if (!f) {
      const r = W.criarFilha(db, maeId, { id: cod, cliente: cc.nome, nome: c.mercadoria || '', quoteId: q.id }, por, t, o.modeloChecklist);
      if (!r.ok) return { ok: false, msg: (cc.nome || cc.id) + ': ' + r.msg };
      f = r.op; criouFilha = true;
    }
    /* Filha que já existia com lançamentos que não são desta cotação: perguntar antes (substituir, manter ou cancelar). */
    const marcaQ = 'cotacao:' + q.id, outros = criouFilha ? [] : (db.fin || []).filter(l => l && l.op === f.id && !String(l.origem || '').startsWith(marcaQ));
    const escolha = (o.lancExistentes || {})[f.id] || o.lancExistentes;
    if (outros.length && escolha !== 'substituir' && escolha !== 'manter') return { ok: false, confirmarExistentes: true, filha: f, existentes: outros, msg: `${f.id} já tem ${outros.length} lançamento(s): substituir, manter ou cancelar.` };
    Object.assign(f, { clienteCotId: cc.id, modalidade: 'propria', estruturaFiscal: cc.R.tri ? 'jt' : 'sf' }); delete f.quoteClienteId;
    c.opNum = f.id;
    if (outros.length && escolha === 'manter') { W.sincronizarMaes(db, por, t); return { ok: true, mae, criouMae, filha: f, criouFilha, lancamentos: [], manteve: outros.length }; }
    if (outros.length && escolha === 'substituir') { const sai = new Set(outros.filter(l => !W.realizado(l)).map(l => l._id)); db.fin = (db.fin || []).filter(l => !l || !sai.has(l._id)); }
    const s = sincronizarLancamentos(db, f.id, 'cotacao:' + q.id + ':' + cc.id, linhasDoCliente(cc, etaDoConteiner(db, f) || mae.eta), por, o.hoje);
    W.sincronizarMaes(db, por, t);
    return { ok: true, mae, criouMae, filha: f, criouFilha, lancamentos: s.novos };
  }
  /** Botão da cotação: cria o que falta para todos os clientes aprovados. */
  function criarOperacoesDaMulti(db, q, opcoes) {
    if (!ehMultiCliente(q)) return { ok: false, msg: 'Esta cotação tem um cliente só.' };
    const aprovados = clientesDe(q).filter(c => c.status === 'ok');
    if (!aprovados.length) return { ok: false, msg: 'Nenhum cliente aprovado ainda.' };
    const filhas = [], novos = []; let mae = null;
    for (const c of aprovados) {
      const r = criarOperacaoDoCliente(db, q, c.id, opcoes); if (!r.ok) return r;
      mae = r.mae; filhas.push(r.filha); novos.push(...r.lancamentos);
    }
    return { ok: true, mae, filhas, lancamentos: novos, jaLancado: !novos.length };
  }

  /* ==== Desistência ==== */
  const clonar = q => JSON.parse(JSON.stringify(q));
  /* Na cotação com vários clientes, mark-up vazio vale 0: ao voltar para um cliente, o número não pode mudar por isso. */
  const fixarMarkups = q => { clientesDe(q).forEach(c => { if (c.mkSF == null || c.mkSF === '') c.mkSF = '0'; if (c.mkJT == null || c.mkJT === '') c.mkJT = '0'; }); return q; };
  /** O que o cliente paga hoje, sem o DIFAL dele: é o preço que fica fixo. */
  const precoFixo = (R) => precoDesem(R);
  /* Custo que o preço cobre: no triangular, o custo do grupo com o DIFAL (recolhido pela JeT); no direto, o custo real.
     Mesma régua do preço (precoDesem): triangular, preço cheio; direto, preço − DIFAL. */
  const custoCheio = R => (R.tri ? R.tri.custoGrupo : R.custoReal || 0);
  /** Só este cliente na cotação, com todos os custos do contêiner. */
  function cotacaoSozinho(q, id) {
    const c = fixarMarkups(clonar(q));
    clientesDe(c).map(x => x.id).filter(x => x !== id).forEach(x => removerCliente(c, x));
    return c;
  }
  /**
   * Custo e margem se o cliente ficasse sozinho no contêiner, com o preço de hoje: todos os custos comuns (frete,
   * seguro, porto, despesas) passam a ser dele, com os impostos que incidem sobre eles e o DIFAL recalculado.
   * Cliente pequeno sozinho num FCL pode dar margem negativa (OP229.2): é a conta certa, e `abertura` mostra de onde
   * vem a diferença para o Samir conferir. Com `custoHoje` (o custo dele no rateio), devolve a abertura.
   */
  function sozinhoNoConteiner(q, id, precoAtual, custoHoje) {
    if (!ehMultiCliente(q)) return null;
    const R = calcular(cotacaoSozinho(q, id)), custo = custoCheio(R), r2 = v => Math.round(v * 100) / 100;
    const out = { custo, margem: precoAtual != null ? precoAtual - custo : null };
    if (custoHoje != null) {
      const hoje = calcularPorCliente(q).clientes.find(c => c.id === id); if (!hoje) return out;
      const dif = x => (x.tri ? x.tri.difal : 0), Rh = hoje.R;
      const comuns = (x, cp) => cp ? (cp.frete + cp.seguro + cp.capatazia + cp.terrestre + cp.siscomex + cp.afrmm + cp.honorarios + cp.demais) : (x.comp ? (x.comp.freteInt || 0) + (x.comp.seguro || 0) + (x.comp.terrestre || 0) + (x.comp.portuarias || 0) + (x.comp.honorarios || 0) : 0);
      const cHoje = comuns(Rh, Rh.custoPor), cSo = comuns(R, null), difal = r2(dif(R) - dif(Rh)), extraComuns = r2(cSo - cHoje), total = r2(custo - custoHoje);
      out.abertura = { custoHoje: r2(custoHoje), comunsHoje: r2(cHoje), comunsSozinho: r2(cSo), extraComuns, difalHoje: r2(dif(Rh)), difalSozinho: r2(dif(R)), extraDifal: difal, extraImpostos: r2(total - extraComuns - difal), total };
    }
    return out;
  }
  /** Impacto de um cliente sair, sem gravar nada: cada um que fica, com o preço fixo. */
  function simularDesistencia(q, id) {
    const rm = calcularPorCliente(q); if (!rm.clientes.length) return { erro: rm.erros[0] || 'Complete a cotação.', fica: [] };
    const depois = fixarMarkups(clonar(q)); removerCliente(depois, id);
    const multi = ehMultiCliente(depois), rd = multi ? calcularPorCliente(depois) : null;
    const fica = rm.clientes.filter(c => c.id !== id).map(c => {
      const preco = precoFixo(c.R), Rn = multi ? rd.clientes.find(x => x.id === c.id).R : calcular(depois), custo = custoCheio(Rn);
      return { id: c.id, nome: c.nome, preco, custoAntes: custoCheio(c.R), margemAntes: preco - custoCheio(c.R), custo, margem: preco - custo };
    });
    return { dedicado: !multi, fica };
  }
  /**
   * O cliente desistiu. Saem os itens e o FOB dele, e o preço de quem fica não muda: muda o custo e a margem.
   * Sobrando um só, ele vira operação comum, com o contêiner dedicado e 100% dos custos, sem duplicar nada.
   */
  function desistirCliente(db, q, id, opcoes) {
    const o = opcoes || {}, t = o.agora || new Date().toISOString(), por = o.por || '';
    const antes = calcularPorCliente(q); if (!antes.clientes.length) return { ok: false, msg: antes.erros[0] || 'Complete a cotação.' };
    const sai = antes.clientes.find(c => c.id === id); if (!sai) return { ok: false, msg: 'Cliente não encontrado.' };
    const fixo = Object.fromEntries(antes.clientes.map(c => [c.id, precoFixo(c.R)]));
    const maeId = codigoDaMae(db, q);
    const filhaDe = cid => (db.ops || []).find(x => x && x.quoteId === q.id && (x.clienteCotId || x.quoteClienteId) === cid);
    /* A filha de quem saiu: previsto sai; com algo realizado, ela fica, solta, com o que já aconteceu. */
    const fs = filhaDe(id); let filhaSaiu = null;
    if (fs) {
      db.fin = (db.fin || []).filter(l => !(l && l.op === fs.id && !W.realizado(l) && String(l.origem || '').startsWith('cotacao:' + q.id)));
      W.desligarFilha(db, fs.id);
      fs.obs = [fs.obs, 'Cliente desistiu do contêiner ' + (maeId || '')].filter(Boolean).join(' · ');
      const ex = W.excluirOperacao(db, fs.id, por, t);
      filhaSaiu = ex.ok ? 'excluida' : 'mantida';
    }
    q.clientesDesistentes = (q.clientesDesistentes || []).concat([Object.assign(clonar(sai.cliente), { status: 'desistiu', desistiuEm: t, desistiuPor: por, opDaFilha: fs ? fs.id : '' })]);
    fixarMarkups(q); removerCliente(q, id);
    /* Preço fixo: a margem de quem fica absorve a diferença de custo. */
    if (ehMultiCliente(q)) {
      calcularPorCliente(q).clientes.forEach(c => { const m = fixo[c.id] - custoCheio(c.R), base = c.R.tri ? c.R.tri.custoGrupo : c.R.custoReal; c.cliente.margemModo = 'pct'; c.cliente.margemPct = String(base > 0 ? m / base * 100 : 0); c.cliente.margemRS = m.toFixed(2); c.cliente.precoAprovado = c.cliente.status === 'ok' ? null : c.cliente.precoAprovado; });
      calcularPorCliente(q).clientes.forEach(c => { if (c.cliente.status === 'ok') { c.cliente.precoAprovado = +c.R.preco.toFixed(2); if (filhaDe(c.id)) sincronizarLancamentos(db, filhaDe(c.id).id, 'cotacao:' + q.id + ':' + c.id, linhasDoCliente(c), por, o.hoje); } });
      return { ok: true, dedicado: false, filhaSaiu };
    }
    const fica = clientesAntes(antes, id)[0];
    q.status = fica.cliente.status === 'ok' ? 'ok' : fica.cliente.status === 'wait' ? 'wait' : 'draft'; q.aprovadoPor = fica.cliente.status === 'ok' ? fica.cliente.aprovadoPor || null : null;
    if (fica.cliente.regraPisCofins0612 && !q.regraPisCofins0612) q.regraPisCofins0612 = fica.cliente.regraPisCofins0612;
    /* As parcelas do triangular já têm o DIFAL dentro: passam como estão. */
    const R0 = calcular(q), base = R0.tri ? R0.tri.custoGrupo : R0.custoReal, m = fixo[fica.id] - custoCheio(R0);
    Object.assign(q.fields, { margemPct: String(base > 0 ? m / base * 100 : 0), margemBRL: m.toFixed(2), desR1: String(N(q.fields, 'desR1')), desR2: String(N(q.fields, 'desR2')), desR3: String(N(q.fields, 'desR3')) });
    const R = calcular(q); q.preco = R.preco;
    const filha = filhaDe(fica.id); let maeResolvida = '';
    if (filha) {
      W.desligarFilha(db, filha.id); delete filha.clienteCotId; delete filha.quoteClienteId;
      const marca = 'cotacao:' + q.id, its = operacaoLinhas(q, R);
      sincronizarLancamentos(db, filha.id, marca, its, por, o.hoje);
      const mae = (db.ops || []).find(x => x && x.id === maeId);
      if (mae && W.ehMae(mae) && !W.filhasDe(db, mae.id).length) { W.desfazerMae(db, mae.id); const ex = W.excluirOperacao(db, mae.id, por, t); maeResolvida = ex.ok ? 'excluida' : 'ficou como operação sem cliente: ' + ex.msg; }
    }
    return { ok: true, dedicado: true, filhaSaiu, filha: filha || null, maeResolvida, preco: R.preco };
  }
  const clientesAntes = (rm, saiu) => rm.clientes.filter(c => c.id !== saiu);
  /** Linhas do cronograma de um cliente só, no mesmo formato da operacaoDaCotacao. */
  function operacaoLinhas(q, R) {
    const f = camposDe(q), o = desemOuts(q, R), out = [], add = (k, tipo, desc, valor, custo) => { if (valor > 0.004) out.push({ k, tipo, desc, valor: +(+valor).toFixed(2), custo: custo || '' }); };
    const ps = parcelasDe(q), propria = temListaPropria(q), venc = vencimentosDasParcelas(ps, W.hojeISO()), hj = W.hojeISO();
    const dias = d => Math.max(0, W.diasEntre(hj, d) || 0), naParcela = (vinc, k) => { const i = ps.findIndex(p => p.vinculo === vinc); return i >= 0 ? i : k; };
    ps.forEach((p, i) => add(i, 'Receita', (i + 1) + 'º recebimento do cliente — parcela ' + (i + 1) + (propria ? ' · ' + p.nome : ''), p.valor + p.reajuste));
    add(naParcela('sinal', 0), 'Despesa', '1º pagamento — Sinal da fábrica (' + (N(f, 'fabSinal') || 30) + '% do FOB)', o.o1, 'fob');
    add(naParcela('saldo', 1), 'Despesa', '2º pagamento — Saldo da fábrica · pré-embarque', o.o2, 'fob');
    const comEntrega = ps.some(p => p.vinculo === 'entrega');
    classesDaChegada(q, R).forEach(([custo, rot, valor]) => add(custo === 'nacional' && comEntrega ? naParcela('entrega', 2) : naParcela('chegada', 2), 'Despesa', '3º pagamento — ' + rot, valor, custo));
    out.forEach(x => { if (venc[x.k]) x.dias = dias(venc[x.k]); });
    return out;
  }

  /* ==== Cotação aprovada no funil do CRM ====
     Aprovada pelo Samir = proposta liberada: o negócio entra (ou avança) para "Proposta enviada".
     Já virou operação: o negócio fica Ganho. Negócio em Negociação, Ganho ou Perdido não volta de fase.
     O _id sai da cotação ("cot-<id>"): dois usuários gravando ao mesmo tempo caem no mesmo negócio. */
  const nomeNorm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  function clienteDoCrm(db, nome) {
    const alvo = nomeNorm(nome); if (!alvo) return null;
    const cs = (db.crm || []).filter(Boolean), nomes = c => [nomeNorm(c.empresa), nomeNorm(c.nome)].filter(Boolean);
    return cs.find(c => nomes(c).includes(alvo)) || cs.find(c => nomes(c).some(n => n.includes(alvo) || alvo.includes(n))) || null;
  }
  /** Vários clientes: um negócio por cliente, nunca um combinado. O negócio combinado antigo passa a ser do primeiro. */
  function negociosPorCliente(db, q, opts) {
    const o = opts || {}, t = o.agora || new Date().toISOString();
    if (!Array.isArray(db.crmOps)) db.crmOps = [];
    const rm = calcularPorCliente(q), ordem = W.CRM_FASES.map(x => x.k), out = []; let criados = 0;
    clientesDe(q).forEach(c => {
      const cc = rm.clientes.find(x => x.id === c.id), valor = cc ? precoDesem(cc.R) : 0;
      let n = db.crmOps.find(x => x && x.quoteId === q.id && x.clienteCotId === c.id);
      if (!n) { n = db.crmOps.find(x => x && x.quoteId === q.id && !x.clienteCotId); if (n) { n.clienteCotId = c.id; n.valor = valor; } }
      if (!n) {
        const crm = clienteDoCrm(db, c.nome);
        n = { _id: 'cot-' + q.id + '-' + c.id, clienteId: crm ? crm._id : '', clienteNome: c.nome || '', titulo: [c.opNum, c.mercadoria || c.nome].filter(Boolean).join(' · ') || 'Cotação', valor, origem: '', tipoPedido: 'direta', resp: q.criadoPor || o.por || '', obs: '', fase: 'cotacao', etapa: 'Cotando', criadoEm: t, atualizadoEm: t, faseEm: t, por: o.por || '', vistoEm: null, quoteId: q.id, clienteCotId: c.id, pedidoId: '',
          atividades: [{ _id: W.novoId(), tipo: 'Etapa', texto: 'Negócio criado pela cotação', por: o.por || '', em: t, auto: true }] };
        db.crmOps.unshift(n); criados++;
      } else { const crm = clienteDoCrm(db, c.nome); n.clienteNome = c.nome || n.clienteNome; if (crm && !n.clienteId) n.clienteId = crm._id; }
      if (valor) n.valor = valor;
      const op = (db.ops || []).find(x => x && x.quoteId === q.id && (x.clienteCotId || x.quoteClienteId) === c.id);
      if (W.negocioAberto(n)) {
        if (c.status === 'ok' && op) { W.moverNegocio(n, 'ganho', o.por, t, { motivo: 'operação ' + op.id + ' criada da cotação' }); n.opId = op.id; }
        else if (c.status === 'ok' && ordem.indexOf(W.faseDe(n)) < ordem.indexOf('proposta')) W.moverNegocio(n, 'proposta', o.por, t, { motivo: 'cliente aprovado na cotação' });
      }
      out.push(n);
    });
    (q.clientesDesistentes || []).forEach(c => { const n = db.crmOps.find(x => x && x.quoteId === q.id && x.clienteCotId === c.id); if (n && W.negocioAberto(n)) { n.motivoPerda = 'Desistiu do contêiner'; W.moverNegocio(n, 'perdido', o.por, t, { motivo: 'Desistiu do contêiner' }); } else if (n && W.faseDe(n) === 'ganho') { n.motivoPerda = 'Desistiu do contêiner'; W.moverNegocio(n, 'perdido', o.por, t, { motivo: 'Desistiu do contêiner' }); } });
    return { negocios: out, negocio: out[0] || null, criado: criados > 0 };
  }
  function negocioDaCotacao(db, q, opts) {
    const o = opts || {}, t = o.agora || new Date().toISOString();
    if (!q || !q.id) return { negocio: null, criado: false };
    if (ehMultiCliente(q) || (q.clientesDesistentes || []).length) { const r = negociosPorCliente(db, q, opts); if (ehMultiCliente(q)) return r; }
    if (!Array.isArray(db.crmOps)) db.crmOps = [];
    const f = camposDe(q), preco = +o.preco || 0;
    let n = db.crmOps.find(x => x && x.quoteId === q.id), criado = false;
    if (!n) {
      const c = clienteDoCrm(db, f.cliente);
      n = { _id: 'cot-' + q.id, clienteId: c ? c._id : '', clienteNome: f.cliente || '', titulo: [f.opNum, f.mercadoria || f.cliente].filter(Boolean).join(' · ') || 'Cotação',
        valor: preco, origem: '', tipoPedido: 'direta', resp: q.criadoPor || o.por || '', obs: '', fase: 'cotacao', etapa: 'Cotando', criadoEm: t, atualizadoEm: t, faseEm: t,
        por: o.por || '', vistoEm: null, quoteId: q.id, pedidoId: '',
        atividades: [{ _id: W.novoId(), tipo: 'Etapa', texto: 'Negócio criado pela cotação aprovada' + (q.aprovadoPor ? ' por ' + q.aprovadoPor : ''), por: o.por || '', em: t, auto: true }] };
      db.crmOps.unshift(n); criado = true;
    }
    if (!(+n.valor) && preco) n.valor = preco;
    const op = (db.ops || []).find(x => x && x.quoteId === q.id), ordem = W.CRM_FASES.map(x => x.k);
    if (W.negocioAberto(n)) {
      if (op) { W.moverNegocio(n, 'ganho', o.por, t, { motivo: 'operação ' + op.id + ' criada da cotação' }); n.opId = op.id; }
      else if (ordem.indexOf(W.faseDe(n)) < ordem.indexOf('proposta')) W.moverNegocio(n, 'proposta', o.por, t, { motivo: 'cotação aprovada' });
    }
    return { negocio: n, criado };
  }
  /* ==== Taxas do dólar a partir da PTAX de compra do Banco Central ====
     Regra WindGate: despesas/FOB = PTAX compra + 1%; frete = taxa de despesas + 2% (o mesmo
     fator 1,02 da triangular). Quatro casas, como o Banco Central publica. */
  const SPREAD_DESP = 0.01, FATOR_FRETE = 1.02;
  function taxasDaPtax(compra) {
    const c = +compra; if (!(c > 0)) return null;
    const txDesp = +(c * (1 + SPREAD_DESP)).toFixed(4);
    return { txDesp, txFrete: +(txDesp * FATOR_FRETE).toFixed(4) };
  }
  /** Cotações aprovadas que ainda não passaram pelo funil (aprovadas antes desta regra ou no sistema antigo).
      Marca `funilEm` no índice: negócio excluído depois não volta. Devolve quantas entraram. */
  function funilDasCotacoes(db, opts) {
    const o = opts || {}, t = o.agora || new Date().toISOString(); let n = 0;
    (db.qindex || []).forEach(e => {
      const q = e && e.status === 'ok' && !e.funilEm && (db.quotes || {})[e.id];
      if (!q || q.status !== 'ok') return;
      negocioDaCotacao(db, Object.assign({ id: e.id }, q), { preco: e.preco, por: o.por, agora: t });
      e.funilEm = t; n++;
    });
    return n;
  }

  /* ==== Proposta: blocos e rateio por item (mesmos do sistema atual) ==== */
  const PROPOSTA_BLOCOS = [
    { k: 'escopo', l: 'Escopo da operação', d: 'Parágrafo de abertura com mercadoria, origem e modalidade.' },
    { k: 'itens', l: 'Relação de itens e investimento total', d: 'Tabela de itens com preço unitário e a faixa do total.' },
    { k: 'fotos', l: 'Fotos do produto', d: 'Página com as fotos anexadas à cotação.' },
    { k: 'verde', l: 'Cobertura total WindGate', d: 'Caixa verde: tudo contemplado, sem custo adicional.' },
    { k: 'amarelo', l: 'Validade e câmbio', d: 'Caixa amarela: prazo de validade e regra cambial.' },
    { k: 'etapas', l: 'Etapas da operação', d: 'Do contrato à entrega, numeradas.' },
    { k: 'cronograma', l: 'Cronograma de desembolso', d: 'As 3 parcelas e o que cada uma libera.' },
    { k: 'perks', l: 'Por que vale mais (diferenciais)', d: 'Página de argumentos comerciais.' },
    { k: 'cta', l: 'Página de contato', d: '"Vamos começar?" com responsável, telefone e e-mail.' },
    { k: 'banco', l: 'Dados bancários para pagamento', d: 'Titular, banco, agência, conta, PIX e contato. Fora por padrão.', pad: false }
  ];
  const PROPOSTA_CUSTOS = [
    { k: 'cFrete', l: 'Frete internacional', v: R => R.comp.freteInt },
    { k: 'cTerrestre', l: 'Transporte terrestre', v: R => R.comp.terrestre }, { k: 'cSeguro', l: 'Seguro internacional', v: R => R.comp.seguro },
    { k: 'cImpostos', l: 'Impostos de nacionalização', v: R => R.impostos, sub: 'II, IPI, PIS, COFINS e ICMS de importação' },
    { k: 'cPorto', l: 'Despesas portuárias e de nacionalização', v: R => R.comp.portuarias, sub: 'capatazia, Siscomex, AFRMM e despesas do processo' },
    { k: 'cHonor', l: 'Honorários e despachante', v: R => R.comp.honorarios }
  ];
  const propostaBlocosPadrao = () => Object.assign(Object.fromEntries(PROPOSTA_BLOCOS.map(b => [b.k, b.pad !== false])), Object.fromEntries(PROPOSTA_CUSTOS.map(b => [b.k, false])), { difal: true });
  function propostaBlocos(q) {
    const salvos = (q && q.blocos) || {}, out = propostaBlocosPadrao();
    Object.keys(out).forEach(k => { if (salvos[k] === true || salvos[k] === false) out[k] = salvos[k]; });
    return out;
  }
  /** Item com preço final fixo (it.pf, por unidade) fica como está. Só o resto do total é rateado pelo FOB. */
  function propostaItens(q, R, base) {
    const f = camposDe(q), txD = N(f, 'txDesp'), its = (q.items || []), fixo = it => +it.pf > 0;
    const tot = its.filter(it => !fixo(it)).map(it => it.q * it.u * txD).reduce((s, v) => s + v, 0) || 1;
    const fixos = its.filter(fixo).reduce((s, it) => s + (+it.pf) * it.q, 0);
    const preco = (base != null ? base : (R.preco || 0)) - fixos;
    let acc = 0, ultimo = -1;
    const lista = its.filter(it => it.d || it.q);
    lista.forEach((it, i) => { if (!fixo(it)) ultimo = i; });
    return lista.map((it, i) => {
      if (fixo(it)) { const tf = +((+it.pf) * it.q).toFixed(2); return { d: it.d || 'Item ' + (i + 1), ncm: it.ncm, q: it.q, total: tf, unit: +it.pf }; }
      const share = (it.q * it.u * txD) / tot; const t = +(preco * share).toFixed(2); acc += t; return { d: it.d || 'Item ' + (i + 1), ncm: it.ncm, q: it.q, total: t, unit: it.q > 0 ? t / it.q : t };
    }).map((x, i) => { if (i === ultimo) { x.total = +(preco - (acc - x.total)).toFixed(2); x.unit = x.q > 0 ? x.total / x.q : x.total; } return x; });
  }
  /**
   * Tudo o que o cliente vê na página da proposta. Só valores ao cliente: é a lista de campos que sai daqui,
   * não a cotação. Triangular: o DIFAL é da JeT (o contrato o reembolsa na 3ª parcela; a página do link mostra só o
   * preço cheio). Direta: o cliente paga o DIFAL à SEFAZ do destino (pagaCliente) e ele aparece à parte, fora do investimento.
   */
  function resumoProposta(q, R, dataBase) {
    const f = camposDe(q), tri = V(f, 'tipoOp') === 'triangular' && !!R.tri, difal = tri ? +(R.tri.difal || 0) : Math.max(0, +(R.st || 0));
    const investimento = (R.preco || 0) - difal, uf = String(f.ufDestino || '').trim().toUpperCase();
    const desconto = parseFloat(String(f.descontoProposta || '').replace(',', '.')) || 0;
    const base = String(dataBase || W.hojeISO()).slice(0, 10);
    return { cliente: V(f, 'cliente'), mercadoria: V(f, 'mercadoria') || 'mercadoria importada', incoterm: V(f, 'incoterm') || 'da operação', destino: V(f, 'destino'), validade: V(f, 'validade') || '7', prazo: String(f.prazoProposta || '').trim() || '90 a 100',
      itens: propostaItens(q, R, investimento + desconto).map(i => ({ d: i.d, q: i.q, unit: i.unit, total: i.total })), desconto, investimento, difal, pagaCliente: !tri && difal > 0, sefaz: uf ? 'SEFAZ-' + uf : 'SEFAZ do estado de destino', total: investimento + difal,
      parcelas: (() => { const ps = parcelasDe(q), venc = vencimentosDasParcelas(ps, base), propria = temListaPropria(q), iCheg = Math.max(0, ps.findIndex(p => p.vinculo === 'chegada')), soma = ps.reduce((a, p) => a + p.valor, 0);
        return ps.map((p, i) => Object.assign({ n: i + 1, valor: p.valor, previsao: venc[i] }, propria ? { nome: p.nome, gatilho: p.gatilho, prazo: prazoDaParcela(p), pct: soma > 0 ? p.valor / soma * 100 : 0, reajuste: p.reajuste, reajusteObs: p.reajusteObs, propria: true } : {}, i === iCheg ? { chegada: true } : {})); })() };
  }
  /** Preços fixos não podem passar do total nem deixar sobra sem item para receber. */
  function conferirPrecosFixos(q, base) {
    const its = (q.items || []).filter(it => it && (it.d || it.q)), fixos = its.filter(it => +it.pf > 0);
    if (!fixos.length) return '';
    const soma = fixos.reduce((s, it) => s + (+it.pf) * it.q, 0);
    if (soma > base + 0.005) return 'Os preços fixos dos itens passam do total da proposta.';
    if (fixos.length === its.length && Math.abs(soma - base) > 0.01) return 'Todos os itens têm preço fixo, e a soma deles não dá o total da proposta.';
    return '';
  }

  const STATUS_COTA = { draft: ['rascunho', 'info'], wait: ['aguardando o Samir', 'warn'], ok: ['aprovada', 'ok'] };

  return { recalcularMargem5291, recalcularAprovadas5291, diferencaPisCofins, diferencasPisCofins, aplicarRegraPisCofins, pisCofinsLegadoDe, ICMS_INTERNO, SEM_DIFAL, DEFAULT_EXPS, CAMPOS, PADRAO, ITEM_PADRAO, camposDe, calcular, triCalcular, TRI_PADRAO, TRI_FONTES,
    clienteDoCrm, resumoProposta, conferirPrecosFixos, precoDesem, desemOuts, desemSugerir, desemErros, desemAvisos, definirParcelasCliente, cotacaoSozinho, MAX_PARCELAS, VINCULOS, NOMES_ETAPA, parcelasDe, definirParcelas, saidasPorParcela, coberturaDesembolso, modoCobertura, mudarCobertura, sugerirParcelas, vencimentosDasParcelas, prazoDaParcela, temListaPropria, aliquotasNCM, registroNCM, NCM_TABELA, snapshot, inferirModoMargem, parcelasComEta, entradaIndice, prepararGravacao,
    separarDifal, enviarClientes, devolverCliente, statusDaCotacao, pendenciasRateio, aprovarCliente, revisarAprovacoes, criarOperacoesDaMulti, operacoesParecidas, criarOperacaoDoCliente, linhasDoCliente, sozinhoNoConteiner, simularDesistencia, desistirCliente, codigoDaMae, classesDaChegada, operacaoDaCotacao, negocioDaCotacao, funilDasCotacoes, taxasDaPtax, GRUPOS_RATEIO, REGRAS_RATEIO, RATEIO_PADRAO, multiClienteLigado, adicionarCliente, removerCliente, resumirClientes, clientesDe, ehMultiCliente, itensDoCliente, regraEfetiva, conferirClientes, cotacaoDoCliente, calcularPorCliente, CRONO_OP, PROPOSTA_BLOCOS, PROPOSTA_CUSTOS, propostaBlocosPadrao, propostaBlocos, propostaItens, STATUS_COTA };
});
