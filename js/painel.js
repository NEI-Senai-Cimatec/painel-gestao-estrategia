/* Painel da Gestão da Estratégia — interface. Todos os números vêm da planilha. */
(function () {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const { esc, fmtData, isoData, pct } = U;

  const S = {
    dados: null, inis: [], hoje: U.hoje(),
    filtro: { classe: 'todos', negocio: 'todos', status: 'todos', busca: '' },
    selecionada: null, ordem: { campo: 'id', asc: true },
    sessao: U.Sessao.ler() || {}, statusChart: null
  };
  const nivel = () => +((S.sessao.usuario || {}).nivel || 3);
  const podeEditar = () => nivel() <= 2;
  const ehAdmin = () => nivel() === 1;

  // ============================ util UI ============================
  function toast(msg, tipo) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast show ' + (tipo || '');
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = 'toast'; }, 3500);
  }
  const carregando = on => $('#loading').classList.toggle('show', !!on);
  function abrirModal(titulo, html, aoAbrir) {
    $('#alertModalTitle').textContent = titulo;
    $('#alertModalBody').innerHTML = html;
    $('#alertModal').classList.add('open'); $('#alertModal').setAttribute('aria-hidden', 'false');
    if (aoAbrir) aoAbrir($('#alertModalBody'));
  }
  function fecharModal() { $('#alertModal').classList.remove('open'); $('#alertModal').setAttribute('aria-hidden', 'true'); }
  function confirmar(titulo, texto) {
    return new Promise(res => {
      abrirModal(titulo, `<p style="margin-bottom:18px">${texto}</p>
        <div class="modal-acoes"><button class="header-btn refresh" data-r="0">Cancelar</button>
        <button class="header-btn pdf" data-r="1">Confirmar</button></div>`, body => {
        $$('button[data-r]', body).forEach(b => b.addEventListener('click', () => { fecharModal(); res(b.dataset.r === '1'); }));
      });
    });
  }
  const badge = st => `<span class="status-badge ${M.CLASSE[st]}" title="${esc(st)}"></span>`;
  const legendaHtml = (tipo) => '<div class="legend-title">Legenda:</div>' + M.STATUS.map(s => tipo === 'chart'
    ? `<div class="chart-legend-item"><div class="chart-legend-circle" style="background-color:${M.COR[s]}"></div><span>${s}</span></div>`
    : `<div class="legend-item"><span class="${tipo} ${M.CLASSE[s]}"></span><span>${s}</span></div>`).join('');
  const complexClasse = c => ({ 'Alta': 'alta', 'Média': 'media', 'Baixa': 'baixa' }[c] || 'media');
  const statusPill = st => `<span class="status-pill ${M.CLASSE[st]}">${esc(st)}</span>`;

  // ============================ dados ============================
  const CACHE = 'painel_cache_dados';
  const COLS_DATA = ['Data de Início', 'Data Final', 'Data de Conclusão', 'Última atualização', 'criado_em'];
  function lerCache() {
    try {
      const d = JSON.parse(sessionStorage.getItem(CACHE) || 'null'); if (!d) return null;
      Object.values(d).forEach(aba => Array.isArray(aba) && aba.forEach(o => COLS_DATA.forEach(c => { if (o[c]) o[c] = U.parseData(new Date(o[c])); })));
      return d;
    } catch (e) { return null; }
  }
  function gravarCache(d) { try { sessionStorage.setItem(CACHE, JSON.stringify(d, (k, v) => k.startsWith('_') ? undefined : v)); } catch (e) { } }
  async function carregar() {
    const cache = !S.dados && lerCache();
    if (cache) { S.dados = cache; recalcular(); atualizarBarraDados(); $('#dataOrigem').insertAdjacentHTML('beforeend', ' · <i>atualizando…</i>'); }
    else carregando(true);
    try {
      S.dados = await DS.carregar();
      gravarCache(S.dados);
      recalcular();
      atualizarBarraDados();
    } catch (e) {
      console.error(e);
      if (e.sessao) { U.Sessao.sair(); location.replace('index.html'); return; }
      if (e.message === 'SEM_ARQUIVO') {
        $('#dataOrigem').innerHTML = `<i class="fas fa-triangle-exclamation"></i> Não consegui abrir a planilha (${esc(e.detalhe || '')}). ` +
          `Use <b>Abrir planilha</b> ou rode o painel por um servidor (veja o README).`;
        toast('Planilha não encontrada — use "Abrir planilha".', 'erro');
      } else toast(e.message || 'Erro ao carregar os dados', 'erro');
    } finally { carregando(false); }
  }
  function recalcular() {
    S.hoje = U.hoje();
    S.inis = M.montarIniciativas(S.dados.Entregas, S.hoje);
    if (!S.selecionada || !S.inis.find(i => i.no === S.selecionada)) S.selecionada = S.inis.length ? S.inis[0].no : null;
    montarOpcoesFiltros();
    renderTudo();
  }
  function filtradas(usarStatus) {
    const f = S.filtro, b = f.busca.trim().toLowerCase();
    return S.inis.filter(i =>
      (f.classe === 'todos' || i.classificacao === f.classe) &&
      (f.negocio === 'todos' || i.negocio === f.negocio) &&
      (!usarStatus || f.status === 'todos' || i.status === f.status) &&
      (!usarStatus || !b || [i.nome, i.owner, i.sponsor, i.negocio].some(x => String(x).toLowerCase().includes(b))));
  }
  async function salvar(ops, msg) {
    carregando(true);
    try {
      S.dados = await DS.salvar(ops, S.dados);
      gravarCache(S.dados);
      recalcular(); atualizarBarraDados();
      toast(msg || 'Alteração salva.', 'ok');
      return true;
    } catch (e) {
      console.error(e); toast(e.message || 'Erro ao salvar', 'erro'); return false;
    } finally { carregando(false); }
  }
  function atualizarBarraDados() {
    const modo = DS.modo();
    const origem = modo === 'gas' ? 'Google Sheets (Apps Script)' : modo === 'api' ? 'Servidor local (Excel)'
      : (DS.usandoArquivoLocal() ? 'Planilha aberta deste computador' : (PAINEL_CONFIG.XLSX_URL.startsWith('http') ? 'Google Sheets publicado' : PAINEL_CONFIG.XLSX_URL));
    const ne = S.dados ? S.dados.Entregas.length : 0;
    $('#dataOrigem').innerHTML = `<i class="fas fa-database"></i> ${esc(origem)} · ${S.inis.length} iniciativas · ${ne} entregas · referência ${fmtData(S.hoje)}`;
    const p = DS.pendentes();
    $('#pendentesInfo').classList.toggle('d-none', !p);
    $('#pendentesInfo').textContent = p ? `${p} alteração(ões) só neste navegador` : '';
    $('#btnBaixarBase').classList.toggle('d-none', modo !== 'xlsx');
    $('#btnDescartar').classList.toggle('d-none', !p);
    $('#lblArquivo').classList.toggle('d-none', modo !== 'xlsx');
  }

  // ============================ filtros ============================
  function montarOpcoesFiltros() {
    const uniq = arr => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
    const classes = uniq(S.inis.map(i => i.classificacao));
    const negocios = uniq(S.inis.map(i => i.negocio));
    const fill = (sel, rotulo, vals, atual) => {
      sel.innerHTML = `<option value="todos">${rotulo}: Todos</option>` + vals.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
      sel.value = vals.includes(atual) ? atual : 'todos';
    };
    $$('.f-class').forEach(s => fill(s, 'Classificação', classes, S.filtro.classe));
    $$('.f-neg').forEach(s => fill(s, 'Negócio/Núcleo', negocios, S.filtro.negocio));
    $$('.f-status').forEach(s => fill(s, 'Status', M.STATUS, S.filtro.status));
    if (!classes.includes(S.filtro.classe)) S.filtro.classe = 'todos';
    if (!negocios.includes(S.filtro.negocio)) S.filtro.negocio = 'todos';
  }
  function ligarFiltros() {
    const sync = (cls, chave) => $$(cls).forEach(sel => sel.addEventListener('change', () => {
      S.filtro[chave] = sel.value; $$(cls).forEach(o => { o.value = sel.value; }); renderTudo();
    }));
    sync('.f-class', 'classe'); sync('.f-neg', 'negocio'); sync('.f-status', 'status');
    $('#buscaIniciativa').addEventListener('input', e => { S.filtro.busca = e.target.value; renderIniciativas(); });
  }

  // ============================ render geral ============================
  function renderTudo() {
    renderResumo(); renderIniciativas(); renderSeletorIniciativa(); renderDetalhe();
    renderRelatorios(); renderAlertas(); preencherCadastroOpcoes(); renderUsuarios();
    const nA = S.inis.filter(i => i.status === 'Atrasada' || i.status === 'Em risco').length;
    $('#nav-alertas').textContent = nA || '';
  }

  // ---------------- Resumo executivo ----------------
  function renderResumo() {
    const lista = filtradas(false);
    const r = M.resumo(lista);
    $('#kpi-total').textContent = r.n;
    $('#kpi-andamento').textContent = pct(r.pct['Em andamento']);
    $('#kpi-risco').textContent = pct(r.pct['Em risco']);
    $('#kpi-concluida').textContent = pct(r.pct['Concluída'] + r.pct['Concluída com atraso']);
    $('#kpi-atrasada').textContent = pct(r.pct['Atrasada']);
    $$('.status-card').forEach(c => { c.title = ''; });
    const t = (id, s) => { $(id).parentElement.title = `${r.cont[s]} iniciativa(s)`; };
    t('#kpi-andamento', 'Em andamento'); t('#kpi-risco', 'Em risco'); t('#kpi-atrasada', 'Atrasada');
    $('#kpi-concluida').parentElement.title = `${r.cont['Concluída'] + r.cont['Concluída com atraso']} iniciativa(s)`;

    desenharBolhas(lista);
    desenharRosca(r);

    const nA = r.classes['Audaciosa'] || 0, nE = r.classes['Estratégica'] || 0, tot = nA + nE;
    const pA = tot ? Math.round(nA / tot * 100) : 0, pE = tot ? 100 - pA : 0;
    $('#stackedClass').setAttribute('aria-label', `Classificação: Audaciosa ${pA}%, Estratégica ${pE}%`);
    $('#stackedClass').innerHTML =
      (pA ? `<div class="stacked-segment audaciosa" style="width:${pA}%" title="${nA} iniciativa(s)"><span class="stacked-label">${pA}%</span></div>` : '') +
      (pE ? `<div class="stacked-segment estrategica" style="width:${pE}%" title="${nE} iniciativa(s)"><span class="stacked-label">${pE}%</span></div>` : '');
    $('#stackedCaption').innerHTML = `<span><strong>Audaciosa</strong> ${nA}</span><span><strong>Estratégica</strong> ${nE}</span>`;
  }

  function textoBolha(i, tipo) {
    switch (tipo) {
      case 'progresso': return pct(i.progresso);
      case 'tempo': return pct(i.tempo);
      case 'iniciativa': return i.abrev;
      case 'owner': return i.owner.split(' ')[0];
      case 'nenhum': return '';
      default: return String(i.total);
    }
  }
  let plotlyPromessa = null;
  function carregarPlotly() {
    if (window.Plotly) return Promise.resolve();
    if (!plotlyPromessa) plotlyPromessa = new Promise((ok, falha) => {
      const sc = document.createElement('script'); sc.src = 'assets/vendor/plotly-basic.min.js';
      sc.onload = ok; sc.onerror = falha; document.head.appendChild(sc);
    });
    return plotlyPromessa;
  }
  function desenharBolhas(lista) {
    const el = $('#graficoBolhas'); if (!el) return;
    if (!window.Plotly) {
      if (!el.innerHTML) el.innerHTML = '<div class="grafico-carregando"><div class="spinner"></div> Carregando gráfico…</div>';
      carregarPlotly().then(() => { el.innerHTML = ''; desenharBolhas(filtradas(false)); }).catch(() => { el.innerHTML = '<p class="vazio">Não foi possível carregar o gráfico.</p>'; });
      return;
    }
    const tipo = $('#textoBolhas').value;
    const tracos = M.STATUS.map(st => {
      const d = lista.filter(i => i.status === st);
      if (!d.length) return null;
      return {
        x: d.map(i => Math.max(-0.08, i.tempo)), y: d.map(i => i.progresso), customdata: d.map(i => i.no),
        mode: 'markers+text', name: st, showlegend: false,
        marker: { size: d.map(i => Math.max(14, i.total * 8)), color: M.COR[st], opacity: 0.7, line: { color: M.COR[st], width: 2 } },
        text: d.map(i => textoBolha(i, tipo)), textposition: 'middle center', textfont: { color: 'white', size: 12 },
        hovertext: d.map(i => `<b>${esc(i.nome)}</b><br>Entregas: ${i.concluidas}/${i.total}<br>Progresso: ${pct(i.progresso)}<br>` +
          `Tempo decorrido: ${pct(i.tempo)}<br>Owner: ${esc(i.owner)}<br>Status: ${st}<br><i>clique para detalhar</i>`),
        hovertemplate: '%{hovertext}<extra></extra>'
      };
    }).filter(Boolean);
    const maxX = Math.max(1.2, ...lista.map(i => i.tempo)) + 0.15;
    const layout = {
      font: { family: 'Segoe UI, Tahoma, Geneva, Verdana, sans-serif', color: '#333', size: 12 },
      xaxis: { title: { text: 'Tempo Decorrido', font: { color: '#1a2a6c', size: 13 } }, gridcolor: 'rgba(26,42,108,0.10)', zeroline: true,
        zerolinecolor: 'rgba(26,42,108,0.14)', linecolor: 'rgba(26,42,108,0.18)', range: [-0.15, maxX], tickformat: '.0%' },
      yaxis: { title: { text: 'Progresso', font: { color: '#1a2a6c', size: 13 } }, gridcolor: 'rgba(26,42,108,0.10)', zeroline: true,
        zerolinecolor: 'rgba(26,42,108,0.14)', linecolor: 'rgba(26,42,108,0.18)', range: [-0.1, 1.12], tickformat: '.0%' },
      shapes: [
        { type: 'line', x0: 1, x1: 1, y0: -0.1, y1: 1.12, line: { color: 'rgba(255,152,0,0.55)', dash: 'dot', width: 1.5 } },
        { type: 'line', x0: PAINEL_CONFIG.RISCO_TEMPO_MIN ?? 0.7, x1: PAINEL_CONFIG.RISCO_TEMPO_MIN ?? 0.7, y0: -0.1, y1: PAINEL_CONFIG.RISCO_PROGRESSO_MAX ?? 0.5,
          line: { color: 'rgba(255,193,7,0.6)', dash: 'dot', width: 1.5 } }
      ],
      margin: { l: 60, r: 20, t: 10, b: 60 }, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      height: 520, hovermode: 'closest', hoverdistance: 10
    };
    Plotly.react(el, tracos, layout, { responsive: true, displayModeBar: false, displaylogo: false });
    if (!el._clique) {
      el._clique = true;
      el.on('plotly_click', ev => { const no = ev.points && ev.points[0] && ev.points[0].customdata; if (no) abrirDetalhe(no); });
    }
  }
  function desenharRosca(r) {
    const vals = M.STATUS.map(s => Math.round(r.pct[s] * 100));
    const cores = M.STATUS.map(s => M.COR[s] + '99');
    if (S.statusChart) {
      S.statusChart.data.datasets[0].data = vals; S.statusChart.$cont = r.cont; S.statusChart.update(); return;
    }
    const rotulo = {
      id: 'rotuloRosca', afterDraw(chart) {
        const { ctx, data } = chart; const meta = chart.getDatasetMeta(0);
        meta.data.forEach((el, i) => {
          const v = data.datasets[0].data[i]; if (!v) return;
          const { x, y } = el.tooltipPosition();
          ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 12px Arial'; ctx.fillStyle = '#fff';
          ctx.fillText(`${v}%`, x, y); ctx.restore();
        });
      }
    };
    S.statusChart = new Chart($('#statusChart').getContext('2d'), {
      type: 'doughnut',
      data: { labels: M.STATUS, datasets: [{ data: vals, backgroundColor: cores, borderWidth: 0 }] },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '45%',
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.label}: ${c.raw}% (${(S.statusChart.$cont || {})[c.label] ?? ''})` } } }
      },
      plugins: [rotulo]
    });
    S.statusChart.$cont = r.cont;
  }

  // ---------------- Iniciativas ----------------
  function ordenar(lista) {
    const { campo, asc } = S.ordem, ordSt = s => M.STATUS.indexOf(s);
    return lista.slice().sort((a, b) => {
      let va = a[campo], vb = b[campo];
      if (campo === 'status') { va = ordSt(va); vb = ordSt(vb); }
      const r = typeof va === 'number' ? va - vb : String(va).localeCompare(String(vb), 'pt');
      return asc ? r : -r;
    });
  }
  function renderIniciativas() {
    const lista = ordenar(filtradas(true));
    const barra = i => `<div class="progress-bar-small"><div class="progress-fill-small ${M.CLASSE[i.status]}" style="width:${Math.round(i.progresso * 100)}%"></div></div>`;
    $('#tb-modelo1').innerHTML = lista.map(i => `
      <tr data-no="${i.no}" title="Clique para ver o detalhamento">
        <td>${i.id}</td><td>${esc(i.nome)}</td><td>${esc(i.negocio)}</td><td>${esc(i.sponsor)}</td><td>${esc(i.owner)}</td>
        <td>${i.total}</td><td class="percentage-cell">${pct(i.progresso)}</td>
        <td class="farol-cell">${badge(i.status)}<span class="farol-txt">${esc(i.status)}</span></td>
      </tr>`).join('') || '<tr><td colspan="8" class="vazio">Nenhuma iniciativa com esses filtros.</td></tr>';
    $('#tb-modelo2').innerHTML = lista.map(i => `
      <tr data-no="${i.no}" title="Clique para ver o detalhamento">
        <td>${i.id}</td><td>${esc(i.nome)}</td><td>${esc(i.sponsor)}</td><td>${i.total}</td>
        <td>${i.cont['Em andamento'] + i.cont['Em risco']}</td><td>${i.cont['Atrasada']}</td>
        <td>${i.cont['Concluída'] + i.cont['Concluída com atraso']}</td>
        <td class="progress-cell">${barra(i)}${badge(i.status)}${pct(i.progresso)}</td>
      </tr>`).join('') || '<tr><td colspan="8" class="vazio">Nenhuma iniciativa com esses filtros.</td></tr>';
    $('#cont-modelo1').textContent = $('#cont-modelo2').textContent = `(${lista.length})`;
    $$('.initiatives-table th[data-ord]').forEach(th => {
      th.classList.toggle('ord-asc', th.dataset.ord === S.ordem.campo && S.ordem.asc);
      th.classList.toggle('ord-desc', th.dataset.ord === S.ordem.campo && !S.ordem.asc);
    });
  }

  // ---------------- Detalhamento ----------------
  function renderSeletorIniciativa() {
    const lista = filtradas(false);
    const sel = $('#selIniciativa');
    sel.innerHTML = lista.map(i => `<option value="${i.no}">${i.id} — ${esc(i.nome)}</option>`).join('') || '<option value="">(nenhuma)</option>';
    if (lista.find(i => i.no === S.selecionada)) sel.value = S.selecionada;
    else if (lista.length) { S.selecionada = lista[0].no; sel.value = S.selecionada; }
  }
  function abrirDetalhe(no) {
    S.selecionada = +no;
    if (!filtradas(false).find(i => i.no === S.selecionada)) {
      S.filtro.classe = 'todos'; S.filtro.negocio = 'todos'; $$('.f-class,.f-neg').forEach(s => { s.value = 'todos'; });
      renderTudo();
    }
    renderSeletorIniciativa(); renderDetalhe(); mostrarView('detalhamento');
  }
  function renderDetalhe() {
    const i = S.inis.find(x => x.no === S.selecionada);
    if (!i) { $('#det-titulo').textContent = 'Nenhuma iniciativa'; $('#tb-entregas').innerHTML = ''; return; }
    $('#det-titulo').textContent = i.nome;
    $('#det-inicio').textContent = fmtData(i.inicio);
    $('#det-fim').textContent = fmtData(i.fim);
    const cx = $('#det-complex'); cx.textContent = i.complexidade || '—'; cx.className = 'complexity-badge ' + complexClasse(i.complexidade);
    const st = $('#det-status'); st.textContent = i.status; st.className = 'complexity-badge st-' + M.CLASSE[i.status];
    const linha = (rot, val) => `<div class="info-row"><span class="info-label">${rot}:</span><span>${esc(val) || '<i class="nd">não informado</i>'}</span></div>`;
    $('#det-info').innerHTML = linha('Sponsor', i.sponsor) + linha('Owner', i.owner) + linha('Classificação', i.classificacao) +
      linha('Negócio/Núcleo', i.negocio) + linha('Diretoria', i.diretoria) + linha('Linha de Atuação', i.linha) +
      linha('Objetivo', i.objetivo) + linha('Descrição', i.descricao);
    $('#det-prog-txt').textContent = `${i.concluidas}/${i.total} · ${pct(i.progresso)}`;
    $('#det-prog-bar').style.width = `${Math.min(100, Math.round(i.progresso * 100))}%`;
    $('#det-prog-bar').className = 'progress-fill st-' + M.CLASSE[i.status];
    $('#det-tempo-txt').textContent = pct(i.tempo);
    $('#det-tempo-bar').style.width = `${Math.max(0, Math.min(100, Math.round(i.tempo * 100)))}%`;
    $('#det-resumo-status').innerHTML = M.STATUS.map(s =>
      `<div class="status-item"><span class="status-badge-small ${M.CLASSE[s]}"></span><span>${s}: ${i.cont[s]}</span></div>`).join('');

    const editor = podeEditar();
    $('#tb-entregas').innerHTML = i.entregas.map(e => `
      <tr>
        <td>${esc(e['ID Entrega'])}</td><td>${esc(e['Principais Entregas'])}</td><td>${esc(e['Responsável'])}</td>
        <td>${fmtData(e['Data de Início'])}</td><td>${fmtData(e['Data Final'])}${e['Reprogramações'] ? ` <span class="reprog" title="Prazo alterado ${e['Reprogramações']}x">↻${e['Reprogramações']}</span>` : ''}</td>
        <td>${fmtData(e['Data de Conclusão'])}</td><td>${esc(e._status)}</td>
        <td><span class="farol-badge" style="background-color:${M.COR[e._status]}"></span></td>
        ${editor ? `<td><div class="action-buttons">
          <button class="action-btn" data-acao="concluir" data-id="${esc(e['ID Entrega'])}" title="${e['Data de Conclusão'] ? 'Reabrir' : 'Marcar como concluída hoje'}"><i class="fas ${e['Data de Conclusão'] ? 'fa-rotate-left' : 'fa-check'}"></i></button>
          <button class="action-btn" data-acao="editar" data-id="${esc(e['ID Entrega'])}" title="Editar"><i class="fas fa-edit"></i></button>
          <button class="action-btn" data-acao="excluir" data-id="${esc(e['ID Entrega'])}" title="Excluir"><i class="fas fa-trash"></i></button>
        </div></td>` : ''}
      </tr>`).join('');

    const coms = (S.dados.Comentarios || []).filter(c => +c['No.'] === i.no);
    const hist = (S.dados.Historico || []).filter(h => +h['No.'] === i.no).slice(-8).reverse();
    $('#det-comentarios').innerHTML = coms.map(c => `<li><span class="c-meta">${esc(c['Data/hora'])} · ${esc(c['Usuário'])}</span>${esc(c['Comentário'])}</li>`).join('') +
      (hist.length ? `<li class="hist"><span class="c-meta">Últimas alterações</span>${hist.map(h =>
        `${esc(h['Data/hora'])} · ${esc(h['Usuário'])} · ${esc(h['ID Entrega'])} ${esc(h['Campo'])}: ${esc(h['Valor anterior'])} → ${esc(h['Valor novo'])}`).join('<br>')}</li>` : '');
  }

  function formEntregaHtml(e) {
    e = e || {};
    return `<form id="formEntrega" class="form-grid">
      <label class="campo largo">Entrega *<textarea name="Principais Entregas" rows="2" required>${esc(e['Principais Entregas'] || '')}</textarea></label>
      <label class="campo">Responsável<input name="Responsável" list="dl_pessoas" value="${esc(e['Responsável'] || '')}"></label>
      <label class="campo">Apoio<input name="Apoio" list="dl_pessoas" value="${esc(e['Apoio'] || '')}"></label>
      <label class="campo">Data de Início *<input type="date" name="Data de Início" required value="${isoData(e['Data de Início'])}"></label>
      <label class="campo">Data Final (prazo) *<input type="date" name="Data Final" required value="${isoData(e['Data Final'])}"></label>
      <label class="campo">Data de Conclusão<input type="date" name="Data de Conclusão" value="${isoData(e['Data de Conclusão'])}"></label>
      <div class="campo nota">Preencha a data de conclusão quando a entrega for finalizada. Alterar o prazo conta como reprogramação e fica no histórico.</div>
      <label class="campo largo">Comentário da entrega<input name="Comentários" value="${esc(e['Comentários'] || '')}"></label>
      <div class="modal-acoes largo"><button type="button" class="header-btn refresh" data-close="1">Cancelar</button>
      <button type="submit" class="header-btn excel"><i class="fas fa-save"></i> Salvar</button></div></form>`;
  }
  function lerForm(form) {
    const o = {}; new FormData(form).forEach((v, k) => { o[k] = String(v).trim(); }); return o;
  }
  function validarDatas(o) {
    if (o['Data de Início'] && o['Data Final'] && o['Data Final'] < o['Data de Início']) { toast('A Data Final não pode ser antes da Data de Início.', 'erro'); return false; }
    return true;
  }
  async function acaoEntrega(acao, id) {
    const i = S.inis.find(x => x.no === S.selecionada); if (!i) return;
    const e = i.entregas.find(x => x['ID Entrega'] === id);
    if (acao === 'concluir') {
      const valor = e['Data de Conclusão'] ? '' : isoData(S.hoje <= new Date() ? new Date() : S.hoje);
      await salvar([{ tipo: 'atualizar', no: i.no, id, campos: { 'Data de Conclusão': valor } }], valor ? 'Entrega concluída.' : 'Entrega reaberta.');
    } else if (acao === 'editar') {
      abrirModal(`Editar ${id} — ${i.abrev}`, formEntregaHtml(e), body => {
        $('#formEntrega', body).addEventListener('submit', async ev => {
          ev.preventDefault(); const o = lerForm(ev.target); if (!validarDatas(o)) return;
          fecharModal(); await salvar([{ tipo: 'atualizar', no: i.no, id, campos: o }], 'Entrega atualizada.');
        });
      });
    } else if (acao === 'excluir') {
      if (await confirmar('Excluir entrega', `Excluir <b>${esc(id)}</b> — ${esc(e['Principais Entregas'])}?`))
        await salvar([{ tipo: 'excluir', no: i.no, id }], 'Entrega excluída.');
    }
  }
  function novaEntrega() {
    const i = S.inis.find(x => x.no === S.selecionada); if (!i) return;
    abrirModal(`Nova entrega — ${i.abrev}`, formEntregaHtml({ 'Responsável': i.owner }), body => {
      $('#formEntrega', body).addEventListener('submit', async ev => {
        ev.preventDefault(); const o = lerForm(ev.target); if (!validarDatas(o)) return;
        const prox = Math.max(0, ...i.entregas.map(x => parseInt(String(x['ID Entrega']).replace(/\D/g, ''), 10) || 0)) + 1;
        const base = Object.assign({}, i.entregas[0]);
        ['_status', 'Data de Conclusão', 'Reprogramações', 'Última atualização', 'Comentários'].forEach(k => delete base[k]);
        const linha = Object.assign(base, o, { 'ID Entrega': 'E' + String(prox).padStart(3, '0') });
        fecharModal(); await salvar([{ tipo: 'incluir', linhas: [paraEnvio(linha)] }], 'Entrega incluída.');
      });
    });
  }
  const paraEnvio = o => { const r = {}; Object.keys(o).forEach(k => { if (!k.startsWith('_')) r[k] = o[k] instanceof Date ? isoData(o[k]) : o[k]; }); return r; };

  // ---------------- Relatórios ----------------
  function renderRelatorios() {
    const lista = filtradas(true);
    $('#cont-relatorios').textContent = `${lista.length} iniciativa(s)`;
    $('#relatorios-lista').innerHTML = lista.map(i => {
      const areas = String(i.areasFoco || '').split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
      const pp = Math.round(i.progresso * 100), pt = Math.max(0, Math.min(100, Math.round(i.tempo * 100)));
      return `
      <div class="relatorio-item">
        <div class="relatorio-header">
          <h2>${i.id} — ${esc(i.nome)}</h2>
          <div class="relatorio-meta">
            <div class="meta-item"><span class="meta-label">Classificação:</span><span class="meta-value">${esc(i.classificacao)}</span></div>
            <div class="meta-item"><span class="meta-label">Negócio/Núcleo:</span><span class="meta-value">${esc(i.negocio)}</span></div>
            <div class="meta-item"><span class="meta-label">Sponsor:</span><span class="meta-value">${esc(i.sponsor)}</span></div>
            <div class="meta-item"><span class="meta-label">Owner:</span><span class="meta-value">${esc(i.owner)}</span></div>
          </div>
          <div class="relatorio-meta">
            <div class="meta-item"><span class="meta-label">Linha de Atuação:</span><span class="meta-value">${esc(i.linha)}</span></div>
            <div class="meta-item"><span class="meta-label">Início:</span><span class="meta-value">${fmtData(i.inicio)}</span></div>
            <div class="meta-item"><span class="meta-label">Conclusão:</span><span class="meta-value">${fmtData(i.fim)}</span></div>
            <div class="meta-item"><span class="meta-label">Complexidade:</span><span class="complexity-badge ${complexClasse(i.complexidade)}">${esc(i.complexidade)}</span></div>
            <div class="meta-item"><span class="meta-label">Status:</span>${statusPill(i.status)}</div>
          </div>
        </div>
        <div class="relatorio-content">
          <div class="relatorio-section"><h3>Objetivo Estratégico</h3><p>${esc(i.objetivoEstrategico).replace(/\n/g, '<br>') || '<i class="nd">Não informado na planilha</i>'}</p></div>
          <div class="relatorio-section"><h3>Objetivo da Iniciativa</h3><p>${esc(i.objetivo) || '<i class="nd">Não informado</i>'}</p></div>
          <div class="relatorio-section"><h3>Descrição</h3><p>${esc(i.descricao) || '<i class="nd">Não informado</i>'}</p></div>
          <div class="relatorio-section"><h3>Áreas de Foco Estratégico</h3>${areas.length ? `<ul>${areas.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : '<p><i class="nd">Não informado</i></p>'}</div>
          <div class="relatorio-section">
            <h3>Progresso e Cronograma</h3>
            <div class="progress-container"><div class="progress-label"><span>Progresso Geral (${i.concluidas}/${i.total} entregas)</span><span>${pp}%</span></div>
              <div class="progress-bar"><div class="progress-fill st-${M.CLASSE[i.status]}" style="width:${pp}%"></div></div></div>
            <div class="timeline-container">
              <div class="progress-label"><span>Tempo decorrido</span><span>${pct(i.tempo)}</span></div>
              <div class="timeline-bar"><div class="timeline-segment" style="width:${pt}%; left:0; background-color:${M.COR[i.status]}"></div>
                <div class="timeline-segment" style="width:${100 - pt}%; left:${pt}%; background-color:#e9ecef"></div></div>
              <div class="timeline-labels"><span>Início: ${U.fmtMesAno(i.inicio)}</span><span>Conclusão: ${U.fmtMesAno(i.fim)}</span></div>
            </div>
          </div>
          <div class="relatorio-section largo">
            <h3>Entregas</h3>
            <div class="entregas-table-container"><table class="entregas-table">
              <thead><tr><th>ID</th><th>Entrega</th><th>Responsável</th><th>Início</th><th>Fim</th><th>Conclusão</th><th>Status</th><th>Farol</th></tr></thead>
              <tbody>${i.entregas.map(e => `<tr><td>${esc(e['ID Entrega'])}</td><td>${esc(e['Principais Entregas'])}</td><td>${esc(e['Responsável'])}</td>
                <td>${fmtData(e['Data de Início'])}</td><td>${fmtData(e['Data Final'])}</td><td>${fmtData(e['Data de Conclusão'])}</td><td>${esc(e._status)}</td>
                <td><span class="farol-badge" style="background-color:${M.COR[e._status]}"></span></td></tr>`).join('')}</tbody>
            </table></div>
          </div>
          <div class="relatorio-section largo"><h3>Status das Entregas</h3><div class="status-summary">
            ${M.STATUS.map(s => `<div class="status-item"><span class="status-badge-small ${M.CLASSE[s]}"></span><span>${s}: ${i.cont[s]}</span></div>`).join('')}
          </div></div>
        </div>
      </div>`;
    }).join('') || '<p class="vazio">Nenhuma iniciativa com esses filtros.</p>';
  }

  // ---------------- Alertas ----------------
  function itemAlerta(i, modo) {
    let meta = '', barra = '';
    const pill = `<span class="pill"><span class="dot ${({ 'Em andamento': 'dot-blue', 'Em risco': 'dot-yellow', 'Atrasada': 'dot-orange', 'Concluída': 'dot-green', 'Concluída com atraso': 'dot-green', 'Planejada': 'dot-gray' })[i.status]}"></span>${i.status}</span>`;
    if (modo === 'ini') {
      meta = `${pill}<span class="pill">${i.total} entregas</span><span class="pill">Fim: ${fmtData(i.fim)}</span>`;
      barra = `<div class="alert-progress"><div class="mini-bar"><div class="mini-fill ${M.CLASSE[i.status]}" style="width:${Math.round(i.progresso * 100)}%"></div></div><div class="pct">${pct(i.progresso)}</div></div>`;
    } else if (modo === 'conc') {
      meta = `${pill}<span class="pill">${i.total} entregas</span><span class="pill">Concluída em ${fmtData(i.ultimaConclusao)}</span>`;
      barra = `<div class="alert-progress"><div class="mini-bar"><div class="mini-fill ${M.CLASSE[i.status]}" style="width:100%"></div></div><div class="pct">100%</div></div>`;
    } else if (modo === 'eng') {
      meta = `${pill}<span class="pill">${i.diasSemAtualizacao ?? '–'} dias</span><span class="pill">Última: ${fmtData(i.ultimaAtualizacao) || '—'}</span>`;
    } else if (modo === 'replan') {
      meta = `${pill}<span class="pill">${i.replanQtd}/${i.total} ${S.alertas.temHistorico ? 'reprogram.' : 'c/ atraso'}</span>`;
      barra = `<div class="alert-progress"><div class="mini-bar"><div class="mini-fill ${M.CLASSE[i.status]}" style="width:${Math.round(i.replanTaxa * 100)}%"></div></div><div class="pct">${pct(i.replanTaxa)}</div></div>`;
    }
    return `<li class="alert-item" data-no="${i.no}" title="Clique para detalhar"><div class="alert-item-main"><div class="alert-item-title" title="${esc(i.nome)}">${esc(i.nome)}</div>
      <div class="alert-item-meta">${meta}</div></div>${barra}</li>`;
  }
  function renderAlertas() {
    const a = S.alertas = M.alertas(filtradas(false), S.hoje);
    const put = (id, lista, modo) => {
      $(id).innerHTML = lista.slice(0, 3).map(i => itemAlerta(i, modo)).join('') ||
        '<li class="alert-item"><div class="alert-item-main"><div class="alert-item-title">Nenhuma iniciativa</div></div></li>';
    };
    put('#list-atrasadas', a.atrasadas, 'ini'); put('#list-concluidas', a.concluidas, 'conc'); put('#list-risco', a.risco, 'ini');
    put('#list-engajamento', a.engajamento, 'eng'); put('#list-replanejamento', a.replanejamento, 'replan');
    $('#n-atrasadas').textContent = a.atrasadas.length; $('#n-concluidas').textContent = a.concluidas.length; $('#n-risco').textContent = a.risco.length;
    $('#sub-risco').innerHTML = `Top 3 — progresso &lt; ${pct(PAINEL_CONFIG.RISCO_PROGRESSO_MAX ?? 0.5)} com ≥ ${pct(PAINEL_CONFIG.RISCO_TEMPO_MIN ?? 0.7)} do prazo`;
    $('#sub-replan').textContent = a.temHistorico ? 'Prazos alterados / total de entregas' : 'Sem histórico de reprogramação ainda — usando entregas com atraso';
    const v = Math.round(a.aderencia * 100);
    $('#aderencia-value').textContent = `${v}%`;
    $('#aderencia-caption').textContent = `${a.noPrazo} de ${a.baseAderencia} entregas vencidas/concluídas foram entregues no prazo`;
    $('#aderencia-needle').style.transform = `translateX(-50%) rotate(${-90 + Math.max(0, Math.min(100, v)) * 1.8}deg)`;
  }
  function verTodos(chave) {
    const a = S.alertas;
    const cfgs = {
      atrasadas: ['Iniciativas atrasadas', a.atrasadas, ['Iniciativa', 'Status', 'Entregas', 'Progresso', 'Tempo', 'Início', 'Fim']],
      risco: ['Iniciativas em risco', a.risco, ['Iniciativa', 'Status', 'Entregas', 'Progresso', 'Tempo', 'Início', 'Fim']],
      concluidas: ['Concluídas recentemente', a.concluidas, ['Iniciativa', 'Status', 'Entregas', 'Concluída em']],
      engajamento: ['Engajamento — dias sem atualização', a.engajamento, ['Iniciativa', 'Status', 'Dias sem atualização', 'Última atualização']],
      replanejamento: ['Replanejamento', a.replanejamento, ['Iniciativa', 'Status', a.temHistorico ? 'Reprogramações' : 'Entregas c/ atraso', 'Taxa']]
    };
    const [titulo, lista, cols] = cfgs[chave];
    const val = (i, c) => ({
      'Iniciativa': i.nome, 'Status': i.status, 'Entregas': `${i.concluidas}/${i.total}`, 'Progresso': pct(i.progresso), 'Tempo': pct(i.tempo),
      'Início': fmtData(i.inicio), 'Fim': fmtData(i.fim), 'Concluída em': fmtData(i.ultimaConclusao),
      'Dias sem atualização': i.diasSemAtualizacao ?? '', 'Última atualização': fmtData(i.ultimaAtualizacao),
      'Reprogramações': `${i.replanQtd}/${i.total}`, 'Entregas c/ atraso': `${i.replanQtd}/${i.total}`, 'Taxa': pct(i.replanTaxa)
    })[c];
    abrirModal(`${titulo} — lista completa (${lista.length})`, `<div class="alert-modal-table-wrap"><table class="alert-table">
      <thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead>
      <tbody>${lista.map(i => `<tr data-no="${i.no}" class="clicavel">${cols.map(c => `<td>${esc(val(i, c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,
      body => $$('tr[data-no]', body).forEach(tr => tr.addEventListener('click', () => { fecharModal(); abrirDetalhe(tr.dataset.no); })));
  }

  // ---------------- Cadastro ----------------
  function preencherSelect(sel, valores, comOutro) {
    const atual = sel.value;
    sel.innerHTML = '<option value="">Selecione…</option>' + valores.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('') +
      (comOutro ? '<option value="__outro__">Outro…</option>' : '');
    if (atual && [...sel.options].some(o => o.value === atual)) sel.value = atual;
  }
  function preencherCadastroOpcoes() {
    const ents = S.dados.Entregas, uniq = c => [...new Set(ents.map(e => String(e[c] || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt'));
    preencherSelect($('#cad_classificacao'), [...new Set(['Audaciosa', 'Estratégica', 'Negócio'].concat(uniq('Classificação')))], false);
    preencherSelect($('#cad_diretoria'), uniq('Diretoria'), true);
    preencherSelect($('#cad_negocio'), uniq('Negócio/ Núcleo'), true);
    preencherSelect($('#cad_sponsor'), uniq('Sponsor'), true);
    preencherSelect($('#cad_owner'), uniq('Owner'), true);
    const pessoas = [...new Set(uniq('Responsável').concat(uniq('Owner'), uniq('Sponsor'), uniq('Apoio')))].sort();
    $('#dl_pessoas').innerHTML = pessoas.map(p => `<option value="${esc(p)}">`).join('');
    const linhas = new Set(['Educação Profissional', 'Educação Superior', 'Serviços Técnicos e Tecnológicos', 'PD&I', 'MPME']);
    const marcadas = $$('#cad_linha input:checked').map(c => c.value);
    $('#cad_linha').innerHTML = [...linhas].map(l => `<label><input type="checkbox" value="${esc(l)}" ${marcadas.includes(l) ? 'checked' : ''}> ${esc(l)}</label>`).join('');
  }
  function ligarOutro() {
    $$('select[data-outro]').forEach(sel => sel.addEventListener('change', () => {
      if (sel.value !== '__outro__') return;
      const rot = sel.parentElement.firstChild.textContent.replace('*', '').trim();
      abrirModal(`Novo valor — ${rot}`, `<form id="fOutro" class="form-grid"><label class="campo largo">${esc(rot)}<input name="v" required autofocus></label>
        <div class="modal-acoes largo"><button type="button" class="header-btn refresh" data-close="1">Cancelar</button><button class="header-btn excel">Adicionar</button></div></form>`, body => {
        const f = $('#fOutro', body); setTimeout(() => f.v.focus(), 50);
        f.addEventListener('submit', ev => {
          ev.preventDefault(); const v = f.v.value.trim(); if (!v) return;
          const op = new Option(v, v); sel.insertBefore(op, sel.querySelector('option[value="__outro__"]')); sel.value = v; fecharModal();
        });
      });
      sel.value = '';
    }));
  }
  function linhaEntregaCad() {
    const d = document.createElement('div'); d.className = 'card entrega-cad';
    d.innerHTML = `<div class="entrega-cad-top"><b class="n"></b><button type="button" class="header-btn pdf rm" title="Remover"><i class="fas fa-trash"></i></button></div>
      <div class="form-grid">
        <label class="campo largo">Descrição da entrega *<input class="e-txt" required></label>
        <label class="campo">Responsável<input class="e-resp" list="dl_pessoas"></label>
        <label class="campo">Data de Início *<input type="date" class="e-di" required></label>
        <label class="campo">Data Final *<input type="date" class="e-df" required></label>
      </div>`;
    $('.rm', d).addEventListener('click', () => { d.remove(); renumerar(); });
    $('#entregasWrap').appendChild(d); renumerar();
  }
  const renumerar = () => $$('#entregasWrap .entrega-cad').forEach((c, i) => { $('.n', c).textContent = `Entrega ${i + 1}`; });
  function limparCadastro() { $('#cadastroForm').reset(); $('#entregasWrap').innerHTML = ''; linhaEntregaCad(); }
  async function salvarCadastro(ev) {
    ev.preventDefault();
    const v = id => ($('#' + id).value || '').trim();
    const nome = v('cad_iniciativa');
    if (S.inis.some(i => i.nome.toLowerCase() === nome.toLowerCase())) { toast('Já existe uma iniciativa com esse nome.', 'erro'); return; }
    const entregas = $$('#entregasWrap .entrega-cad').map(c => ({
      txt: $('.e-txt', c).value.trim(), resp: $('.e-resp', c).value.trim(), di: $('.e-di', c).value, df: $('.e-df', c).value
    }));
    if (!entregas.length) { toast('Adicione pelo menos uma entrega.', 'erro'); return; }
    if (entregas.some(e => !e.txt || !e.di || !e.df)) { toast('Preencha descrição e datas de todas as entregas.', 'erro'); return; }
    if (entregas.some(e => e.df < e.di)) { toast('Há entrega com Data Final antes da Data de Início.', 'erro'); return; }
    const no = Math.max(0, ...S.inis.map(i => i.no)) + 1;
    const comum = {
      'No.': no, 'Iniciativa Estratégica': nome, 'Classificação': v('cad_classificacao'), 'Diretoria': v('cad_diretoria'),
      'Negócio/ Núcleo': v('cad_negocio'), 'Linha de Atuação': $$('#cad_linha input:checked').map(c => c.value).join('; '),
      'Sponsor': v('cad_sponsor'), 'Owner': v('cad_owner'), 'Complexidade': v('cad_complexidade'),
      'Objetivo Estratégico': v('cad_objetivo_estrategico'), 'Áreas de Foco Estratégico': v('cad_areas_foco'),
      'Objetivo da Iniciativa': v('cad_objetivo_iniciativa'), 'Descrição da oportunidade': v('cad_descricao'), 'Apoio': v('cad_apoio')
    };
    const linhas = entregas.map((e, k) => Object.assign({}, comum, {
      'ID Entrega': 'E' + String(k + 1).padStart(3, '0'), 'Principais Entregas': e.txt,
      'Responsável': e.resp || v('cad_responsavel') || comum.Owner, 'Data de Início': e.di, 'Data Final': e.df
    }));
    const ops = [{ tipo: 'incluir', linhas }];
    if (v('cad_comentarios')) ops.push({ tipo: 'comentar', no, texto: v('cad_comentarios') });
    if (await salvar(ops, `Iniciativa ${String(no).padStart(3, '0')} cadastrada com ${linhas.length} entrega(s).`)) {
      limparCadastro(); abrirDetalhe(no);
    }
  }
  function renderUsuarios() {
    const tb = $('#tb-usuarios'); if (!tb) return;
    const us = S.dados.Usuarios || [];
    if (!us.length) { tb.innerHTML = `<tr><td colspan="6" class="vazio">${DS.temServidor() ? 'Lista disponível só para administradores.' : 'Sem aba Usuarios na planilha.'}</td></tr>`; return; }
    tb.innerHTML = us.map(u => `<tr><td>${esc(u.usuario)}</td><td>${esc(u.nome)}</td><td>${esc(u.email)}</td>
      <td><select class="filter-select u-nivel" data-u="${esc(u.usuario)}">${[1, 2, 3].map(n => `<option value="${n}" ${+u.nivel === n ? 'selected' : ''}>${n} — ${['Administrador', 'Editor', 'Leitura'][n - 1]}</option>`).join('')}</select></td>
      <td><select class="filter-select u-status" data-u="${esc(u.usuario)}">${['ativo', 'pendente', 'bloqueado'].map(s => `<option ${String(u.status).toLowerCase() === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
      <td>${fmtData(u.criado_em)}</td></tr>`).join('');
    $$('.u-nivel, .u-status', tb).forEach(sel => sel.addEventListener('change', () =>
      salvar([{ tipo: 'usuario', usuarioAlvo: sel.dataset.u, campos: { [sel.classList.contains('u-nivel') ? 'nivel' : 'status']: sel.value } }], 'Usuário atualizado.')));
  }

  // ---------------- Exportações ----------------
  function linhasIniciativas(lista) {
    return lista.map(i => ({
      'ID': i.id, 'Iniciativa': i.nome, 'Classificação': i.classificacao, 'Diretoria': i.diretoria, 'Negócio/Núcleo': i.negocio,
      'Sponsor': i.sponsor, 'Owner': i.owner, 'Complexidade': i.complexidade, 'Início': i.inicio, 'Conclusão prevista': i.fim,
      'Entregas': i.total, 'Concluídas': i.concluidas, 'Progresso': Math.round(i.progresso * 100) / 100,
      'Tempo decorrido': Math.round(i.tempo * 100) / 100, 'Status': i.status, 'Dias sem atualização': i.diasSemAtualizacao ?? ''
    }));
  }
  function exportarExcel(lista, nome) {
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(linhasIniciativas(lista), { cellDates: true, dateNF: 'dd/mm/yyyy' });
    const ents = lista.flatMap(i => i.entregas.map(e => ({
      'ID': i.id, 'Iniciativa': i.nome, 'ID Entrega': e['ID Entrega'], 'Entrega': e['Principais Entregas'], 'Responsável': e['Responsável'],
      'Início': e['Data de Início'], 'Fim': e['Data Final'], 'Conclusão': e['Data de Conclusão'] || '', 'Status': e._status, 'Reprogramações': e['Reprogramações'] || 0
    })));
    const ws2 = XLSX.utils.json_to_sheet(ents, { cellDates: true, dateNF: 'dd/mm/yyyy' });
    ws1['!cols'] = [6, 50, 12, 30, 28, 28, 28, 12, 12, 16, 9, 10, 10, 14, 18, 12].map(w => ({ wch: w }));
    ws2['!cols'] = [6, 40, 10, 60, 28, 12, 12, 12, 18, 10].map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws1, 'Iniciativas');
    XLSX.utils.book_append_sheet(wb, ws2, 'Entregas');
    XLSX.writeFile(wb, nome || `painel_estrategia_${isoData(S.hoje)}.xlsx`);
  }
  function imprimir(view) {
    if (view) mostrarView(view);
    document.body.dataset.imprimindo = $('.view.active').classList[1];
    setTimeout(() => { if (window.Plotly) Plotly.Plots.resize('graficoBolhas'); window.print(); }, 300);
  }

  // ---------------- E-mail ----------------
  function textoResumo() {
    const lista = filtradas(false), r = M.resumo(lista), a = M.alertas(lista, S.hoje);
    const f = S.filtro, filtros = [f.classe !== 'todos' ? f.classe : '', f.negocio !== 'todos' ? f.negocio : ''].filter(Boolean).join(' · ');
    const L = [];
    L.push(`Resumo do Painel da Gestão da Estratégia — SENAI CIMATEC`);
    L.push(`Data de referência: ${fmtData(S.hoje)}${filtros ? ' | Filtro: ' + filtros : ''}`, '');
    L.push(`Total de iniciativas: ${r.n}`);
    M.STATUS.forEach(s => { if (r.cont[s]) L.push(`  • ${s}: ${r.cont[s]} (${pct(r.pct[s])})`); });
    L.push('', `Aderência ao prazo: ${pct(a.aderencia)} (${a.noPrazo} de ${a.baseAderencia} entregas no prazo)`);
    if (a.atrasadas.length) { L.push('', 'Atrasadas (menor progresso primeiro):'); a.atrasadas.slice(0, 5).forEach(i => L.push(`  • ${i.nome} — ${pct(i.progresso)} concluído, prazo ${fmtData(i.fim)}`)); }
    if (a.risco.length) { L.push('', 'Em risco:'); a.risco.slice(0, 5).forEach(i => L.push(`  • ${i.nome} — ${pct(i.progresso)} concluído, ${pct(i.tempo)} do prazo`)); }
    if (a.concluidas.length) { L.push('', 'Concluídas recentemente:'); a.concluidas.slice(0, 3).forEach(i => L.push(`  • ${i.nome} (${fmtData(i.ultimaConclusao)})`)); }
    L.push('', `Painel: ${location.href.split('#')[0]}`);
    return L.join('\n');
  }
  function prepararEmail(forcar) {
    if (forcar || !$('#email_corpo').value) {
      $('#email_assunto').value = `Resumo do Painel da Gestão da Estratégia — ${fmtData(S.hoje)}`;
      $('#email_corpo').value = textoResumo();
    }
  }

  // ============================ navegação ============================
  function mostrarView(id) {
    if (!$(`.${id}-view`)) id = 'home';
    $$('.nav-menu a').forEach(a => a.classList.toggle('active', a.dataset.view === id));
    $$('.view').forEach(v => v.classList.remove('active'));
    $(`.${id}-view`).classList.add('active');
    if (history.replaceState) history.replaceState(null, '', '#' + id);
    if (id === 'home' && window.Plotly) setTimeout(() => Plotly.Plots.resize('graficoBolhas'), 30);
    if (id === 'email') prepararEmail(false);
    window.scrollTo(0, 0);
  }

  // ============================ inicialização ============================
  function ligarEventos() {
    $$('.nav-menu a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); mostrarView(a.dataset.view); }));
    $$('.model-btn[data-model]').forEach(b => b.addEventListener('click', () => {
      $$('.model-btn[data-model]').forEach(x => x.classList.toggle('active', x === b));
      $$('.iniciativas-view .model-content').forEach(c => c.classList.toggle('active', c.id === b.dataset.model));
    }));
    $$('.cad-tab').forEach(b => b.addEventListener('click', () => {
      $$('.cad-tab').forEach(x => x.classList.toggle('active', x === b));
      $$('.cad-pane').forEach(p => p.classList.toggle('active', p.id === b.dataset.tab));
    }));
    $$('.initiatives-table th[data-ord]').forEach(th => th.addEventListener('click', () => {
      const c = th.dataset.ord; S.ordem = { campo: c, asc: S.ordem.campo === c ? !S.ordem.asc : true }; renderIniciativas();
    }));
    ['#tb-modelo1', '#tb-modelo2'].forEach(id => $(id).addEventListener('click', e => { const tr = e.target.closest('tr[data-no]'); if (tr) abrirDetalhe(tr.dataset.no); }));
    $('.alertas-view').addEventListener('click', e => { const li = e.target.closest('li[data-no]'); if (li) abrirDetalhe(li.dataset.no); });
    $$('.alert-more').forEach(b => b.addEventListener('click', () => verTodos(b.dataset.list)));
    $('#selIniciativa').addEventListener('change', e => { S.selecionada = +e.target.value; renderDetalhe(); });
    $('#tb-entregas').addEventListener('click', e => { const b = e.target.closest('button[data-acao]'); if (b) acaoEntrega(b.dataset.acao, b.dataset.id); });
    $('#btnNovaEntrega').addEventListener('click', novaEntrega);
    $('#btnComentar').addEventListener('click', async () => {
      const t = $('#novoComentario').value.trim(); if (!t) return;
      if (await salvar([{ tipo: 'comentar', no: S.selecionada, texto: t }], 'Comentário salvo.')) $('#novoComentario').value = '';
    });
    $('#textoBolhas').addEventListener('change', () => desenharBolhas(filtradas(false)));
    $('#alertModal').addEventListener('click', e => { if (e.target.closest('[data-close="1"]')) fecharModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharModal(); });

    $('#btnAtualizar').addEventListener('click', carregar);
    $('#btnExcel').addEventListener('click', () => exportarExcel(filtradas(true)));
    $('#btnPdf').addEventListener('click', () => imprimir());
    $('#btnRelExcel').addEventListener('click', () => exportarExcel(filtradas(true), `relatorio_iniciativas_${isoData(S.hoje)}.xlsx`));
    $('#btnRelPdf').addEventListener('click', () => imprimir('relatorios'));
    window.addEventListener('afterprint', () => { delete document.body.dataset.imprimindo; });
    $('#dataRef').value = isoData(S.hoje);
    $('#dataRef').addEventListener('change', e => {
      if (e.target.value) sessionStorage.setItem('painel_ref', e.target.value); else sessionStorage.removeItem('painel_ref');
      recalcular(); atualizarBarraDados(); toast(`Data de referência: ${fmtData(S.hoje)}`);
    });

    $('#btnBaixarBase').addEventListener('click', async () => {
      const p = DS.pendentes();
      DS.baixarExcel(S.dados, false);
      if (p && await confirmar('Excel baixado', `O arquivo <b>bd_gestao.xlsx</b> contém as ${p} alteração(ões). Depois de substituir a planilha no repositório/Drive, ` +
        `limpe as alterações locais para não aplicá-las duas vezes. Limpar agora?`)) { DS.descartarPendentes(); atualizarBarraDados(); }
    });
    $('#btnDescartar').addEventListener('click', async () => {
      if (await confirmar('Descartar alterações', 'Descartar as alterações feitas neste navegador e voltar à planilha original?')) { DS.descartarPendentes(); carregar(); }
    });
    $('#inpArquivo').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      await DS.usarArquivo(f); toast(`Usando ${f.name}`); carregar();
    });

    $('#btnEmailResumo').addEventListener('click', () => { prepararEmail(true); mostrarView('email'); });
    $('#btnEmailRegerar').addEventListener('click', () => prepararEmail(true));
    $('#btnEmailCopiar').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('#email_corpo').value); toast('Resumo copiado.', 'ok'); } catch (e) { $('#email_corpo').select(); document.execCommand('copy'); toast('Resumo copiado.', 'ok'); }
    });
    $('#btnEmailAbrir').addEventListener('click', () => {
      const para = $('#email_para').value.replace(/;/g, ',').replace(/\s+/g, '');
      location.href = `mailto:${encodeURIComponent(para).replace(/%2C/g, ',')}?subject=${encodeURIComponent($('#email_assunto').value)}&body=${encodeURIComponent($('#email_corpo').value)}`;
    });

    $('#btnAddEntrega').addEventListener('click', linhaEntregaCad);
    $('#btnLimparCadastro').addEventListener('click', limparCadastro);
    $('#cadastroForm').addEventListener('submit', salvarCadastro);
    ligarOutro(); ligarFiltros();

    $('#btnSair').addEventListener('click', e => { e.preventDefault(); U.Sessao.sair(); location.replace('index.html'); });
  }

  function iniciarCabecalho() {
    const u = S.sessao.usuario || {};
    const nome = u.nome || u.usuario || 'Usuário';
    $('#boas-vindas').textContent = `Boas vindas, ${nome.split(' ')[0]}`;
    $('#user-nome').textContent = nome;
    $('#user-nivel').textContent = ({ 1: 'Administrador N1', 2: 'Editor N2', 3: 'Leitura N3' })[nivel()] || '';
    $('#user-avatar').textContent = nome.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join('');
    $('#current-date').textContent = new Date().toLocaleDateString('pt-BR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    document.body.classList.toggle('pode-editar', podeEditar());
    document.body.classList.toggle('eh-admin', ehAdmin());
    $$('.legenda-status').forEach(el => { el.innerHTML = legendaHtml('chart'); });
    $$('.legenda-badges').forEach(el => { el.innerHTML = legendaHtml('status-badge'); });
    $$('.legenda-badges-small').forEach(el => { el.innerHTML = legendaHtml('status-badge-small'); });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    iniciarCabecalho();
    ligarEventos();
    linhaEntregaCad();
    await carregar();
    mostrarView((location.hash || '#home').slice(1));
  });

  // exposto para testes no console
  window.PAINEL = { S, recalcular, carregar };
})();
