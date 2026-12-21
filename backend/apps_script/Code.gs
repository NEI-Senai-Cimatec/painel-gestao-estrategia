/**
 * Backend do Painel da Gestão da Estratégia em Google Apps Script (MODO 'gas').
 *
 * A planilha fica PRIVADA no seu Google Drive; só este script lê e grava nela.
 * Quem abre o painel no GitHub Pages precisa fazer login (validado aqui).
 *
 * Instalação (5 min):
 *  1. Envie data/bd_gestao.xlsx para o Google Drive e abra com Google Planilhas
 *     (Arquivo > Salvar como Planilhas Google). Abas: Entregas, Usuarios, Historico, Comentarios.
 *  2. Na planilha: Extensões > Apps Script. Apague o conteúdo e cole este arquivo.
 *  3. Ajuste ADMIN_EMAIL abaixo e salve.
 *  4. Implantar > Nova implantação > tipo "App da Web"
 *       Executar como: Eu  |  Quem pode acessar: Qualquer pessoa
 *     Copie a URL que termina em /exec.
 *  5. No config.js do painel: MODO: 'gas', GAS_URL: '<a URL /exec>'.
 *  Sempre que mudar este código: Implantar > Gerenciar implantações > editar > Nova versão.
 */
const ADMIN_EMAIL = 'dfranco@franzier.com';
const SESSAO_SEG = 6 * 60 * 60; // 6 h (máximo do CacheService)
const COLS_DATA = ['Data de Início', 'Data Final', 'Data de Conclusão', 'Última atualização', 'criado_em'];
const CABECALHOS = {
  Historico: ['Data/hora', 'Usuário', 'No.', 'ID Entrega', 'Campo', 'Valor anterior', 'Valor novo'],
  Comentarios: ['Data/hora', 'Usuário', 'No.', 'Comentário'],
  Usuarios: ['usuario', 'senha_hash', 'nome', 'email', 'nivel', 'status', 'criado_em']
};

function doGet() {
  return ContentService.createTextOutput('Painel da Gestão da Estratégia — backend ativo.');
}

function doPost(e) {
  let p;
  try { p = JSON.parse(e.postData.contents || '{}'); } catch (err) { return resp({ ok: false, erro: 'Requisição inválida' }); }
  try { return resp(tratar(p)); } catch (err) { return resp({ ok: false, erro: String(err.message || err) }); }
}

function resp(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------- planilha ----------------
function ss() { return SpreadsheetApp.getActiveSpreadsheet(); }
function aba(nome) {
  let sh = ss().getSheetByName(nome);
  if (!sh) { sh = ss().insertSheet(nome); if (CABECALHOS[nome]) sh.appendRow(CABECALHOS[nome]); }
  return sh;
}
function tz() { return ss().getSpreadsheetTimeZone(); }
function iso(v) { return (v instanceof Date) ? Utilities.formatDate(v, tz(), 'yyyy-MM-dd') : v; }
function br(v) { return (v instanceof Date) ? Utilities.formatDate(v, tz(), 'dd/MM/yyyy') : (v === null || v === undefined ? '' : v); }
function agora() { return Utilities.formatDate(new Date(), tz(), 'dd/MM/yyyy HH:mm'); }
function paraPlanilha(col, v) {
  if (COLS_DATA.indexOf(col) >= 0) {
    if (!v) return '';
    const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  }
  return v;
}
function lerAba(nome) {
  const sh = ss().getSheetByName(nome);
  if (!sh) return [CABECALHOS[nome] || []];
  return sh.getDataRange().getValues()
    .filter(function (r) { return r.some(function (v) { return v !== '' && v !== null; }); })
    .map(function (r) { return r.map(iso); });
}

// ---------------- sessão ----------------
function novoToken(usuario) {
  const t = Utilities.getUuid();
  CacheService.getScriptCache().put('s_' + t, JSON.stringify(usuario), SESSAO_SEG);
  return t;
}
function usuarioDoToken(t) {
  if (!t) return null;
  const s = CacheService.getScriptCache().get('s_' + t);
  return s ? JSON.parse(s) : null;
}

// ---------------- ações ----------------
function tratar(p) {
  if (p.acao === 'login') return login(p);
  if (p.acao === 'registrar') return registrar(p);
  const u = usuarioDoToken(p.token);
  if (!u) return { ok: false, erro: 'Sessão expirada. Entre novamente.', codigo: 'SESSAO' };
  if (p.acao === 'dados') {
    const dados = { Entregas: lerAba('Entregas'), Historico: lerAba('Historico'), Comentarios: lerAba('Comentarios') };
    if (u.nivel === 1) {
      const us = lerAba('Usuarios'), i = us[0].indexOf('senha_hash');
      dados.Usuarios = us.map(function (r) { return r.filter(function (_, j) { return j !== i; }); });
    }
    return { ok: true, dados: dados };
  }
  if (p.acao === 'salvar') {
    const ops = p.ops || [];
    if (u.nivel > 2) return { ok: false, erro: 'Seu usuário é somente leitura.' };
    if (ops.some(function (o) { return o.tipo === 'usuario'; }) && u.nivel !== 1) return { ok: false, erro: 'Só administradores alteram usuários.' };
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try { aplicarOps(ops, u.usuario); } finally { lock.releaseLock(); }
    return { ok: true };
  }
  return { ok: false, erro: 'Ação desconhecida' };
}

function login(p) {
  const us = lerAba('Usuarios'), cab = us[0];
  for (let k = 1; k < us.length; k++) {
    const d = {}; cab.forEach(function (c, i) { d[c] = us[k][i]; });
    if (String(d.usuario).toLowerCase() !== String(p.usuario).toLowerCase()) continue;
    if (d.senha_hash !== p.senha_hash) break;
    const st = String(d.status || 'ativo').toLowerCase();
    if (st !== 'ativo') return { ok: false, erro: st === 'pendente' ? 'Cadastro aguardando aprovação do administrador.' : 'Usuário bloqueado.' };
    const usuario = { usuario: d.usuario, nome: d.nome, email: d.email, nivel: Number(d.nivel) || 3 };
    return { ok: true, usuario: usuario, token: novoToken(usuario) };
  }
  return { ok: false, erro: 'Usuário ou senha incorretos.' };
}

function registrar(p) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = aba('Usuarios'), us = sh.getDataRange().getValues(), i = us[0].indexOf('usuario');
    if (us.slice(1).some(function (r) { return String(r[i]).toLowerCase() === String(p.usuario).toLowerCase(); }))
      return { ok: false, erro: 'Este nome de usuário já existe.' };
    sh.appendRow([p.usuario, p.senha_hash, p.nome, p.email, 3, 'pendente', new Date()]);
  } finally { lock.releaseLock(); }
  try {
    MailApp.sendEmail(ADMIN_EMAIL, 'Nova solicitação de acesso - Painel da Gestão',
      'Nome: ' + p.nome + '\nUsuário: ' + p.usuario + '\nE-mail: ' + p.email +
      '\n\nPara aprovar, mude o status para "ativo" na aba Usuarios (ou em Cadastro > Usuários no painel).');
  } catch (err) { /* sem permissão de e-mail: segue sem avisar */ }
  return { ok: true };
}

