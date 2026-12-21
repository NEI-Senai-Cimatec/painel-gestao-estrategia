/*
 * Regras de cálculo (Documento de Requisitos, seção 4).
 * Tudo é derivado das datas das entregas — nada fica fixo no HTML.
 */
(function (g) {
  'use strict';

  const STATUS = ['Planejada', 'Em andamento', 'Em risco', 'Concluída', 'Concluída com atraso', 'Atrasada'];
  const COR = {
    'Planejada': '#9E9E9E', 'Em andamento': '#2196F3', 'Em risco': '#FFC107',
    'Concluída': '#4CAF50', 'Concluída com atraso': '#8BC34A', 'Atrasada': '#FF9800'
  };
  const CLASSE = {
    'Planejada': 'planejada', 'Em andamento': 'andamento', 'Em risco': 'risco',
    'Concluída': 'concluida', 'Concluída com atraso': 'concluida-atraso', 'Atrasada': 'atrasada'
  };

  // Abreviações usadas no gráfico de bolhas (as que já existiam no painel)
  const ABREV = {
    'Agenda AUTEE para o futuro': 'AUTEE', 'Agenda da estratégia de descarbonização': 'Descarbonização',
    'Agenda de cultura e planejamento estratégico SENAI CIMATEC': 'Cultura/Planej.',
    'Agenda de cultura e transformação digital SENAI CIMATEC': 'Transform. Digital',
    'Agenda estratégica de gestão de Pessoas SENAI CIMATEC': 'Gestão Pessoas', 'Agenda Nova Era Robótica': 'Nova Era Robótica',
    'Estruturação do plano de negócios das áreas de Meio Ambiente e Química & Bioprocessos': 'Meio Amb./Química',
    'Estruturação dos Centros de Competência e Grupos de Pesquisa SENAI CIMATEC': 'Centros Competência',
    'Expansão e novos negócios SENAI CIMATEC': 'Novos Negócios',
    'Expansão estratégica e sustentável do Centro de Competência de Tecnologias Quânticas': 'Tecn. Quânticas',
    'Expansão estratégica e sustentável do Centro de Serviços Industriais (CSI)': 'CSI',
    'Expansão estratégica e sustentável do Ensino Superior EAD': 'EAD',
    'Expansão estratégica e sustentável do ITS SENAI CIMATEC': 'ITS',
    'Expansão estratégica e sustentável do Laboratório de Desenvolvimento da Produção (LDP)': 'LDP',
    'Expansão estratégica e sustentável do SCIENCE Park Bahia': 'SCIENCE Park',
    'Expansão estratégica e sustentável do SENAI CIMATEC Aeroespacial': 'Aeroespacial',
    'Expansão estratégica e sustentável do SENAI CIMATEC Digital e Criativo': 'Digital/Criativo',
    'Expansão estratégica e sustentável do SENAI CIMATEC Mar': 'Mar', 'Expansão estratégica e sustentável do SENAI CIMATEC Park': 'Park',
    'Expansão estratégica e sustentável do SENAI CIMATEC Sertão': 'Sertão',
    'Internacionalização e posicionamento global do SENAI CIMATEC': 'Internacionalização',
    'Modelagem e estruturação da Business School': 'Business School',
    'Modelagem e estruturação da plataforma integrada para negócios de química': 'Plataforma Química',
    'Modelagem e estruturação do Projeto Cursos Livres': 'Cursos Livres',
    'Modelagem e estruturação do Projeto Graduação Semipresencial': 'Graduação Semi.',
    'Modelagem e estruturação HUB de Mineração e Metalurgia': 'Mineração/Metal.',
    'Posicionamento estratégico da Universidade SENAI CIMATEC': 'Posic. Universit.',
    'Referência de excelência Jornada para Competitividade': 'Jornada Compet.',
    'Referência de excelência SAEP Top One': 'SAEP Top One'
  };
  function abreviar(nome) {
    if (ABREV[nome]) return ABREV[nome];
    let s = String(nome)
      .replace(/^(Expansão estratégica e sustentável d[oa]s?|Modelagem e estruturação( d[oa])?|Estruturação d[oa]s?|Agenda( de| da)?|Referência de excelência|Implantar( o| a)?|Implementar( o| a)?)\s+/i, '')
      .replace(/\s*SENAI CIMATEC\s*/g, ' ').trim();
    return s.length > 20 ? s.slice(0, 19) + '…' : s;
  }

  // ---------------- Entrega ----------------
  function statusEntrega(e, hoje) {
    const cfg = g.PAINEL_CONFIG || {};
    const ini = e['Data de Início'], fim = e['Data Final'], conc = e['Data de Conclusão'];
    if (conc) return (fim && conc > fim) ? 'Concluída com atraso' : 'Concluída';
    if (ini && hoje < ini) return 'Planejada';
    if (fim && hoje > fim) return 'Atrasada';
    if (ini && fim && fim > ini && (hoje - ini) / (fim - ini) >= (cfg.RISCO_TEMPO_MIN ?? 0.7)) return 'Em risco';
    return 'Em andamento';
  }

  // ---------------- Iniciativa ----------------
  function montarIniciativas(entregas, hoje) {
    const cfg = g.PAINEL_CONFIG || {};
    const tMin = cfg.RISCO_TEMPO_MIN ?? 0.7, pMax = cfg.RISCO_PROGRESSO_MAX ?? 0.5;
    const grupos = new Map();
    entregas.forEach(e => {
      e._status = statusEntrega(e, hoje);
      if (!grupos.has(e['No.'])) grupos.set(e['No.'], []);
      grupos.get(e['No.']).push(e);
    });
    const lista = [];
    grupos.forEach((es, no) => {
      es.sort((a, b) => String(a['ID Entrega']).localeCompare(String(b['ID Entrega'])));
      const f = es[0];
      const total = es.length;
      const concluidas = es.filter(e => e['Data de Conclusão']).length;
      const concAtraso = es.filter(e => e._status === 'Concluída com atraso').length;
      const inicios = es.map(e => e['Data de Início']).filter(Boolean);
      const fins = es.map(e => e['Data Final']).filter(Boolean);
      const inicio = inicios.length ? new Date(Math.min(...inicios)) : null;
      const fim = fins.length ? new Date(Math.max(...fins)) : null;
      const progresso = total ? concluidas / total : 0;
      let tempo = 0;
      if (inicio && fim) tempo = fim > inicio ? (hoje - inicio) / (fim - inicio) : (hoje >= fim ? 1 : 0);
      let status;
      if (total && concluidas === total) status = concAtraso ? 'Concluída com atraso' : 'Concluída';
      else if (inicio && hoje < inicio) status = 'Planejada';
      else if (tempo >= 1) status = 'Atrasada';
      else if (progresso < pMax && tempo >= tMin) status = 'Em risco';
      else status = 'Em andamento';

      const cont = {}; STATUS.forEach(s => { cont[s] = 0; });
      es.forEach(e => { cont[e._status]++; });
      const datasConc = es.map(e => e['Data de Conclusão']).filter(Boolean);
      const ultimaConclusao = datasConc.length ? new Date(Math.max(...datasConc)) : null;
      // engajamento: última atualização registrada; senão, último marco já ocorrido
      const atual = es.map(e => e['Última atualização']).filter(Boolean);
      const marcos = es.flatMap(e => [e['Data de Conclusão'], e['Data de Início']]).filter(d => d && d <= hoje);
      const ultimaAtualizacao = atual.length ? new Date(Math.max(...atual)) : (marcos.length ? new Date(Math.max(...marcos)) : null);
      const reprog = es.reduce((s, e) => s + (+e['Reprogramações'] || 0), 0);
      const comAtraso = es.filter(e => e._status === 'Atrasada' || e._status === 'Concluída com atraso').length;

      lista.push({
        no, id: String(no).padStart(3, '0'),
        nome: f['Iniciativa Estratégica'], abrev: abreviar(f['Iniciativa Estratégica']),
        classificacao: f['Classificação'] || '', diretoria: f['Diretoria'] || '', negocio: f['Negócio/ Núcleo'] || '',
        linha: f['Linha de Atuação'] || '', sponsor: f['Sponsor'] || '', owner: f['Owner'] || '',
        complexidade: f['Complexidade'] || '', objetivoEstrategico: f['Objetivo Estratégico'] || '',
        areasFoco: f['Áreas de Foco Estratégico'] || '', objetivo: f['Objetivo da Iniciativa'] || '',
        descricao: f['Descrição da oportunidade'] || '',
        entregas: es, total, concluidas, progresso, tempo, inicio, fim, status, cont,
        ultimaConclusao, ultimaAtualizacao,
        diasSemAtualizacao: ultimaAtualizacao ? U.diasEntre(ultimaAtualizacao, hoje) : null,
        reprog, comAtraso
      });
    });
    return lista.sort((a, b) => a.no - b.no);
  }

  // ---------------- Agregados ----------------
  function resumo(inis) {
    const n = inis.length;
    const cont = {}; STATUS.forEach(s => { cont[s] = inis.filter(i => i.status === s).length; });
    const pctS = {}; STATUS.forEach(s => { pctS[s] = n ? cont[s] / n : 0; });
    const classes = {};
    inis.forEach(i => { classes[i.classificacao] = (classes[i.classificacao] || 0) + 1; });
    return { n, cont, pct: pctS, classes };
  }

  function alertas(inis, hoje) {
    const porProgresso = (a, b) => a.progresso - b.progresso || b.tempo - a.tempo;
    const atrasadas = inis.filter(i => i.status === 'Atrasada').sort(porProgresso);
    const risco = inis.filter(i => i.status === 'Em risco').sort(porProgresso);
    const concluidas = inis.filter(i => i.status.startsWith('Concluída'))
      .sort((a, b) => (b.ultimaConclusao || 0) - (a.ultimaConclusao || 0));
    const engajamento = inis.filter(i => !i.status.startsWith('Concluída'))
      .sort((a, b) => (b.diasSemAtualizacao ?? -1) - (a.diasSemAtualizacao ?? -1));
    const temHistorico = inis.some(i => i.reprog > 0);
    const replanejamento = inis.map(i => {
      const qtd = temHistorico ? i.reprog : i.comAtraso;
      return Object.assign({}, i, { replanQtd: qtd, replanTaxa: i.total ? Math.min(1, qtd / i.total) : 0 });
    }).sort((a, b) => b.replanTaxa - a.replanTaxa || b.replanQtd - a.replanQtd);
    // Aderência: das entregas que já venceram ou já foram concluídas, quantas foram concluídas no prazo
    const todas = inis.flatMap(i => i.entregas);
    const base = todas.filter(e => e['Data de Conclusão'] || (e['Data Final'] && e['Data Final'] < hoje));
    const noPrazo = base.filter(e => e._status === 'Concluída').length;
    const aderencia = base.length ? noPrazo / base.length : 0;
    return { atrasadas, risco, concluidas, engajamento, replanejamento, temHistorico, aderencia, baseAderencia: base.length, noPrazo };
  }

  g.M = { STATUS, COR, CLASSE, statusEntrega, montarIniciativas, resumo, alertas, abreviar };
})(window);
