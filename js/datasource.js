/*
 * Fonte de dados do painel. Três modos (ver config.js):
 *   xlsx -> lê o Excel com SheetJS; edições ficam no navegador até "Baixar Excel atualizado"
 *   gas  -> Google Apps Script ligado a um Google Sheets privado
 *   api  -> backend/server.py (FastAPI) gravando no Excel local
 * Todas as telas usam só: DS.login, DS.registrar, DS.carregar, DS.salvar.
 */
(function (g) {
  'use strict';
  const cfg = () => g.PAINEL_CONFIG || {};
  const ABAS = ['Entregas', 'Usuarios', 'Historico', 'Comentarios'];
  const COLS = {
    Entregas: ['No.', 'Iniciativa Estratégica', 'Classificação', 'Diretoria', 'Negócio/ Núcleo', 'Linha de Atuação',
      'Sponsor', 'Owner', 'Complexidade', 'Objetivo Estratégico', 'Áreas de Foco Estratégico', 'Objetivo da Iniciativa',
      'Descrição da oportunidade', 'ID Entrega', 'Principais Entregas', 'Responsável', 'Apoio', 'Data de Início',
      'Data Final', 'Data de Conclusão', 'Reprogramações', 'Última atualização', 'Comentários'],
    Usuarios: ['usuario', 'senha_hash', 'nome', 'email', 'nivel', 'status', 'criado_em'],
    Historico: ['Data/hora', 'Usuário', 'No.', 'ID Entrega', 'Campo', 'Valor anterior', 'Valor novo'],
    Comentarios: ['Data/hora', 'Usuário', 'No.', 'Comentário']
  };
  const COLS_DATA = ['Data de Início', 'Data Final', 'Data de Conclusão', 'Última atualização', 'criado_em'];

  // ======================= Utilidades =======================
  function linhasParaObjetos(aoa) {
    if (!aoa || !aoa.length) return [];
    const cab = aoa[0].map(c => String(c ?? '').trim());
    return aoa.slice(1)
      .filter(r => r && r.some(v => v !== null && v !== undefined && String(v).trim() !== ''))
      .map(r => { const o = {}; cab.forEach((c, i) => { if (c) o[c] = r[i] ?? ''; }); return o; });
  }
  function normalizarValor(col, v) {
    if (COLS_DATA.includes(col)) return U.parseData(v);
    return v;
  }
  function normalizarDados(brutos) {
    const out = {};
    ABAS.forEach(a => {
      out[a] = (brutos[a] || []).map(o => {
        const n = {};
        Object.keys(o).forEach(k => { n[k.trim()] = normalizarValor(k.trim(), o[k]); });
        return n;
      });
    });
    out.Entregas.forEach(e => {
      e['No.'] = parseInt(e['No.'], 10) || 0;
      e['Reprogramações'] = parseInt(e['Reprogramações'], 10) || 0;
    });
    return out;
  }
  const b64 = {
    de(buf) { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); },
    para(str) { const s = atob(str); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; }
  };

  // Aplica operações de edição sobre os dados (mesma regra do servidor)
  function aplicarOps(dados, ops) {
    ops.forEach(op => {
      const quem = op.usuario || '', quando = op.quando || U.agoraTexto(), hojeIso = U.isoData(U.parseData(quando) || U.parseData(new Date()));
      const log = (no, id, campo, antes, depois) => dados.Historico.push({
        'Data/hora': quando, 'Usuário': quem, 'No.': no, 'ID Entrega': id, 'Campo': campo,
        'Valor anterior': antes instanceof Date ? U.fmtData(antes) : (antes ?? ''),
        'Valor novo': depois instanceof Date ? U.fmtData(depois) : (depois ?? '')
      });
      if (op.tipo === 'atualizar') {
        const e = dados.Entregas.find(x => x['No.'] === +op.no && x['ID Entrega'] === op.id);
        if (!e) return;
        Object.entries(op.campos).forEach(([campo, valor]) => {
          const novo = normalizarValor(campo, valor);
          const antes = e[campo];
          const igual = (antes instanceof Date || novo instanceof Date)
            ? U.isoData(antes) === U.isoData(novo) : String(antes ?? '') === String(novo ?? '');
          if (igual) return;
          e[campo] = novo;
          log(e['No.'], e['ID Entrega'], campo, antes, novo);
          if (campo === 'Data Final' && antes) e['Reprogramações'] = (+e['Reprogramações'] || 0) + 1;
        });
        e['Última atualização'] = U.parseData(hojeIso);
      } else if (op.tipo === 'atualizarIniciativa') {
        dados.Entregas.filter(x => x['No.'] === +op.no).forEach(e => {
          Object.entries(op.campos).forEach(([campo, valor]) => { e[campo] = normalizarValor(campo, valor); });
          e['Última atualização'] = U.parseData(hojeIso);
        });
        Object.entries(op.campos).forEach(([campo, valor]) => log(+op.no, '', campo, '', valor));
      } else if (op.tipo === 'incluir') {
        op.linhas.forEach(l => {
          const n = {};
          COLS.Entregas.forEach(c => { n[c] = normalizarValor(c, l[c] ?? ''); });
          n['No.'] = parseInt(n['No.'], 10); n['Reprogramações'] = 0; n['Última atualização'] = U.parseData(hojeIso);
          dados.Entregas.push(n);
          log(n['No.'], n['ID Entrega'], 'inclusão', '', n['Principais Entregas']);
        });
      } else if (op.tipo === 'excluir') {
        const i = dados.Entregas.findIndex(x => x['No.'] === +op.no && x['ID Entrega'] === op.id);
        if (i >= 0) { log(+op.no, op.id, 'exclusão', dados.Entregas[i]['Principais Entregas'], ''); dados.Entregas.splice(i, 1); }
      } else if (op.tipo === 'usuario') {
        const u = dados.Usuarios.find(x => String(x.usuario) === String(op.usuarioAlvo));
        if (u) {
          Object.entries(op.campos).forEach(([k, v]) => { log('', '', `usuário ${u.usuario}: ${k}`, u[k], v); u[k] = v; });
        }
      } else if (op.tipo === 'comentar') {
        dados.Comentarios.push({ 'Data/hora': quando, 'Usuário': quem, 'No.': +op.no, 'Comentário': op.texto });
      }
    });
    return dados;
  }

  // ======================= Modo XLSX =======================
  const XL = {
    chaveOps: () => 'painel_ops_' + (cfg().XLSX_URL || ''),
    wb: null,
    async obterBuffer() {
      const upl = sessionStorage.getItem('painel_xlsx_upload');
      if (upl) return b64.para(upl);
      const url = cfg().XLSX_URL;
      const sep = url.includes('?') ? '&' : '?';
      const r = await fetch(url + sep + '_=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error(`Não foi possível abrir ${url} (HTTP ${r.status})`);
      return await r.arrayBuffer();
    },
    async ler() {
      let buf;
      try { buf = await this.obterBuffer(); }
      catch (e) { const err = new Error('SEM_ARQUIVO'); err.detalhe = e.message; throw err; }
      this.wb = XLSX.read(buf, { type: 'array', cellDates: false });
      const brutos = {};
      ABAS.forEach(a => {
        const nome = this.wb.SheetNames.find(s => s.toLowerCase() === a.toLowerCase())
          || (a === 'Entregas' ? this.wb.SheetNames[0] : null);
        brutos[a] = nome ? linhasParaObjetos(XLSX.utils.sheet_to_json(this.wb.Sheets[nome], { header: 1, raw: true, defval: '' })) : [];
      });
      // compatibilidade com a planilha antiga (coluna "]" no lugar de "No.")
      brutos.Entregas.forEach(o => { if (o['No.'] === undefined && o[']'] !== undefined) o['No.'] = o[']']; });
      const dados = normalizarDados(brutos);
      dados.Entregas.forEach((e, i, arr) => { // gera ID Entrega se faltar
        if (!e['ID Entrega']) e['ID Entrega'] = 'E' + String(arr.filter((x, j) => j <= i && x['No.'] === e['No.']).length).padStart(3, '0');
      });
      return aplicarOps(dados, this.opsPendentes());
    },
    opsPendentes() { try { return JSON.parse(localStorage.getItem(this.chaveOps()) || '[]'); } catch (e) { return []; } },
    guardarOps(ops) { localStorage.setItem(this.chaveOps(), JSON.stringify(this.opsPendentes().concat(ops))); },
    descartarOps() { localStorage.removeItem(this.chaveOps()); },
    exportar(dados, nomeArquivo) {
      const wb = XLSX.utils.book_new();
      ABAS.forEach(a => {
        const cols = COLS[a];
        const extras = new Set();
        (dados[a] || []).forEach(o => Object.keys(o).forEach(k => { if (!cols.includes(k) && !k.startsWith('_')) extras.add(k); }));
        const todas = cols.concat([...extras]);
        const aoa = [todas].concat((dados[a] || []).map(o => todas.map(c => o[c] instanceof Date ? o[c] : (o[c] ?? ''))));
        const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true, dateNF: 'dd/mm/yyyy' });
        ws['!cols'] = todas.map(c => ({ wch: Math.min(50, Math.max(10, c.length + 2)) }));
        XLSX.utils.book_append_sheet(wb, ws, a);
      });
      if (this.wb && this.wb.Sheets['LEIA-ME']) XLSX.utils.book_append_sheet(wb, this.wb.Sheets['LEIA-ME'], 'LEIA-ME');
      XLSX.writeFile(wb, nomeArquivo || 'bd_gestao.xlsx');
    }
  };

  // ======================= Modos com servidor (gas / api) =======================
  async function chamar(payload) {
    const modo = cfg().MODO;
    const url = modo === 'gas' ? cfg().GAS_URL : (cfg().API_URL.replace(/\/$/, '') + '/api');
    if (!url) throw new Error('Configure GAS_URL / API_URL em config.js');
    const sess = U.Sessao.ler();
    if (sess && sess.token && !payload.token) payload.token = sess.token;
    // text/plain evita a requisição de "preflight" (necessário para o Apps Script)
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
    const out = await r.json().catch(() => ({ ok: false, erro: `Resposta inválida do servidor (HTTP ${r.status})` }));
    if (!out.ok) {
      const err = new Error(out.erro || 'Erro no servidor');
      if (out.codigo === 'SESSAO') err.sessao = true;
      throw err;
    }
    return out;
  }
  function deServidor(out) {
    const brutos = {};
    ABAS.forEach(a => { brutos[a] = linhasParaObjetos(out.dados[a] || []); });
    return normalizarDados(brutos);
  }
  function serializarOps(ops) {
    return ops.map(op => {
      const c = JSON.parse(JSON.stringify(op, (k, v) => v));
      const fix = o => { Object.keys(o || {}).forEach(k => { if (op.campos && op.campos[k] instanceof Date) o[k] = U.isoData(op.campos[k]); }); };
      if (c.campos) fix(c.campos);
      return c;
    });
  }

  // ======================= API pública =======================
  const DS = {
    COLS, aplicarOps,
    modo: () => cfg().MODO || 'xlsx',
    temServidor: () => DS.modo() !== 'xlsx',

    async login(usuario, senha) {
      const senha_hash = U.hashSenha(usuario, senha);
      if (DS.temServidor()) {
        const out = await chamar({ acao: 'login', usuario, senha_hash });
        return { usuario: out.usuario, token: out.token };
      }
      const dados = await XL.ler();
      const u = dados.Usuarios.find(x => String(x.usuario).trim().toLowerCase() === String(usuario).trim().toLowerCase());
      if (!u || u.senha_hash !== senha_hash) throw new Error('Usuário ou senha incorretos.');
      const st = String(u.status || 'ativo').toLowerCase();
      if (st !== 'ativo') throw new Error(st === 'pendente' ? 'Cadastro aguardando aprovação do administrador.' : 'Usuário bloqueado.');
      return { usuario: { usuario: u.usuario, nome: u.nome, email: u.email, nivel: +u.nivel || 3 }, token: null };
    },

    async registrar({ usuario, senha, nome, email }) {
      const reg = { usuario, senha_hash: U.hashSenha(usuario, senha), nome, email };
      if (DS.temServidor()) return chamar(Object.assign({ acao: 'registrar' }, reg));
      // modo xlsx: não há onde gravar -> devolve a linha para o administrador incluir na aba Usuarios
      return { ok: true, offline: true, linha: [usuario, reg.senha_hash, nome, email, 3, 'pendente', U.fmtData(new Date())] };
    },

    async carregar() {
      if (DS.temServidor()) return deServidor(await chamar({ acao: 'dados' }));
      return XL.ler();
    },

    // ops: lista de operações (ver aplicarOps). Retorna os dados atualizados.
    async salvar(ops, dadosAtuais) {
      const sess = U.Sessao.ler() || {};
      const quem = (sess.usuario && sess.usuario.usuario) || '';
      ops.forEach(o => { o.usuario = quem; o.quando = U.agoraTexto(); });
      if (DS.temServidor()) {
        await chamar({ acao: 'salvar', ops: serializarOps(ops) });
        return DS.carregar();
      }
      XL.guardarOps(serializarOps(ops));
      return aplicarOps(dadosAtuais, ops);
    },

    // ----- só modo xlsx -----
    pendentes: () => DS.temServidor() ? 0 : XL.opsPendentes().length,
    descartarPendentes: () => XL.descartarOps(),
    baixarExcel(dados, limparPendentes) { XL.exportar(dados, 'bd_gestao.xlsx'); if (limparPendentes) XL.descartarOps(); },
    async usarArquivo(file) {
      const buf = await file.arrayBuffer();
      sessionStorage.setItem('painel_xlsx_upload', b64.de(buf));
    },
    esquecerArquivo() { sessionStorage.removeItem('painel_xlsx_upload'); },
    usandoArquivoLocal: () => !!sessionStorage.getItem('painel_xlsx_upload')
  };
  g.DS = DS;
})(window);