function aplicarOps(ops, quem) {
  const sh = aba('Entregas');
  const dados = sh.getDataRange().getValues();
  const cab = dados[0].map(function (c) { return String(c).trim(); });
  ['ID Entrega', 'Reprogramações', 'Última atualização'].forEach(function (c) {
    if (cab.indexOf(c) < 0) { cab.push(c); sh.getRange(1, cab.length).setValue(c); }
  });
  const col = function (c) {
    let i = cab.indexOf(c);
    if (i < 0) { cab.push(c); sh.getRange(1, cab.length).setValue(c); i = cab.length - 1; }
    return i + 1;
  };
  const hist = aba('Historico');
  const log = function (no, id, campo, antes, depois) { hist.appendRow([agora(), quem, no, id, campo, br(antes), br(depois)]); };
  const achar = function (no, id) {
    const v = sh.getDataRange().getValues();
    const iNo = cab.indexOf('No.'), iId = cab.indexOf('ID Entrega');
    for (let r = 1; r < v.length; r++) if (String(v[r][iNo]) == String(no) && String(v[r][iId]) == String(id)) return r + 1;
    return null;
  };
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);

  ops.forEach(function (op) {
    if (op.tipo === 'atualizar') {
      const r = achar(op.no, op.id); if (!r) return;
      Object.keys(op.campos || {}).forEach(function (campo) {
        const c = col(campo), cel = sh.getRange(r, c), antes = cel.getValue(), novo = paraPlanilha(campo, op.campos[campo]);
        if (String(iso(antes)) === String(iso(novo))) return;
        cel.setValue(novo);
        log(op.no, op.id, campo, antes, novo);
        if (campo === 'Data Final' && antes) {
          const rc = sh.getRange(r, col('Reprogramações')); rc.setValue((Number(rc.getValue()) || 0) + 1);
        }
      });
      sh.getRange(r, col('Última atualização')).setValue(hoje);
    } else if (op.tipo === 'incluir') {
      (op.linhas || []).forEach(function (l) {
        Object.keys(l).forEach(col);
        const row = cab.map(function (c) { return l[c] !== undefined ? paraPlanilha(c, l[c]) : ''; });
        row[cab.indexOf('No.')] = Number(l['No.']);
        row[cab.indexOf('Reprogramações')] = 0;
        row[cab.indexOf('Última atualização')] = hoje;
        sh.appendRow(row);
        log(l['No.'], l['ID Entrega'], 'inclusão', '', l['Principais Entregas'] || '');
      });
    } else if (op.tipo === 'excluir') {
      const r = achar(op.no, op.id);
      if (r) { log(op.no, op.id, 'exclusão', sh.getRange(r, col('Principais Entregas')).getValue(), ''); sh.deleteRow(r); }
    } else if (op.tipo === 'comentar') {
      aba('Comentarios').appendRow([agora(), quem, Number(op.no), op.texto || '']);
    } else if (op.tipo === 'usuario') {
      const su = aba('Usuarios'), v = su.getDataRange().getValues(), cu = v[0];
      for (let r = 1; r < v.length; r++) {
        if (String(v[r][cu.indexOf('usuario')]) !== String(op.usuarioAlvo)) continue;
        Object.keys(op.campos || {}).forEach(function (k) {
          if (k !== 'nivel' && k !== 'status') return;
          const cel = su.getRange(r + 1, cu.indexOf(k) + 1), antes = cel.getValue();
          cel.setValue(k === 'nivel' ? Number(op.campos[k]) : op.campos[k]);
          log('', '', 'usuário ' + op.usuarioAlvo + ': ' + k, antes, op.campos[k]);
        });
      }
    }
  });
}

/** Utilitário: rode no editor para gerar o hash de uma senha nova (veja em Execuções > Registros). */
function gerarHash() {
  const usuario = 'dfranco', senha = 'TROQUE_AQUI';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, usuario + ':' + senha, Utilities.Charset.UTF_8);
  Logger.log(bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join(''));
}
