const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const uploadMiddleware = require('./middlewares/upload.middleware');
const cotacoesRoutes = require('./routes/cotacoes.routes');
const { criarTarefaOperacao, listarOperacoes } = require('./integrations/clickup.service');
const { uploadParaGoogleDrive } = require('./integrations/drive.service');
const { uploadParaSupabase, deletarDoSupabase, listarArquivos, storageAtivo, discoPermitido, listarObjetos, existeNoStorage, tipoDaChave } = require('./integrations/supabase.service');

const app = express();

// Middlewares Globais
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Servir arquivos de upload local estaticamente
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

/* O endereço principal abre o Hub 2.0. O sistema anterior continua inteiro em
   /antigo, lendo e gravando o mesmo banco, como reserva. Link antigo com
   ?aba=<aba> cai na tela equivalente do Hub. */
const ABA_PARA_HUB = { painel: 'ops', cotacoes: 'cotacoes', frete: 'frete', agenda: 'agenda', gestao: 'gestao', ponto: 'ponto', org: 'equipe', config: 'config',
  crm: 'crm', parceiros: 'crm', sourcing: 'sourcing', fin: 'fin', checklist: 'docs', mapa: 'mapa' };
app.get(['/', '/index.html'], (req, res) => {
  const tela = ABA_PARA_HUB[String((req.query && req.query.aba) || '')];
  res.redirect(302, '/hub/' + (tela ? '#' + tela : ''));
});
app.get(['/antigo', '/antigo/'], (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Servir o Front-End HTML estaticamente se colocado na pasta public.
// O sistema inteiro é um único index.html, então o HTML nunca pode vir de cache:
// senão uma aba aberta continua rodando a versão antiga depois de uma atualização.
app.use(express.static(path.join(__dirname, '../public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
  }
}));

const fs = require('fs');
// Permite apontar o banco central para outro arquivo (usado pelos testes, para que
// a suíte nunca sobrescreva o banco real em data/db.json).
const DB_FILE_PATH = process.env.WINDGATE_DB_FILE
  ? path.resolve(process.env.WINDGATE_DB_FILE)
  : path.join(__dirname, '../data/db.json');

if (!fs.existsSync(path.dirname(DB_FILE_PATH))) {
  fs.mkdirSync(path.dirname(DB_FILE_PATH), { recursive: true });
}

const { buscarNCM, pesquisarNCMs } = require('./services/ncm.service');
const { mesclarDB } = require('./services/db-merge.service');
const { normalizarStatus } = require('./services/op-status.service');
const tarefasAuto = require('../public/hub/js/tarefas-auto.js');
/* Tarefas automáticas por etapa: compara o banco antes e depois de cada gravação. Nunca derruba a gravação. */
function dispararTarefas(antes, depois, origem) {
  try {
    /* Prazo da etapa pela operação: mudança de ETA, transit time ou prazo de produção vai para a linha do tempo. */
    const novosPrazos = require('../public/hub/js/regras.js').mudancasDePrazo(antes, depois, new Date().toISOString());
    if (novosPrazos.length) depois.opStatusHist = (depois.opStatusHist || []).concat(novosPrazos);
    const r = tarefasAuto.aoGravar(antes, depois, { agora: new Date().toISOString() });
    if (r.criadas.length || r.g4.length || r.concluidas) console.log(`🗓  Tarefas automáticas (${origem}): ${r.criadas.length} criada(s), ${r.g4.length} ajuste(s) de ETA, ${r.concluidas || 0} concluída(s) pelo marco.`);
  } catch (e) { console.warn('⚠️ Tarefas automáticas:', e.message); }
}
const { consultarTratamento } = require('./integrations/siscomex.service');
const aliquotas = require('./services/aliquotas.service');
const dbStore = require('./services/db-store.service');
const historico = require('./services/historico.service');
const auth = require('./services/auth.service');
const pontoStore = require('./services/ponto-store.service');

// O banco é carregado de forma assíncrona (vem do Supabase Storage). As rotas
// esperam essa carga terminar para não responderem "vazio" durante o boot —
// responder null aqui faria o navegador achar que o banco foi zerado.
let memoryDB = null;
const bancoPronto = dbStore.carregar(DB_FILE_PATH)
  .then(db => { memoryDB = db; })
  .catch(err => { console.warn('⚠️ Falha ao carregar o banco central:', err.message); });

// Rotas da API REST
app.use('/api/cotacoes', cotacoesRoutes);

// Rotas do Banco Central Sincronizado (Multi-usuário)
const acesso = require('./services/acesso.service');
app.get('/api/db', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto;
  // Perfil restrito (contador) recebe só o que é dele: o filtro é aqui, não na tela.
  return res.json({ success: true, db: memoryDB ? acesso.paraLeitura(memoryDB, req.usuario && req.usuario.k) : null });
});

