# Painel da Gestão da Estratégia — SENAI CIMATEC

Painel web (HTML + JavaScript, sem build) para acompanhar as iniciativas estratégicas.
**Nenhum número fica fixo no HTML**: tudo é calculado a partir da planilha de entregas,
seguindo as regras do *Documento de Requisitos do Painel de Gestão da Estratégia* (fev/2026).

```
index.html            tela de login / criar conta / esqueci a senha
painel.html           painel (Mapa, Resumo, Iniciativas, Detalhamento, Relatório, Alertas, Cadastro, Email)
config.js             << único arquivo a ajustar: de onde vêm os dados
js/                   comum.js (datas, hash, sessão) · datasource.js (leitura/gravação) · model.js (regras) · painel.js (telas)
assets/               css, imagens e bibliotecas (SheetJS, Chart.js, Plotly, Font Awesome) — funciona sem internet
data/bd_gestao.xlsx   base de dados (uma linha por entrega)
backend/server.py     servidor local opcional (lê e grava no Excel)
backend/apps_script/  backend opcional para Google Sheets privado no Drive
tools/                preparar_base.py (gerou a base a partir da bd_gestao_vf_2) · gerar_hash.py
```

## Rodar no computador

```bash
cd painel-gestao-estrategia
python3 -m http.server 8000
# abra http://localhost:8000   usuário: dfranco   senha: 123  (troque!)
```

Abrir o `index.html` com duplo clique também funciona: o navegador não deixa ler o Excel
direto do disco, então aparece o link **“Abrir a planilha deste computador”** para escolher o `bd_gestao.xlsx`.

## A planilha (`data/bd_gestao.xlsx`)

| Aba | Conteúdo |
|---|---|
| **Entregas** | uma linha por entrega; os dados da iniciativa se repetem nas linhas dela (`No.` agrupa). Datas: `Data de Início`, `Data Final` (prazo), `Data de Conclusão` (vazia = não concluída). |
| **Usuarios** | `usuario`, `senha_hash` (SHA-256 de `usuario:senha`), `nome`, `email`, `nivel` (1 admin, 2 editor, 3 leitura), `status` (ativo/pendente/bloqueado) |
| **Historico** | backlog automático de toda alteração feita pelo painel |
| **Comentarios** | comentários por iniciativa |
| **LEIA-ME** | descrição das colunas |

As colunas calculadas da planilha antiga (Status, Semáforo, Statusb, Column 30…48) foram removidas:
o painel calcula na hora, com a data de referência escolhida no topo da tela (ou `painel.html?ref=2026-01-12`).

### Regras de cálculo (Documento de Requisitos, seção 4)

- **Progresso** = entregas concluídas ÷ total de entregas.
- **Tempo decorrido** = (hoje − início da 1ª entrega) ÷ (fim da última entrega − início da 1ª entrega).
- **Status da iniciativa**: Concluída (todas entregues; “com atraso” se alguma passou do prazo) →
  Planejada (ainda não começou) → Atrasada (tempo ≥ 100%) → Em risco (progresso < 50% e tempo ≥ 70%) → Em andamento.
  Os limites 50%/70% ficam em `config.js`.
- **Status da entrega**: Concluída / Concluída com atraso / Planejada / Atrasada (passou do prazo) /
  Em risco (≥ 70% do prazo da entrega) / Em andamento.
- **Alertas**: atrasadas e em risco ordenadas do menor progresso; concluídas pela conclusão mais recente;
  engajamento por dias desde a última atualização (coluna `Última atualização`, ou o último marco quando vazia);
  replanejamento pela coluna `Reprogramações` (soma 1 a cada mudança de prazo feita no painel) — enquanto não houver
  histórico, usa as entregas com atraso como aproximação, e o card avisa isso;
  aderência = entregas concluídas no prazo ÷ entregas já vencidas ou concluídas.

## Publicar no GitHub

```bash
git init && git add . && git commit -m "Painel da Gestão da Estratégia"
git branch -M main
git remote add origin https://github.com/<usuario>/painel-gestao-estrategia.git
git push -u origin main
```
No GitHub: **Settings → Pages → Source: Deploy from a branch → main / (root)**.
O painel fica em `https://<usuario>.github.io/painel-gestao-estrategia/`.

## Onde deixar os dados — escolha em `config.js`

| Opção | Como | Grava pelo painel? | Dados ficam visíveis? |
|---|---|---|---|
| **A. Excel no repositório** (`MODO: 'xlsx'`, padrão) | `data/bd_gestao.xlsx` | Não direto: as edições ficam no navegador e saem no botão **Baixar Excel atualizado**; depois substitua o arquivo no repositório | Sim, se o repositório for público (o login aqui não protege o arquivo) |
| **B. Google Sheets privado no Drive** (`MODO: 'gas'`) — **recomendado** | importe o xlsx no Google Planilhas e cole `backend/apps_script/Code.gs` (passo a passo no topo do arquivo) | **Sim**, direto na planilha, com histórico | Não: a planilha continua privada, só o script lê, e o login é conferido no servidor |
| **C. Servidor local** (`MODO: 'api'`) | `pip install fastapi uvicorn openpyxl` e `python backend/server.py` | Sim, no `data/bd_gestao.xlsx` da máquina | Só na rede onde o servidor roda |

Para a opção A com Google Drive: no Google Planilhas, **Arquivo → Compartilhar → Publicar na Web → formato .xlsx**
e cole o link em `XLSX_URL`. Atenção: “publicar na Web” deixa a planilha pública para quem tiver o link.

> Dados internos do SENAI CIMATEC: use a opção B (ou repositório **privado** + opção C).
> Num repositório público com a opção A, qualquer pessoa pode baixar `data/bd_gestao.xlsx`.

## Usuários

- “Criar nova conta” grava o usuário como **pendente** (opções B e C) e avisa o administrador por e-mail (opção B).
  O administrador libera em **Cadastro → Usuários** (ou mudando `status` para `ativo` na aba Usuarios).
- Na opção A não há onde gravar: a tela gera a linha pronta e abre um e-mail para o administrador colar na aba Usuarios.
- Nova senha: `python tools/gerar_hash.py usuario senha` e cole o resultado em `senha_hash`.

## O que ainda falta (do Documento de Requisitos)

- Aprovação do administrador antes de valer uma mudança de prazo (hoje a mudança vale na hora e fica registrada no Histórico e em `Reprogramações`).
- Envio automático de e-mail de recuperação de senha e verificação do e-mail corporativo (hoje abre um e-mail para o administrador).
- Exportação em .pptx (Excel e PDF já funcionam; o PDF usa “Imprimir → Salvar como PDF” da tela atual).
- `Objetivo Estratégico` estava vazio na `bd_gestao_vf_2`; foi preenchido em 16 iniciativas a partir das bases antigas
  (pelo texto idêntico das entregas). As outras 13 aparecem como “não informado” — completar na planilha.
