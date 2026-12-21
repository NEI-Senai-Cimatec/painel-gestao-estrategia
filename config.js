/*
 * Configuração do Painel de Gestão da Estratégia.
 * É o ÚNICO arquivo que precisa mudar para trocar a fonte de dados.
 *
 * MODO:
 *   'xlsx' -> lê um arquivo Excel (no próprio repositório ou um link do
 *             Google Sheets "Publicado na Web" em formato xlsx).
 *             Edições ficam no navegador e saem pelo botão "Baixar Excel atualizado".
 *   'gas'  -> Google Sheets PRIVADO no Drive + Google Apps Script
 *             (backend/apps_script/Code.gs). Lê e grava direto na planilha,
 *             login validado no servidor. Recomendado para dados internos.
 *   'api'  -> servidor local em Python (backend/server.py) que lê e grava
 *             no data/bd_gestao.xlsx da máquina.
 */
window.PAINEL_CONFIG = {
  MODO: 'gas',

  // MODO 'xlsx': caminho relativo ou link publicado do Google Sheets
  //   ex.: 'https://docs.google.com/spreadsheets/d/e/XXXX/pub?output=xlsx'
  XLSX_URL: 'data/bd_gestao.xlsx',

  // MODO 'gas': URL do app da Web do Apps Script (termina em /exec)
  GAS_URL: 'https://script.google.com/macros/s/AKfycbyLvMzQSUJf3NlDNqb10KaguqWfAo-6sIxy9rR8nbfp7eaP8R7N4HJmppl1l_3G6U0pxA/exec',

  // MODO 'api': endereço do backend/server.py
  API_URL: 'http://localhost:8000',

  // Data de referência dos cálculos. Vazio = hoje.
  // Pode ser trocada na tela (canto superior) ou na URL: painel.html?ref=2026-01-12
  DATA_REFERENCIA: '',

  // Regras do Documento de Requisitos (seção 4)
  RISCO_TEMPO_MIN: 0.70,     // tempo decorrido a partir do qual pode estar "em risco"
  RISCO_PROGRESSO_MAX: 0.50, // progresso abaixo do qual está "em risco"

  // E-mail que recebe pedidos de novos cadastros (usado no botão de e-mail)
  ADMIN_EMAIL: 'dfranco@franzier.com'
};