app.post('/api/db', auth.exigirTokenSeAtiva, async (req, res) => {
  try {
    await bancoPronto;
    let newDB = req.body;
    if (newDB && typeof newDB === 'object' && memoryDB) newDB = acesso.paraGravacao(memoryDB, newDB, req.usuario && req.usuario.k);
    if (!newDB || typeof newDB !== 'object') {
      return res.status(400).json({ success: false, message: 'Dados de banco de dados inválidos.' });
    }

    /* Hub 2.0 · Fase 0 — se o banco da nuvem não carregou no boot (falha de
       rede, Storage fora), NÃO aceitar a cópia de um navegador como se fosse o
       banco inteiro: ela pode estar velha ou incompleta e sobrescreveria o
       banco bom na nuvem. Tenta carregar de novo antes de mesclar. */
    if (!memoryDB && dbStore.remotaAtiva()) {
      const recarregado = await dbStore.carregar(DB_FILE_PATH);
      if (recarregado) memoryDB = recarregado;
      else if (process.env.WINDGATE_PERMITIR_BANCO_NOVO !== '1') {
        return res.status(503).json({ success: false,
          message: 'Banco central indisponível no momento. Nada foi gravado — tente de novo em instantes.' });
      }
    }

    /* Toda exclusão é reversível: antes de aplicar uma exclusão nova, guarda
       uma fotografia do banco como estava. */
    const exclusoes = historico.exclusoesNovas(memoryDB, newDB);
    if (exclusoes.length && memoryDB) {
      await dbStore.fotografar(memoryDB, [historico.caminhoExclusao(new Date())]);
      console.log(`🗂  ${exclusoes.length} exclusão(ões) nova(s) — fotografia do banco guardada antes.`);
    }
    // Guarda a versão anterior antes de sobrescrever — o banco central é a única
    // cópia das operações, então uma gravação ruim não pode ser irreversível.
    if (fs.existsSync(DB_FILE_PATH)) {
      try {
        fs.copyFileSync(DB_FILE_PATH, DB_FILE_PATH + '.bak');
      } catch (e) {}
    }

    // Carimba a data da etapa e o histórico do que chegou sem eles, e recusa
    // data impossível. Roda antes da mesclagem, com o banco anterior à vista —
    // é a comparação com ele que revela que a etapa mudou.
    const st = normalizarStatus(memoryDB, newDB);
    if (st.carimbadas || st.historico || st.corrigidas.length) {
      console.log(`↻ etapas: ${st.carimbadas} data(s) carimbada(s), ${st.historico} linha(s) de histórico, ${st.corrigidas.length} corrigida(s)`);
      st.corrigidas.forEach(c => console.warn(`   ⚠ ${c.op}: ${c.motivo} (${c.de} → ${c.para})`));
    }

    // Mescla em vez de substituir: sem isso, quem salva por último apaga os
    // registros que os outros usuários criaram desde a última sincronização.
    const antesDaGravacao = memoryDB;
    memoryDB = mesclarDB(memoryDB, newDB);
    if (antesDaGravacao) dispararTarefas(antesDaGravacao, memoryDB, 'gravação');
    // A fotografia de rotina acontece dentro do `salvar`: assim ela cobre todo
    // caminho de gravação, e não só esta rota.
    const persistencia = await dbStore.salvar(memoryDB, DB_FILE_PATH);
    res.json({
      success: true,
      message: 'Banco central sincronizado com sucesso!',
      persistidoNaNuvem: persistencia.remoto,
      historico: dbStore.estadoHistorico().ok
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});


/* ============================================================
   AUTENTICAÇÃO E PONTO
   ============================================================ */

if (!auth.authAtiva()) {
  console.warn('⚠️ WINDGATE_DB_SECRET ausente — autenticação DESLIGADA. As rotas seguem abertas, como já estavam.');
} else {
  console.log(`🔐 Autenticação ativa · diretoria do ponto: ${auth.DIRETORIA.join(', ')}`);
}

/* O PIN passa a ser conferido aqui, não no navegador. */
app.post('/api/auth/login', async (req, res) => {
  await bancoPronto;
  const { usuario, pin } = req.body || {};
  if (!auth.authAtiva()) {
    return res.json({ success: true, token: null, semAuth: true,
      message: 'Autenticação desligada no servidor (sem WINDGATE_DB_SECRET).' });
  }
  if (!auth.pinConfere(memoryDB, usuario, pin)) {
    // Mesma resposta para usuário inexistente e PIN errado: dizer qual dos
    // dois falhou entrega a lista de usuários a quem tenta adivinhar.
    return res.status(401).json({ success: false, message: 'Usuário ou PIN incorreto.' });
  }
  const u = (memoryDB.users || {})[usuario] || {};
  res.json({
    success: true,
    token: auth.emitirToken(usuario),
    usuario,
    nome: u.nome || usuario,
    ehDiretoria: auth.ehDiretoria(usuario),
    validadeHoras: auth.temSessaoLonga(usuario) ? auth.DIAS_SESSAO_LONGA * 24 : auth.HORAS_VALIDADE,
    sessaoLonga: auth.temSessaoLonga(usuario)
  });
});

/* Lista para a TELA DE LOGIN: só chave, nome, papel e cor. Sem PIN e sem
   mais nada — é o mínimo para desenhar os cartões de usuário antes de haver
   sessão, e por isso pode ficar aberta. */
app.get('/api/auth/usuarios', async (req, res) => {
  await bancoPronto;
  const us = (memoryDB && memoryDB.users) || {};
  res.json({ success: true, usuarios: Object.entries(us).map(([k, u]) => ({
    key: k, nome: (u && u.nome) || k, papel: (u && u.papel) || '', cor: (u && u.cor) || '#2563EB'
  })) });
});

/* Troca de PIN. O PIN não viaja mais no banco (nem na leitura nem na gravação
   pelo /api/db): muda só por aqui. A própria pessoa troca o seu; quem
   administra acessos (Samir ou quem tem Configurações) troca o de qualquer um. */
app.post('/api/usuarios/:chave/pin', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto;
  const alvo = req.params.chave, quem = req.usuario && req.usuario.k, pin = String((req.body || {}).pin || '').trim();
  const u = memoryDB && memoryDB.users && memoryDB.users[alvo];
  if (!u) return res.status(404).json({ success: false, message: 'Pessoa não encontrada.' });
  if (quem !== '(sem-auth)' && quem !== alvo && !acesso.podeGerirPins(memoryDB, quem)) return res.status(403).json({ success: false, message: 'Só a própria pessoa ou quem administra os acessos troca o PIN.' });
  if (!/^\d{4,8}$/.test(pin)) return res.status(400).json({ success: false, message: 'O PIN precisa ter de 4 a 8 números.' });
  await gravarParcial({ users: { [alvo]: Object.assign({}, u, { pin }) } });
  console.log(`🔑 PIN de ${alvo} trocado por ${quem}.`);   // registra quem trocou, nunca o PIN
  res.json({ success: true });
});

/* Diz ao navegador se a sessão ainda vale, sem devolver dado nenhum. */
app.get('/api/auth/sessao', auth.exigirTokenSeAtiva, (req, res) => {
  res.json({ success: true, usuario: req.usuario.k, ehDiretoria: auth.ehDiretoria(req.usuario.k) });
});

/* ---------- PONTO ---------- */

const PONTO_TIPOS = ['entrada', 'almoco', 'volta', 'saida', 'outro', 'ajuste'];
const PONTO_JANELA_MS = 60 * 1000;   // clique duplicado

/* Bater ponto. O usuário vem do TOKEN — mandar outro no corpo não adianta. */
/* Home office do mês: dia com entrada fora do raio do escritório. Ao atingir o
   limite da pessoa (padrão Matheus 6, Ívina 4; editável no RH), o Samir e o RH
   recebem um recado de prioridade alta na Torre. Avisa uma vez por mês. */
const LIMITES_HO = { matheus: 6, ivina: 4 };
function homeOfficeDoMes(registros, usuario, mes) {
  return new Set(registros.filter(r => r.usuario === usuario && r.tipo === 'entrada' && r.dentroDoRaio === false && String(r.data).slice(0, 7) === mes).map(r => r.data)).size;
}
async function avisarLimiteHomeOffice(dados, reg) {
  if (reg.tipo !== 'entrada' || reg.dentroDoRaio !== false || !memoryDB) return;
  const limites = Object.assign({}, LIMITES_HO, ((memoryDB.hubPainel || {})._rh || {}).limitesHO);
  const lim = +limites[reg.usuario]; if (!lim) return;
  const mes = reg.data.slice(0, 7), n = homeOfficeDoMes(dados.registros, reg.usuario, mes);
  if (n < lim) return;
  const id = `ho-${reg.usuario}-${mes}`;
  if ((memoryDB.hubRecados || []).some(r => r && r._id === id)) return;
  const nome = ((memoryDB.users || {})[reg.usuario] || {}).nome || reg.usuario;
  const texto = `${nome.split(' ')[0]} atingiu ${n} de ${lim} dias de home office em ${mes.split('-').reverse().join('/')}.`;
  await gravarParcial({ hubRecados: ['samir', 'oneide'].map(p => ({ _id: id + '-' + p, texto, para: p, prio: 'alta', por: 'Sistema · Ponto', em: new Date().toISOString(), feito: {} })).concat([{ _id: id, texto, para: 'ninguem', em: new Date().toISOString(), feito: {} }]) });
}

app.post('/api/ponto', auth.exigirToken, async (req, res) => {
  try {
    const dados = await pontoStore.carregar();
    const quem = req.usuario.k;
    const b = req.body || {};
    const tipo = PONTO_TIPOS.includes(b.tipo) ? b.tipo : 'outro';
    const t = pontoStore.agoraSP();

    /* Clique duplicado barrado aqui, não no botão: botão é contornável, e dois
       registros iguais em segundos sujam o relatório sem informar nada. */
    const ultimo = dados.registros.filter(r => r.usuario === quem && r.tipo === tipo).pop();
    if (ultimo && (Date.now() - new Date(ultimo.em).getTime()) < PONTO_JANELA_MS) {
      return res.status(409).json({ success: false, duplicado: true,
        message: `Você já registrou "${tipo}" há menos de 1 minuto.`, hora: ultimo.hora });
    }

    const temLocal = typeof b.lat === 'number' && typeof b.lon === 'number' && isFinite(b.lat) && isFinite(b.lon);
    const cfg = dados.config || {};
    let dentroDoRaio = null, distancia = null;
    if (temLocal && typeof cfg.lat === 'number' && typeof cfg.lon === 'number' && cfg.raio > 0) {
      distancia = pontoStore.distanciaMetros(b.lat, b.lon, cfg.lat, cfg.lon);
      dentroDoRaio = distancia <= cfg.raio;
    }

    const reg = {
      id: require('crypto').randomUUID(),
      usuario: quem,
      tipo,
      em: t.em, data: t.data, hora: t.hora, horaCompleta: t.horaCompleta,
      lat: temLocal ? b.lat : null,
      lon: temLocal ? b.lon : null,
      precisao: temLocal && isFinite(b.precisao) ? Math.round(b.precisao) : null,
      semLocalizacao: !temLocal,
      motivoSemLocal: temLocal ? '' : String(b.motivoSemLocal || '').slice(0, 200),
      dentroDoRaio, distancia,
      ip: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(),
      userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
      // Só o ajuste carrega justificativa; os demais nascem do clique.
      justificativa: tipo === 'ajuste' ? String(b.justificativa || '').slice(0, 500) : '',
      /* Parte 4C: "Estou em home office" na janela do dia; ajuste de dia incompleto aponta o dia (refData). */
      homeOffice: tipo === 'entrada' && b.homeOffice === true,
      refData: tipo === 'ajuste' && /^\d{4}-\d{2}-\d{2}$/.test(String(b.refData || '')) ? String(b.refData) : ''
    };
    if (tipo === 'ajuste' && !reg.justificativa) {
      return res.status(400).json({ success: false, message: 'Ajuste exige justificativa.' });
    }

    dados.registros.push(reg);
    await pontoStore.salvar(dados);
    avisarLimiteHomeOffice(dados, reg).catch(e => console.warn('⚠️ Aviso de home office:', e.message));

    /* A resposta devolve SÓ a confirmação do horário. Quem não é diretoria não
       recebe localização nem histórico — nem o próprio. */
    res.json({ success: true, hora: reg.hora, data: reg.data, tipo: reg.tipo,
               semLocalizacao: reg.semLocalizacao });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/* Estado do botão: só o tipo do último registro de hoje. Sem horário, sem
   localização, sem histórico — o bastante para o botão saber o que oferecer. */
app.get('/api/ponto/meu-estado', auth.exigirToken, async (req, res) => {
  const dados = await pontoStore.carregar();
  const hoje = pontoStore.agoraSP().data;
  const meus = dados.registros.filter(r => r.usuario === req.usuario.k && r.data === hoje);
  const ultimo = meus.filter(r => !['outro', 'ajuste'].includes(r.tipo)).pop() || meus[meus.length - 1];
  /* Parte 4C: os horários do dia (só os da própria pessoa), o home office do mês e o dia anterior sem saída. */
  const ER = require('../public/hub/js/equipe-regras.js');
  const limites = Object.assign({}, LIMITES_HO, (((memoryDB || {}).hubPainel || {})._rh || {}).limitesHO);
  res.json({
    success: true,
    hoje,
    ultimoTipo: ultimo ? ultimo.tipo : null,
    ultimaHora: ultimo ? ultimo.hora : null,
    horas: ER.horasDoDia(dados.registros, req.usuario.k, hoje),
    homeOffice: { usados: homeOfficeDoMes(dados.registros, req.usuario.k, hoje.slice(0, 7)), limite: +limites[req.usuario.k] || null },
    incompleto: ER.diaIncompleto(dados.registros, req.usuario.k, hoje),
    quantidadeHoje: meus.length,
    cienciaEm: (dados.ciencias || {})[req.usuario.k] || null,
    ehDiretoria: auth.ehDiretoria(req.usuario.k)
  });
});

/* Aceite do aviso de privacidade, com data e hora do servidor. */
app.post('/api/ponto/ciencia', auth.exigirToken, async (req, res) => {
  const dados = await pontoStore.carregar();
  dados.ciencias = dados.ciencias || {};
  if (!dados.ciencias[req.usuario.k]) {
    dados.ciencias[req.usuario.k] = pontoStore.agoraSP().em;
    await pontoStore.salvar(dados);
  }
  res.json({ success: true, em: dados.ciencias[req.usuario.k] });
});

/* Ponto da equipe hoje (Torre do Samir e do Davi): só a hora da entrada e o local de cada um, sem coordenadas. */
const podePontoEquipe = k => auth.ehDiretoria(k) || acesso.perfil(memoryDB, k) === 'operacoes';
function equipeDoPonto() {
  return Object.keys((memoryDB || {}).users || {}).filter(k => { const p = acesso.perfil(memoryDB, k); return p && !['diretoria', 'contador'].includes(p) && !((memoryDB.users[k] || {}).inativo); });
}
app.get('/api/ponto/equipe-hoje', auth.exigirToken, async (req, res) => {
  if (!podePontoEquipe(req.usuario.k)) return res.status(403).json({ success: false, message: 'Só Samir e Davi.' });
  const dados = await pontoStore.carregar(), hoje = pontoStore.agoraSP().data;
  res.json({ success: true, hoje, equipe: require('../public/hub/js/equipe-regras.js').pontoEquipeHoje(dados.registros, equipeDoPonto(), hoje) });
});
/* 09:30 (São Paulo, dia útil): quem não bateu a entrada vira recado para o Samir e o Davi. Uma vez por dia. */
async function alertaPonto930(agora) {
  if (!memoryDB) return null;
  const t = pontoStore.agoraSP(agora), ER = require('../public/hub/js/equipe-regras.js');
  if (!ER.diaUtilPonto(t.data) || String(t.hora) < '09:30') return null;
  const id = 'ponto930-' + t.data;
  if ((memoryDB.hubRecados || []).some(r => r && String(r._id).startsWith(id))) return null;
  const dados = await pontoStore.carregar(), eq = ER.pontoEquipeHoje(dados.registros, equipeDoPonto(), t.data);
  const sem = Object.keys(eq).filter(k => !eq[k].entrada).map(k => ((memoryDB.users[k] || {}).nome || k).split(' ')[0]);
  if (!sem.length) return [];
  const texto = `Sem ponto de entrada às 09:30: ${sem.join(', ')}.`;
  await gravarParcial({ hubRecados: ['samir', 'davi'].map(p => ({ _id: id + '-' + p, texto, para: p, prio: 'alta', ate: t.data, por: 'Sistema · Ponto', em: new Date().toISOString(), feito: {} })) });
  return sem;
}
setInterval(() => alertaPonto930().catch(e => console.warn('⚠️ Ponto 09:30:', e.message)), 5 * 60 * 1000).unref();

/* ---------- daqui para baixo, SÓ a diretoria ---------- */

/* RH (Oneide) acompanha o ponto da equipe junto com a diretoria; só a diretoria muda a configuração. */
const exigirDiretoriaOuRH = (req, res, next) => (req.usuario && acesso.perfil(memoryDB, req.usuario.k) === 'rh') ? next() : auth.exigirDiretoria(req, res, next);
app.get('/api/ponto', auth.exigirToken, exigirDiretoriaOuRH, async (req, res) => {
  const dados = await pontoStore.carregar();
  const { de, ate, usuario } = req.query || {};
  const lista = dados.registros.filter(r =>
    (!de || r.data >= de) && (!ate || r.data <= ate) && (!usuario || r.usuario === usuario));
  res.json({ success: true, registros: lista, config: dados.config || {}, total: lista.length });
});

/* Resumo por pessoa e por dia: primeira entrada, última saída e horas. */
app.get('/api/ponto/resumo', auth.exigirToken, exigirDiretoriaOuRH, async (req, res) => {
  const dados = await pontoStore.carregar();
  const { de, ate, usuario } = req.query || {};
  const lista = dados.registros.filter(r =>
    (!de || r.data >= de) && (!ate || r.data <= ate) && (!usuario || r.usuario === usuario));
  res.json({ success: true, dias: resumirPonto(lista) });
});

app.get('/api/ponto/export.csv', auth.exigirToken, exigirDiretoriaOuRH, async (req, res) => {
  const dados = await pontoStore.carregar();
  const { de, ate, usuario } = req.query || {};
  const lista = dados.registros.filter(r =>
    (!de || r.data >= de) && (!ate || r.data <= ate) && (!usuario || r.usuario === usuario));
  const cab = ['data', 'hora', 'colaborador', 'tipo', 'latitude', 'longitude', 'precisao_m',
               'status_localizacao', 'dentro_do_raio', 'distancia_m', 'ip', 'dispositivo', 'justificativa'];
  const linhas = lista.map(r => [r.data, r.hora, r.usuario, r.tipo,
    r.lat == null ? '' : r.lat, r.lon == null ? '' : r.lon, r.precisao == null ? '' : r.precisao,
    r.semLocalizacao ? 'SEM LOCALIZACAO' : 'com localizacao',
    r.dentroDoRaio == null ? '' : (r.dentroDoRaio ? 'dentro' : 'fora'),
    r.distancia == null ? '' : r.distancia, r.ip, r.userAgent, r.justificativa || '']);
  const csv = [cab, ...linhas]
    .map(l => l.map(c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(';')).join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="ponto_${de || 'inicio'}_${ate || 'hoje'}.csv"`);
  res.send('﻿' + csv);   // BOM: sem ele o Excel abre os acentos errados
});

/* Endereço do escritório e raio, para marcar cada ponto como dentro ou fora. */
app.post('/api/ponto/config', auth.exigirToken, auth.exigirDiretoria, async (req, res) => {
  const dados = await pontoStore.carregar();
  const b = req.body || {};
  dados.config = {
    lat: isFinite(b.lat) ? +b.lat : null,
    lon: isFinite(b.lon) ? +b.lon : null,
    raio: isFinite(b.raio) ? Math.max(10, +b.raio) : 150,
    rotulo: String(b.rotulo || '').slice(0, 120)
  };
  await pontoStore.salvar(dados);
  res.json({ success: true, config: dados.config });
});

/**
 * Horas do dia: soma os pares entrada→saída e desconta almoço→volta.
 * Dia com registro ímpar sai marcado como incompleto em vez de chutar o
 * horário que falta — relatório de jornada não pode inventar hora.
 */
function resumirPonto(registros) {
  const porChave = {};
  registros.forEach(r => {
    const k = r.usuario + '|' + r.data;
    (porChave[k] = porChave[k] || []).push(r);
  });
  return Object.entries(porChave).map(([k, regs]) => {
    const [usuario, data] = k.split('|');
    regs.sort((a, b) => String(a.em).localeCompare(String(b.em)));
    const min = h => { const [a, b] = String(h || '00:00').split(':').map(Number); return a * 60 + b; };
    const entradas = regs.filter(r => r.tipo === 'entrada');
    const saidas = regs.filter(r => r.tipo === 'saida');
    const almocos = regs.filter(r => r.tipo === 'almoco');
    const voltas = regs.filter(r => r.tipo === 'volta');

    let trabalhado = 0, incompleto = false;
    if (entradas.length && saidas.length) {
      trabalhado = min(saidas[saidas.length - 1].hora) - min(entradas[0].hora);
      const nInt = Math.min(almocos.length, voltas.length);
      for (let i = 0; i < nInt; i++) trabalhado -= (min(voltas[i].hora) - min(almocos[i].hora));
      if (almocos.length !== voltas.length) incompleto = true;
    } else incompleto = true;

    return {
      usuario, data,
      primeira: entradas.length ? entradas[0].hora : (regs[0] ? regs[0].hora : null),
      ultima: saidas.length ? saidas[saidas.length - 1].hora : (regs[regs.length - 1] ? regs[regs.length - 1].hora : null),
      minutos: Math.max(trabalhado, 0),
      horas: Math.max(trabalhado, 0) / 60,
      incompleto,
      registros: regs.length,
      semLocalizacao: regs.filter(r => r.semLocalizacao).length,
      precisaoRuim: regs.filter(r => r.precisao != null && r.precisao > 100).length,
      fora: regs.filter(r => r.dentroDoRaio === false).length
    };
  }).sort((a, b) => b.data.localeCompare(a.data) || a.usuario.localeCompare(b.usuario));
}

// Banco de alíquotas oficiais (TEC/Gecex + TIPI/Receita), atualizado a cada 15 dias
app.get('/api/aliquotas/status', async (req, res) => {
  await aliquotas.carregar();
  res.json({ success: true, ...aliquotas.status() });
});

app.post('/api/aliquotas/atualizar', async (req, res) => {
  const r = await aliquotas.atualizar(req.query.force === '1');
  res.status(r.ok ? 200 : 500).json({ success: r.ok, ...r, ...aliquotas.status() });
});

app.get('/api/aliquotas/:ncm', async (req, res) => {
  try {
    const r = await aliquotas.consultar(req.params.ncm);
    if (!r) {
      return res.status(200).json({
        success: false,
        encontrado: false,
        erro: aliquotas.status().carregada
          ? 'NCM não consta na TEC vigente — confira o código.'
          : 'Tabela de alíquotas ainda não carregada no servidor.'
      });
    }
    res.json({ success: true, encontrado: true, ...r });
  } catch (err) {
    res.status(500).json({ success: false, encontrado: false, erro: err.message });
  }
});

// Tratamento tributário da NCM no TTCE (regime e fundamento legal — não traz
// alíquota; serve para avisar quando a alíquota cheia não se aplica).
app.get('/api/ncm/:code/tratamento', async (req, res) => {
  try {
    const r = await consultarTratamento(req.params.code, {
      codigoPais: req.query.pais,
      data: req.query.data
    });
    res.status(200).json(Object.assign({ success: !r.erro }, r));
  } catch (err) {
    res.status(500).json({ success: false, configurado: false, erro: err.message });
  }
});

// Rotas de NCM (Siscomex Classif API Oficial)
app.get('/api/ncm/pesquisa', async (req, res) => {
  try {
    const q = req.query.q || '';
    const resultados = await pesquisarNCMs(q);
    res.json({ success: true, count: resultados.length, data: resultados });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/ncm/:code', async (req, res) => {
  try {
    const code = req.params.code;
    const ncmData = await buscarNCM(code);
    if (!ncmData) {
      return res.status(404).json({ success: false, message: 'NCM não encontrado' });
    }
    res.json({ success: true, data: ncmData });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Rota de Upload de Arquivos / Documentos com integração opcional Google Drive & Supabase Storage
app.post('/api/upload', auth.exigirTokenSeAtiva, uploadMiddleware.single('arquivo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Nenhum arquivo enviado.' });
    }

    const localUrl = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
    let driveResult = null;
    let supabaseResult = null;

    // Tenta fazer upload para o Google Drive se configurado
    try {
      driveResult = await uploadParaGoogleDrive(req.file.path, req.file.originalname, req.file.mimetype);
    } catch (driveErr) {
      console.warn('⚠️ Google Drive desativado ou sem credenciais.');
    }

    // Tenta fazer upload para o Supabase Storage se configurado
    try {
      supabaseResult = await uploadParaSupabase(req.file.path, req.file.originalname, req.file.mimetype);
    } catch (supaErr) {
      console.warn('⚠️ Supabase Storage desativado ou sem credenciais.');
    }

    /* O disco do servidor é apagado a cada publicação. Com o Storage ligado, arquivo que não chegou
       lá é falha: dizer "armazenado" aqui foi como documentos sumiram semanas depois. */
    if (!(supabaseResult && supabaseResult.publicUrl) && !discoPermitido()) {
      fs.unlink(req.file.path, () => {});
      console.error('❌ Upload recusado: o arquivo não foi para o Storage:', req.file.originalname);
      return res.status(502).json({ success: false, message: 'Arquivo não enviado, tente de novo. Se continuar, avise o Davi.' });
    }

    const finalUrl = (supabaseResult && supabaseResult.publicUrl) || localUrl;

    res.status(200).json({
      success: true,
      message: 'Arquivo armazenado com sucesso!',
      localUrl: localUrl,
      supabaseUrl: supabaseResult ? supabaseResult.publicUrl : null,
      finalUrl: finalUrl,
      fileName: req.file.filename,
      originalName: req.file.originalname,
      driveLink: driveResult ? driveResult.webViewLink : null
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Rota para reencontrar no Storage os arquivos que já foram enviados,
// para recompor a aba Documentos sem precisar subir tudo de novo.
/* ---------- Conferência dos links de arquivo ----------
   Uma vez por dia, todo link de arquivo do banco é comparado com o que existe no Storage. O que não abre
   vai para hubPainel._arquivos e aparece na Torre como "Arquivo perdido: reenviar". Nada é apagado nem
   renomeado no banco. A listagem do bucket é o atalho; o que não aparece nela é conferido link por link,
   para que uma listagem vazia (sem permissão) não marque tudo como perdido. */
async function conferirArquivos() {
  await bancoPronto;
  if (!memoryDB) throw new Error('Banco central indisponível.');
  const W = require('../public/hub/js/regras.js');
  const links = W.linksDeArquivo(memoryDB);
  const noStorage = [...new Map(links.map(l => W.caminhoNoStorage(l.link)).filter(Boolean).map(c => [c.bucket + '/' + c.path, c])).values()];
  const lista = await listarObjetos();
  const bucket = process.env.SUPABASE_BUCKET || 'windgate-docs';
  const situacao = new Map();
  const conferir = noStorage.filter(c => !(lista && c.bucket === bucket && lista.has(c.path)));
  for (let i = 0; i < conferir.length; i += 8) {
    await Promise.all(conferir.slice(i, i + 8).map(async c => situacao.set(c.bucket + '/' + c.path, await existeNoStorage(c.path, c.bucket))));
  }
  const existe = (p, b) => (lista && b === bucket && lista.has(p)) ? true : (situacao.has(b + '/' + p) ? (situacao.get(b + '/' + p) === false ? false : undefined) : undefined);
  const quebrados = W.conferirLinks(links, existe).map(l => ({ col: l.col, onde: l.onde, _id: l._id, campo: l.campo, op: l.op, nome: l.nome, link: l.link, motivo: l.motivo }));
  const resumo = { em: new Date().toISOString(), links: links.length, noStorage: noStorage.length, listagem: lista ? lista.size : null,
    semResposta: [...situacao.values()].filter(v => v == null).length, quebrados };
  await gravarParcial({ hubPainel: { _arquivos: resumo } });
  console.log(`🔎 Conferência de arquivos: ${links.length} link(s), ${quebrados.length} quebrado(s)${resumo.semResposta ? `, ${resumo.semResposta} sem resposta` : ''}.`);
  return resumo;
}
/* Lixeira: apaga do Storage o que foi excluído há mais de 90 dias e que nenhum registro usa.
   Roda uma vez por mês. O pedido continua no banco, marcado com apagadoEm. */
async function limparLixeira(hoje) {
  await bancoPronto;
  if (!memoryDB) throw new Error('Banco central indisponível.');
  const W = require('../public/hub/js/regras.js');
  const itens = W.lixeiraParaApagar(memoryDB, hoje || W.hojeISO());
  const feitos = [];
  for (const x of itens) {
    let apagou = false;
    try { apagou = W.caminhoNoStorage(x.link) ? await deletarDoSupabase(x.link) : false; } catch (e) { apagou = false; }
    if (apagou) feitos.push(Object.assign({}, x, { apagadoEm: new Date().toISOString() }));
  }
  const resumo = { em: new Date().toISOString(), candidatos: itens.length, apagados: feitos.length };
  await gravarParcial({ hubLixeiraArquivos: feitos, hubPainel: { _lixeira: resumo } });
  if (itens.length) console.log(`🗑️ Lixeira de arquivos: ${feitos.length} de ${itens.length} apagado(s) do Storage.`);
  return resumo;
}
const lixeiraVencida = () => { const u = (((memoryDB || {}).hubPainel || {})._lixeira || {}).em; return !u || (Date.now() - new Date(u).getTime()) >= 30 * 24 * 60 * 60 * 1000; };
app.post('/api/storage/lixeira/limpar', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!podeOperar(req)) return res.status(403).json({ success: false, message: 'Sem permissão.' });
  try { res.json(Object.assign({ success: true }, await limparLixeira(String((req.body || {}).hoje || '') || undefined))); }
  catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/storage/conferir', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!podeOperar(req)) return res.status(403).json({ success: false, message: 'Sem permissão.' });
  try { res.json(Object.assign({ success: true }, await conferirArquivos())); }
  catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/storage/conferencia', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto;
  res.json({ success: true, conferencia: ((memoryDB || {}).hubPainel || {})._arquivos || null });
});

app.get('/api/storage/arquivos', auth.exigirTokenSeAtiva, async (req, res) => {
  try {
    const { arquivos, erro } = await listarArquivos();
    res.status(200).json({ success: !erro, arquivos, total: arquivos.length, erro });
  } catch (error) {
    res.status(500).json({ success: false, arquivos: [], total: 0, erro: error.message });
  }
});

// Rota para Deletar Arquivos / Documentos do Supabase Storage e Servidor Local
app.delete('/api/upload', auth.exigirTokenSeAtiva, async (req, res) => {
  try {
    const targetUrl = (req.body && req.body.url) || req.query.url;
    if (!targetUrl) {
      return res.status(400).json({ success: false, message: 'URL do arquivo não informada.' });
    }

    /* Excluir não apaga o arquivo: vai para a lixeira e só sai do Storage depois de 90 dias,
       se nenhum registro usar (limparLixeira). Assim uma exclusão por engano tem volta. */
    await bancoPronto;
    const W = require('../public/hub/js/regras.js');
    // Disco local (testes e computador de quem desenvolve): o arquivo fica onde está.
    if (discoPermitido() && W.linkPerdido(String(targetUrl))) return res.json({ success: true, message: 'Arquivo local mantido.', supaDeleted: false, localDeleted: false });
    if (!W.arquivoDeTela(String(targetUrl))) return res.status(400).json({ success: false, message: 'Só arquivo enviado pelas telas pode ser excluído.' });
    const _id = 'lx-' + W.idDeterministico({ link: String(targetUrl) });
    const ja = ((memoryDB || {}).hubLixeiraArquivos || []).find(x => x && x._id === _id);
    const quem = (req.usuario && req.usuario.k) || String(req.get('x-hub-usuario') || '');
    if (!ja) await gravarParcial({ hubLixeiraArquivos: [{ _id, link: String(targetUrl), pedidoEm: new Date().toISOString(), por: quem }] });
    res.json({
      success: true,
      message: `Arquivo na lixeira: sai do Storage depois de ${W.DIAS_LIXEIRA} dias, se nada mais usar.`,
      lixeira: _id,
      supaDeleted: false,
      localDeleted: false
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Rota para trazer as operações cadastradas no ClickUp para a Torre de Controle
app.get('/api/integrations/clickup/operacoes', async (req, res) => {
  try {
    const { ops, erro } = await listarOperacoes();
    res.status(200).json({ success: !erro, ops, total: ops.length, erro });
  } catch (error) {
    res.status(500).json({ success: false, ops: [], total: 0, erro: error.message });
  }
});

// Rota para Sincronizar Operação com ClickUp
app.post('/api/integrations/clickup/tarefa', async (req, res) => {
  try {
    const opData = req.body;
    const task = await criarTarefaOperacao(opData);
    res.status(200).json({
      success: true,
      task,
      taskId: task ? task.id : null,
      taskUrl: task ? task.url : null
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Rota de Health Check
/* Hub 2.0 · Entrada de pedidos: lê o texto ou o print que o cliente mandou.
   Sem ANTHROPIC_API_KEY responde semIA e o navegador usa a leitura por regras. */
const ia = require('./services/ia.service');
app.post('/api/ia/pedido', auth.exigirTokenSeAtiva, async (req, res) => {
  const { texto, imagem } = req.body || {};
  if (!texto && !imagem) return res.status(400).json({ success: false, message: 'Envie o texto ou o print do pedido.' });
  try {
    const pedido = await ia.lerPedido({ texto, imagem });
    res.json({ success: true, pedido, modelo: ia.MODELO() });
  } catch (e) {
    res.status(e.semIA ? 200 : 502).json({ success: false, semIA: !!e.semIA, message: e.message });
  }
});

/* Cotação de frete em PDF ou imagem: só lê e devolve as cotações; quem registra é a pessoa, na tela de Fretes. */
app.post('/api/ia/frete', auth.exigirTokenSeAtiva, async (req, res) => {
  const { arquivo } = req.body || {};
  if (!ia.ativa()) return res.json({ success: false, semIA: true, message: 'IA desligada: falta a chave no servidor. Preencha à mão; o arquivo fica anexado.' });
  if (!arquivo || !arquivo.base64) return res.status(400).json({ success: false, message: 'Envie a cotação (PDF ou imagem).' });
  try {
    const lido = await ia.lerCotacaoFrete({ base64: arquivo.base64, mime: arquivo.mime });
    res.json({ success: true, lido, modelo: ia.MODELO() });
  } catch (e) { res.status(e.semIA ? 200 : 502).json({ success: false, semIA: !!e.semIA, message: e.message }); }
});

/* Grava uma parte do banco vinda do próprio servidor (integrações), pelo mesmo
   caminho seguro das gravações dos navegadores: mescla registro a registro. */
async function gravarParcial(parcial) {
  await bancoPronto;
  if (!memoryDB) throw new Error('Banco central indisponível.');
  const antes = memoryDB;
  memoryDB = mesclarDB(memoryDB, parcial);
  if (Array.isArray(parcial.ops)) dispararTarefas(antes, memoryDB, 'integração');
  return dbStore.salvar(memoryDB, DB_FILE_PATH);
}
const podeOperar = req => { const k = req.usuario && req.usuario.k; return k === '(sem-auth)' || ['diretoria', 'operacoes'].includes(acesso.perfil(memoryDB, k)); };

/* ---------- Busca global: filtrada por permissão AQUI, nunca só na tela ---------- */
const busca = require('./services/busca.service');
app.get('/api/search', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto;
  if (!memoryDB) return res.status(503).json({ success: false, message: 'Banco central indisponível.' });
  const k = req.usuario && req.usuario.k, q = req.query || {};
  try { res.json(Object.assign({ success: true }, busca.buscar(memoryDB, k, { q: String(q.q || '').slice(0, 120), tipo: String(q.tipo || ''), periodo: String(q.periodo || ''), pagina: q.pagina, porGrupo: q.porGrupo }))); }
  catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/* ---------- Tarefas automáticas: rodada diária, prévia das operações em andamento ---------- */
const gestorTarefas = req => { const k = req.usuario && req.usuario.k; return k === '(sem-auth)' || tarefasAuto.podeGerir(k); };
async function rodarTarefas(forcar) {
  await bancoPronto;
  if (!memoryDB) throw new Error('Banco central indisponível.');
  /* DIFAL 52/91 corrigido em 24/11: cotação aprovada mantém o preço e só a margem é recalculada, uma vez (q.ajuste5291). */
  try {
    const aj = require('../public/hub/js/cotacao-regras.js').recalcularAprovadas5291(memoryDB, 'sistema', new Date().toISOString());
    if (aj.length) { await dbStore.salvar(memoryDB, DB_FILE_PATH); console.log(`🧮 DIFAL 52/91: margem recalculada em ${aj.length} cotação(ões) aprovada(s), preço mantido: ${aj.map(x => x.id).join(', ')}`); }
  } catch (e) { console.warn('⚠️ Recalcular margem 52/91:', e.message); }
  /* 06/12 · Bloco 2.4: OP26 no modo "cliente principal absorve" (OP26.1), uma vez. Só acrescenta o campo; lançamentos ficam como estão. */
  try {
    const CX = Object.assign({}, require('../public/hub/js/regras.js'), require('../public/hub/js/comex.js'));
    if (CX.marcarOP26EspacoMorto(memoryDB, new Date().toISOString())) { await dbStore.salvar(memoryDB, DB_FILE_PATH); console.log('📦 OP26 marcada como espaço morto (OP26.1 absorve o contêiner), sem recalcular lançamentos.'); }
  } catch (e) { console.warn('⚠️ OP26 espaço morto:', e.message); }
  const r = tarefasAuto.rodadaDiaria(memoryDB, new Date().toISOString(), forcar);
  if (r.iniciou || r.rodou) {
    await dbStore.salvar(memoryDB, DB_FILE_PATH);
    console.log(r.iniciou ? `🗓  Tarefas automáticas no ar desde ${r.inicio}.` : `🗓  Rodada das tarefas: ${r.g4.length} ETA, ${r.concluidas} concluída(s), ${r.escalonadas.length} escalonamento(s), ${(r.limpas || []).length} excluída(s) de operação encerrada, ${(r.fretes || []).length} "Fechar frete" criada(s).`);
  }
  return r;
}
app.post('/api/tarefas-auto/rodar', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!gestorTarefas(req)) return res.status(403).json({ success: false, message: 'Só Samir e Davi.' });
  try { res.json(Object.assign({ success: true }, await rodarTarefas(true))); } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.get('/api/tarefas-auto/previa', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!gestorTarefas(req)) return res.status(403).json({ success: false, message: 'Só Samir e Davi.' });
  await bancoPronto;
  res.json({ success: true, itens: memoryDB ? tarefasAuto.previaBackfill(memoryDB, new Date().toISOString()) : [] });
});
app.post('/api/tarefas-auto/aplicar', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!gestorTarefas(req)) return res.status(403).json({ success: false, message: 'Só Samir e Davi aprovam a prévia.' });
  try {
    await bancoPronto; if (!memoryDB) throw new Error('Banco central indisponível.');
    const quem = (req.usuario && req.usuario.k !== '(sem-auth)') ? req.usuario.k : String((req.body || {}).por || '');
    const criadas = tarefasAuto.aplicarBackfill(memoryDB, (req.body || {}).chaves || [], quem, new Date().toISOString());
    await dbStore.salvar(memoryDB, DB_FILE_PATH);
    res.json({ success: true, criadas });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/* ---------- Chat WindGate ---------- */
const chat = require('./services/chat-store.service');
const quemChat = req => (req.usuario && req.usuario.k !== '(sem-auth)') ? req.usuario.k : String(req.get('x-hub-usuario') || '');
app.get('/api/chat', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto; const k = quemChat(req); if (!k || !memoryDB) return res.status(400).json({ success: false, message: 'Usuário não identificado.' });
  const d = await chat.carregar();
  res.json({ success: true, agora: new Date().toISOString(), canais: chat.canaisVisiveis(memoryDB, k, d), mensagens: chat.mensagensVisiveis(memoryDB, k, d, req.query.desde || '') });
});
app.post('/api/chat/mensagem', auth.exigirTokenSeAtiva, async (req, res) => {
  try {
    await bancoPronto; const k = quemChat(req); const d = await chat.carregar();
    if (!chat.podeVerCanal(memoryDB, k, String((req.body || {}).canal || ''), d.canais)) return res.status(403).json({ success: false, message: 'Você não participa deste canal.' });
    const m = chat.novaMensagem(memoryDB, k, req.body || {}); d.mensagens.push(m); await chat.salvar(d);
    res.json({ success: true, mensagem: m });
  } catch (e) { res.status(400).json({ success: false, message: e.message }); }
});
app.post('/api/ops/renomear-conversa', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!podeOperar(req)) return res.status(403).json({ success: false, message: 'Sem permissão.' });
  const { de, para } = req.body || {};
  if (!de || !para) return res.status(400).json({ success: false, message: 'Informe os códigos.' });
  try {
    const d = await chat.carregar(), n = chat.renomearCanalOp(d, String(de), String(para));
    if (n) await chat.salvar(d);
    res.json({ success: true, mensagens: n });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/chat/lido', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto; const k = quemChat(req); const d = await chat.carregar(); const { canal } = req.body || {}; const agora = new Date().toISOString(); let n = 0;
  d.mensagens.forEach(m => { if (m.canal === canal && !(m.lidos || {})[k] && chat.podeVerCanal(memoryDB, k, canal, d.canais)) { m.lidos = Object.assign({}, m.lidos, { [k]: agora }); m.atualizadoEm = agora; n++; } });
  if (n) await chat.salvar(d); res.json({ success: true, marcadas: n });
});
app.post('/api/chat/confirmar', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto; const k = quemChat(req); const d = await chat.carregar(); const m = d.mensagens.find(x => x.id === (req.body || {}).id);
  if (!m || !chat.podeVerCanal(memoryDB, k, m.canal, d.canais)) return res.status(404).json({ success: false, message: 'Mensagem não encontrada.' });
  const agora = new Date().toISOString(); m.confirmacoes = Object.assign({}, m.confirmacoes, { [k]: agora }); m.lidos = Object.assign({}, m.lidos, { [k]: agora }); m.atualizadoEm = agora;
  await chat.salvar(d); res.json({ success: true, mensagem: m });
});
app.post('/api/chat/apagar', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto; const k = quemChat(req); const d = await chat.carregar(); const m = d.mensagens.find(x => x.id === (req.body || {}).id);
  if (!m || (m.de !== k && acesso.perfil(memoryDB, k) !== 'diretoria')) return res.status(403).json({ success: false, message: 'Só quem escreveu (ou a diretoria) remove a mensagem.' });
  m.apagadoEm = new Date().toISOString(); m.apagadoPor = k; m.atualizadoEm = m.apagadoEm; m.textoOriginal = m.textoOriginal || m.texto; m.texto = '';
  await chat.salvar(d); res.json({ success: true });
});
app.post('/api/chat/canal', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto; const k = quemChat(req);
  if (!['diretoria', 'operacoes'].includes(acesso.perfil(memoryDB, k)) && k) return res.status(403).json({ success: false, message: 'Só Samir ou Davi criam canais.' });
  const nome = String((req.body || {}).nome || '').trim().toLowerCase().replace(/[^a-z0-9à-ú-]+/g, '-').slice(0, 30);
  if (!nome) return res.status(400).json({ success: false, message: 'Dê um nome ao canal.' });
  const d = await chat.carregar(); const id = 'c-' + nome;
  if (chat.CANAIS_PADRAO.concat(d.canais).some(c => c.id === id || c.nome === nome)) return res.status(400).json({ success: false, message: 'Já existe um canal com esse nome.' });
  d.canais.push({ id, nome, desc: String(req.body.desc || '').slice(0, 120), membros: Array.isArray(req.body.membros) ? req.body.membros : [], criadoPor: k, em: new Date().toISOString() });
  await chat.salvar(d); res.json({ success: true });
});

/* ---------- Fiscal: notas que chegam sozinhas ---------- */
const fiscal = require('./services/fiscal.service');
/* Porta de entrada do e-mail de notas: o serviço de e-mail (Cloudflare, Postmark,
   Mailgun…) posta aqui os anexos. Protegido por token próprio, não pelo login. */
app.post('/api/fiscal/entrada', async (req, res) => {
  const tk = process.env.FISCAL_WEBHOOK_TOKEN;
  if (!tk || req.get('x-webhook-token') !== tk) return res.status(401).json({ success: false, message: 'Token inválido.' });
  try {
    const b = req.body || {}; const cnpjs = (((memoryDB || {}).hubPainel || {})._fiscal || {}).cnpjs || {};
    const novas = (b.anexos || []).map(a => {
      const txt = Buffer.from(String(a.base64 || ''), 'base64').toString('utf8');
      const nf = /\.xml$/i.test(a.nome || '') ? fiscal.lerXmlNFe(txt) : null;
      return nf ? fiscal.novaNota(Object.assign(nf, fiscal.classificar(nf, cnpjs), { obs: `e-mail de ${b.de || '?'}: ${b.assunto || ''}`.slice(0, 200) }), 'email')
        : fiscal.novaNota({ tipo: 'outra', arquivo: a.nome || 'anexo', obs: `e-mail de ${b.de || '?'}: ${b.assunto || ''} · anexo sem XML: conferir`.slice(0, 200), status: 'conferir' }, 'email');
    });
    const entram = fiscal.semRepetidas((memoryDB && memoryDB.hubNotas) || [], novas);
    if (entram.length) await gravarParcial({ hubNotas: entram });
    res.json({ success: true, recebidas: novas.length, novas: entram.length });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
app.post('/api/fiscal/sefaz', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!podeOperar(req)) return res.status(403).json({ success: false, message: 'Sem permissão.' });
  if (!fiscal.focusAtivo()) return res.json({ success: false, semIntegracao: true, message: 'Falta a conta da Focus NFe (FOCUS_NFE_TOKEN no Render).' });
  try {
    const cnpjs = ((memoryDB.hubPainel || {})._fiscal || {}).cnpjs || {};
    let novas = [];
    for (const [empresa, cnpj] of Object.entries(cnpjs)) {
      if (!cnpj) continue;
      const lista = await fiscal.buscarRecebidasFocus(cnpj, null, null, require('./services/nfe.service').tokenDe(empresa));
      novas = novas.concat(lista.map(n => fiscal.novaNota(Object.assign(n, { tipo: 'entrada', empresa }), 'sefaz')));
    }
    const entram = fiscal.semRepetidas(memoryDB.hubNotas || [], novas);
    if (entram.length) await gravarParcial({ hubNotas: entram });
    res.json({ success: true, consultadas: novas.length, novas: entram.length });
  } catch (e) { res.status(502).json({ success: false, message: e.message }); }
});

/* ---------- Portal Único: situação das DUIMPs ---------- */
const portalUnico = require('./services/portal-unico.service');
/* Operação antiga sem `_id` é identificada pelo conteúdo: ao gravar uma versão
   alterada dela, o `_id` tem de ser o do conteúdo ORIGINAL, senão a mesclagem
   enxerga um registro novo e duplica a operação. */
const mesclaId = require('../public/hub/js/regras.js').idDeterministico;
/* Consulta a situação das DUIMPs no Portal Único e aplica a regra da Parte 2.3 (tarefas-auto.aplicarSituacaoDuimp):
   canal novo avisa pela regra (verde todos · amarelo Samir · vermelho/cinza Samir e Davi), amarelo e vermelho abrem
   tarefa para a Ívina, e desembaraçada leva a operação (e as filhas) para Logística nacional com a data no histórico.
   opc.op: só aquela operação ("Atualizar DUIMP" da ficha). opc.automatica: só as que estão em desembaraço. */
async function consultarDuimps(opc) {
  const o_ = opc || {}, TA = require('../public/hub/js/tarefas-auto.js'), W0 = require('../public/hub/js/regras.js');
  await bancoPronto; if (!memoryDB) throw new Error('Banco central indisponível.');
  let alvo = (memoryDB.ops || []).filter(o => o && o.duimp && !['entregue', 'concluida'].includes(o.status));
  if (o_.op) { const o = (memoryDB.ops || []).find(x => x && x.id === o_.op); const m = o && o.maeId ? o.maeId : o_.op; alvo = alvo.filter(x => x.id === o_.op || x.id === m); }
  if (o_.automatica) alvo = alvo.filter(o => o.status === 'chegada' || !(o.duimpSituacao && o.duimpSituacao.desembaraco));
  const atualizadas = [], erros = [], avancaram = [], canais = [], agora = new Date().toISOString();
  let recados = 0, tarefas = 0;
  for (const o of alvo.slice(0, 40)) {
    // Sempre a versão vigente: supor a 1 lia a DUIMP original depois de uma retificação.
    try {
      const num = String(o.duimp).toUpperCase().replace(/[^0-9A-Z]/g, ''), v = (await portalUnico.versaoVigente(num)).versao, r = await portalUnico.consultarDuimp(num, v);
      if (!o._id) o._id = mesclaId(o);   // operação antiga sem _id: o id do conteúdo ORIGINAL, antes de mudar
      o.duimpVersao = v;
      const ap = TA.aplicarSituacaoDuimp(memoryDB, o, { situacao: r.situacao, canal: r.canal, desembaraco: r.desembaraco, registro: r.registro, versao: v }, agora);
      recados += ap.recados.length; if (ap.tarefa) tarefas++;
      if (ap.avancou) avancaram.push(o.id);
      /* Filhas do contêiner: mesma DUIMP, mesmo desembaraço. */
      if (W0.ehMae(o) && W0.soData(r.desembaraco)) W0.filhasDe(memoryDB, o.id).filter(f => f.status === 'chegada').forEach(f => { if (!f._id) f._id = mesclaId(f); if (TA.aplicarSituacaoDuimp(memoryDB, f, { desembaraco: r.desembaraco }, agora).avancou) avancaram.push(f.id); });
      atualizadas.push(o.id); const c = W0.canalDuimp(o); if (c) canais.push({ op: o.id, canal: c.l });
    } catch (e) { erros.push({ op: o.id, erro: e.message }); if (/60 s/.test(e.message)) break; }
  }
  if (atualizadas.length) await dbStore.salvar(memoryDB, DB_FILE_PATH);
  return { consultadas: alvo.length, atualizadas: atualizadas.length, erros, avisos: recados, tarefas, avancaram, canais };
}
app.post('/api/portal-unico/duimps', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!podeOperar(req)) return res.status(403).json({ success: false, message: 'Sem permissão.' });
  if (!portalUnico.configurado() && !portalUnico.emTeste()) return res.json({ success: false, semIntegracao: true, message: 'Falta o certificado A1 no servidor (PORTAL_UNICO_CERT_ARQUIVO e PORTAL_UNICO_CERT_SENHA).' });
  try { res.json(Object.assign({ success: true }, await consultarDuimps({ op: (req.body || {}).op || '' }))); }
  catch (e) { res.status(500).json({ success: false, message: e.message }); }
});
/* Consulta automática enquanto houver operação em desembaraço: a cada 2 h (o Portal Único limita as consultas). */
setInterval(() => { if (!portalUnico.configurado() || !memoryDB) return; if (!(memoryDB.ops || []).some(o => o && o.duimp && o.status === 'chegada')) return;
  consultarDuimps({ automatica: true }).then(r => { if (r.atualizadas) console.log(`🛃 DUIMP: ${r.atualizadas} consultada(s)${r.avancaram.length ? ', desembaraçada(s): ' + r.avancaram.join(', ') : ''}.`); }).catch(e => console.warn('⚠️ DUIMP automática:', e.message)); }, 2 * 60 * 60 * 1000).unref();


/* 06/12 · PTAX automática: db.ptax parou em 29/10 porque só o sistema atual (aberto no navegador) a gravava.
   O servidor busca a cada 30 min (antes das 13h vale a do dia útil anterior; depois, a do dia) e grava se mudou. */
async function atualizarPtaxBanco() {
  await bancoPronto; if (!memoryDB) return;
  const cambioSvc = require('./services/cambio.service');
  const dado = await cambioSvc.ptax();
  if (cambioSvc.atualizarBanco(memoryDB, dado)) { await dbStore.salvar(memoryDB, DB_FILE_PATH); console.log(`💵 PTAX ${memoryDB.ptax.date}: R$ ${memoryDB.ptax.rate.toFixed(4)} gravada no banco.`); }
}
if (process.env.NODE_ENV !== 'test') {
  setTimeout(() => atualizarPtaxBanco().catch(e => console.warn('⚠️ PTAX automática:', e.message)), 60 * 1000).unref();
  setInterval(() => atualizarPtaxBanco().catch(e => console.warn('⚠️ PTAX automática:', e.message)), 30 * 60 * 1000).unref();
}

/* ---------- Tempo ativo no sistema ---------- */
const atividade = require('./services/atividade-store.service');
app.post('/api/atividade', auth.exigirTokenSeAtiva, async (req, res) => {
  const k = quemChat(req); if (!k) return res.status(400).json({ success: false });
  const contou = await atividade.registrar(k, (req.body || {}).tela);
  res.json({ success: true, contou });
});
app.get('/api/atividade', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto; const k = quemChat(req), p = acesso.perfil(memoryDB, k);
  const hoje = atividade.agoraSP().dia, de = String(req.query.de || hoje).slice(0, 10), ate = String(req.query.ate || hoje).slice(0, 10);
  // Cada um vê o próprio tempo; diretoria, operações (líder) e RH veem todos.
  const todos = ['diretoria', 'operacoes', 'rh'].includes(p) || k === '(sem-auth)';
  res.json({ success: true, de, ate, pessoas: await atividade.resumo(de, ate, todos ? null : [k]) });
});

/* ---------- Sourcing com IA (pesquisa na web) ---------- */
app.post('/api/ia/sourcing', auth.exigirTokenSeAtiva, async (req, res) => {
  const b = req.body || {}; if (!b.produto) return res.status(400).json({ success: false, message: 'Informe o produto.' });
  try { res.json(Object.assign({ success: true }, await ia.buscarFornecedores(b))); }
  catch (e) { res.status(e.semIA ? 200 : 502).json({ success: false, semIA: !!e.semIA, message: e.message }); }
});
/* ---------- RH: leitura da equipe pela IA ---------- */
app.post('/api/ia/rh', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto; const p = acesso.perfil(memoryDB, quemChat(req));
  if (!['diretoria', 'rh'].includes(p) && quemChat(req) !== '(sem-auth)') return res.status(403).json({ success: false, message: 'Só RH e diretoria.' });
  try { res.json({ success: true, analise: await ia.analisarEquipe((req.body || {}).dados || {}) }); }
  catch (e) { res.status(e.semIA ? 200 : 502).json({ success: false, semIA: !!e.semIA, message: e.message }); }
});

/* ---------- E-mail de notas (IMAP da hospedagem windgate.com.br) ---------- */
const email = require('./services/email.service');
async function lerEmailNotas() {
  if (!email.configurado() || !memoryDB) return { lidas: 0, novas: 0 };
  const cnpjs = ((memoryDB.hubPainel || {})._fiscal || {}).cnpjs || {};
  const salvarAnexo = async (nome, conteudo, tipo) => {
    const tmp = path.join(require('os').tmpdir(), Date.now() + '-' + nome.replace(/[^\w.-]/g, '_'));
    fs.writeFileSync(tmp, conteudo); try { const r = await uploadParaSupabase(tmp, nome, tipo); return (r && r.publicUrl) || ''; } finally { fs.unlink(tmp, () => {}); }
  };
  const r = await email.lerCaixa({ cnpjs, novaNota: fiscal.novaNota, salvarAnexo });
  const entram = fiscal.semRepetidas(memoryDB.hubNotas || [], r.notas);
  if (entram.length) await gravarParcial({ hubNotas: entram });
  return { lidas: r.lidas, novas: entram.length };
}
app.post('/api/email/notas', auth.exigirTokenSeAtiva, async (req, res) => {
  if (!podeOperar(req)) return res.status(403).json({ success: false, message: 'Sem permissão.' });
  if (!email.configurado()) return res.json({ success: false, semIntegracao: true, message: 'Falta configurar o e-mail de notas (IMAP_HOST, IMAP_USUARIO, IMAP_SENHA no Render).' });
  try { res.json(Object.assign({ success: true }, await lerEmailNotas())); } catch (e) { res.status(502).json({ success: false, message: 'E-mail: ' + e.message }); }
});
if (email.configurado() && process.env.NODE_ENV !== 'test') setInterval(() => lerEmailNotas().catch(e => console.warn('⚠️ E-mail de notas:', e.message)), 10 * 60 * 1000);

/* ---------- Comércio exterior: dólar, rastreio, bancos, portais, MCP ---------- */
/* Guarda um arquivo gerado pelo servidor, com a mesma regra do upload: com o Storage ligado, fora dele é falha. */
async function guardarArquivoGerado(buffer, nome, mime) {
  const dir = path.join(__dirname, '../uploads');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const arq = path.join(dir, Date.now() + '-' + String(nome).replace(/[^\w.-]+/g, '_'));
  fs.writeFileSync(arq, buffer);
  let sup = null;
  try { sup = await uploadParaSupabase(arq, nome, mime); } catch (e) { console.warn('⚠️ Supabase Storage desativado ou sem credenciais.'); }
  if (!(sup && sup.publicUrl) && !discoPermitido()) { fs.unlink(arq, () => {}); throw new Error('O arquivo não foi guardado no Storage.'); }
  return (sup && sup.publicUrl) || '/uploads/' + path.basename(arq);
}
require('./routes/comex.routes')(app, { auth, acesso, gravarParcial, podeOperar, quemChat, ia, guardarArquivoGerado, pronto: () => bancoPronto, db: () => memoryDB });

/* ---------- Emissão de NF-e (Focus NFe) ---------- */
const nfeFocus = require('./services/nfe.service');
/* XML e DANFE autorizados vão para o Storage; sem Storage, ficam em /uploads deste servidor. */
async function salvarArquivoNFe(nome, conteudo, tipo) {
  const arq = Date.now() + '-' + nome.replace(/[^\w.-]/g, '_'), tmp = path.join(require('os').tmpdir(), arq);
  fs.writeFileSync(tmp, conteudo);
  try {
    const r = await uploadParaSupabase(tmp, nome, tipo);
    if (r && r.publicUrl) return r.publicUrl;
    // O disco do servidor é apagado a cada publicação: guardar lá é perder o arquivo depois.
    if (!discoPermitido()) throw new Error('O arquivo não foi guardado no Storage: ' + nome);
    fs.copyFileSync(tmp, path.join(__dirname, '../uploads', arq));
    return '/uploads/' + arq;
  } finally { fs.unlink(tmp, () => {}); }
}
const nfeRotas = require('./routes/nfe.routes')(app, { auth, acesso, gravarParcial, quemChat, pronto: () => bancoPronto, db: () => memoryDB, salvarArquivo: salvarArquivoNFe });

/* ---------- Comprovante → lançamento (IA) e pacote trimestral do contador ---------- */
const finRotas = require('./routes/fin.routes')(app, { auth, gravarParcial, quemChat, ia, pronto: () => bancoPronto, db: () => memoryDB, salvarArquivo: salvarArquivoNFe });
/* Opcional e desligado: comprovantes de uma pasta do e-mail viram sugestões pendentes (nunca lançamento automático). */
if (process.env.WINDGATE_COMPROVANTES_EMAIL === '1' && email.configurado() && process.env.NODE_ENV !== 'test')
  setInterval(() => email.lerComprovantes({ salvarAnexo: (n, c, t) => salvarArquivoNFe(n, c, t) }).then(a => finRotas.comprovantesDoEmail(a)).catch(e => console.warn('⚠️ Comprovantes do e-mail:', e.message)), 15 * 60 * 1000);

/* ---------- Integrações: o que está ligado (sem nunca mostrar a chave) ---------- */
app.get('/api/integracoes', auth.exigirTokenSeAtiva, async (req, res) => {
  await bancoPronto;
  const tem = n => !!process.env[n];
  res.json({ success: true, integracoes: {
    banco: { ok: tem('WINDGATE_DB_SECRET') && dbStore.remotaAtiva(), detalhe: 'banco cifrado na nuvem e histórico de versões' },
    ia: { ok: tem('ANTHROPIC_API_KEY'), detalhe: 'API do Claude: pedidos, comprovantes, invoices' },
    tracking: { ok: tem('SHIPSGO_API_KEY'), detalhe: 'ShipsGo: posição por contêiner' },
    portalUnico: { ok: portalUnico.configurado(), detalhe: `certificado A1 · ambiente ${portalUnico.cfg().ambiente}` },
    nfe: { ok: fiscal.focusAtivo(), detalhe: `Focus NFe · notas recebidas · ${process.env.FOCUS_NFE_AMBIENTE === 'producao' ? 'produção' : 'homologação'}` },
    nfeEmissao: { ok: nfeFocus.configurado('WindGate') || nfeFocus.configurado('JeT'),
      detalhe: `Focus NFe · ${nfeFocus.ambiente() === 'producao' ? 'PRODUÇÃO' : 'homologação (sem valor fiscal)'} · SF ${nfeFocus.configurado('WindGate') ? 'ok' : 'sem token'} · JeT ${nfeFocus.configurado('JeT') ? 'ok' : 'sem token'} · aviso ${tem('FOCUS_WEBHOOK_TOKEN') ? 'ligado' : 'desligado (consulta a cada 2 min)'}` },
    emailNotas: { ok: email.configurado() || tem('FISCAL_WEBHOOK_TOKEN'), detalhe: email.configurado() ? 'caixa ' + process.env.IMAP_USUARIO + ' lida a cada 10 min' : 'caixa de notas do domínio windgate.com.br (IMAP)' },
    bancos: { ok: tem('SANTANDER_CLIENT_ID') || tem('ITAU_CLIENT_ID'), detalhe: 'extrato automático Santander/Itaú; hoje por OFX' },
    santander: { ok: require('./services/bancos.service').configurado('santander'), detalhe: 'API de Saldo e Extrato (SF) · mTLS com certificado A1' },
    itau: { ok: require('./services/bancos.service').configurado('itau'), detalhe: 'API de Extrato (JeT) · client_id pelo gerente + certificado dinâmico' },
    trackingWebhook: { ok: tem('SHIPSGO_WEBHOOK_TOKEN'), detalhe: 'ShipsGo avisa o sistema a cada evento (ETA, descarga)' },
    ptax: { ok: true, detalhe: 'dólar PTAX do Banco Central (público, sem chave)' },
    mcp: { ok: tem('WINDGATE_MCP_TOKEN') || tem('WINDGATE_CLAUDE_TOKEN'), detalhe: 'Claude consulta o Hub (só leitura) em /mcp' },
    webmail: { ok: tem('WEBMAIL_USUARIO') && tem('WEBMAIL_SENHA'), detalhe: 'Webmail do Samir para o conector do Claude e os agentes (só leitura)' },
    claude: { ok: tem('WINDGATE_CLAUDE_TOKEN'), detalhe: 'Chave de serviço do Claude: automações entram no Hub como o usuário Claude, sem PIN' },
    boletos: { ok: tem('ASAAS_API_KEY'), detalhe: 'Asaas: boleto e Pix' }
  } });
});
app.post('/api/ia/teste', auth.exigirTokenSeAtiva, async (req, res) => {
  try { const r = await ia.testar(); res.json({ success: true, resposta: r, modelo: ia.MODELO() }); }
  catch (e) { res.json({ success: false, semIA: !!e.semIA, message: e.message }); }
});

app.get('/api/health', async (req, res) => {
  await bancoPronto;
  res.json({
    status: 'OK',
    timestamp: new Date(),
    app: 'WindGate Backend API',
    // Permite conferir de fora se o banco está sendo guardado fora do disco
    // efêmero do Render — sem isso a perda de dados só aparece no próximo reinício.
    persistencia: dbStore.estado(),
    historico: dbStore.estadoHistorico(),
    integracoes: { ia: ia.ativa() },
    // Qual chave do Storage está em uso (só o tipo, nunca a chave) e a última conferência dos links.
    storage: Object.assign(tipoDaChave(), { conferencia: (() => { const c = ((memoryDB || {}).hubPainel || {})._arquivos; return c ? { em: c.em, links: c.links, quebrados: (c.quebrados || []).length } : null; })() }),
    // Contagem de TODAS as coleções, não só de três: é por ela que se percebe
    // sumiço sem precisar baixar o banco inteiro.
    registros: memoryDB ? historico.contarRegistros(memoryDB) : null
  });
});

// Middleware global de tratamento de erros (ex: multer fileFilter errors)
app.use((err, req, res, next) => {
  if (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
  next();
});

// Porta do Servidor
const PORT = process.env.PORT || 3000;

if (require.main === module) {
  // Verifica diariamente e rebaixa as planilhas oficiais a cada 15 dias.
  aliquotas.agendar();
  // NF-e enviada sem aviso da Focus: consulta de reserva a cada 2 minutos.
  setInterval(() => nfeRotas.rodada().catch(e => console.warn('⚠️ NF-e: consulta de reserva:', e.message)), 2 * 60 * 1000);
  // Links de arquivo × Storage: 5 minutos depois de subir e depois uma vez por dia.
  const conferirComAviso = () => conferirArquivos().catch(e => console.warn('⚠️ Conferência de arquivos:', e.message))
    .then(() => lixeiraVencida() ? limparLixeira() : null).catch(e => console.warn('⚠️ Lixeira de arquivos:', e.message));
  setTimeout(conferirComAviso, 5 * 60 * 1000);
  // Tarefas automáticas: o Render dorme sem uso, então não dá para marcar "às 7h". Confere de hora em hora
  // (e ao acordar) e roda uma vez por dia, depois da hora configurada, em São Paulo.
  const tarefasComAviso = () => rodarTarefas(false).catch(e => console.warn('⚠️ Rodada das tarefas:', e.message));
  setTimeout(tarefasComAviso, 60 * 1000);
  setInterval(tarefasComAviso, 60 * 60 * 1000);
  setInterval(conferirComAviso, 24 * 60 * 60 * 1000);
  // Instagram: a chave da Meta vence em 60 dias; confere 2x por dia e renova uma vez por semana.
  const renovarInstagram = () => require('./services/instagram.service').renovar().then(r => { if (r && r.erro) console.warn('⚠️ Instagram:', r.erro); }).catch(() => console.warn('⚠️ Instagram: falha ao renovar a chave'));
  setTimeout(renovarInstagram, 3 * 60 * 1000);
  setInterval(renovarInstagram, 12 * 60 * 60 * 1000);
  app.listen(PORT, () => {
    console.log(`===================================================`);
    console.log(`🚀 Servidor WindGate API rodando na porta ${PORT}`);
    console.log(`🔗 Health Check: http://localhost:${PORT}/api/health`);
    console.log(`===================================================`);
  });
}

module.exports = app;

