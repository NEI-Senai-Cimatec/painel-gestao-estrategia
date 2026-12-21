"""
Servidor local do Painel (MODO 'api' no config.js).

Lê e GRAVA direto no data/bd_gestao.xlsx e serve as páginas do painel.

    pip install fastapi uvicorn openpyxl
    python backend/server.py            # abre em http://localhost:8000

Para usar: em config.js coloque MODO: 'api' e API_URL: 'http://localhost:8000'.
(Para só visualizar, sem gravar, o modo 'xlsx' com `python -m http.server` basta.)
"""
import json
import secrets
import threading
import time
from datetime import date, datetime
from pathlib import Path

import openpyxl
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

RAIZ = Path(__file__).resolve().parent.parent
XLSX = RAIZ / "data" / "bd_gestao.xlsx"
COLS_DATA = {"Data de Início", "Data Final", "Data de Conclusão", "Última atualização", "criado_em"}
CABECALHOS = {
    "Historico": ["Data/hora", "Usuário", "No.", "ID Entrega", "Campo", "Valor anterior", "Valor novo"],
    "Comentarios": ["Data/hora", "Usuário", "No.", "Comentário"],
}
SESSOES = {}  # token -> (usuario_dict, expira_em)
TRAVA = threading.Lock()

app = FastAPI(title="Painel da Gestão da Estratégia")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


# ---------------- planilha ----------------
def abrir():
    return openpyxl.load_workbook(XLSX)


def aba(wb, nome):
    if nome not in wb.sheetnames:
        ws = wb.create_sheet(nome)
        ws.append(CABECALHOS.get(nome, []))
    return wb[nome]


def cabecalho(ws):
    return [str(c.value).strip() if c.value is not None else "" for c in ws[1]]


def para_json(v):
    if isinstance(v, (datetime, date)):
        return v.strftime("%Y-%m-%d")
    return v


def para_excel(col, v):
    if col in COLS_DATA:
        if not v:
            return None
        if isinstance(v, (datetime, date)):
            return v
        for fmt in ("%Y-%m-%d", "%d/%m/%Y"):
            try:
                return datetime.strptime(str(v)[:10], fmt)
            except ValueError:
                pass
        return v
    return v


def ler_aba(wb, nome):
    if nome not in wb.sheetnames:
        return [CABECALHOS.get(nome, [])]
    ws = wb[nome]
    out = []
    for row in ws.iter_rows(values_only=True):
        if any(v not in (None, "") for v in row):
            out.append([para_json(v) for v in row])
    return out


def agora():
    return datetime.now().strftime("%d/%m/%Y %H:%M")


# ---------------- sessão ----------------
def usuario_do_token(token):
    s = SESSOES.get(token or "")
    if not s or s[1] < time.time():
        return None
    return s[0]


def erro(msg, codigo=None, status=200):
    return JSONResponse({"ok": False, "erro": msg, "codigo": codigo}, status_code=status)


# ---------------- operações ----------------
def aplicar_ops(wb, ops, quem):
    ws = aba(wb, "Entregas")
    cab = cabecalho(ws)
    idx = {c: i + 1 for i, c in enumerate(cab)}
    hist = aba(wb, "Historico")
    coms = aba(wb, "Comentarios")

    def garantir_coluna(nome):
        if nome not in idx:
            col = len(cab) + 1
            ws.cell(1, col).value = nome
            cab.append(nome)
            idx[nome] = col

    for c in ("Reprogramações", "Última atualização", "ID Entrega"):
        garantir_coluna(c)

    def achar(no, id_entrega):
        for r in range(2, ws.max_row + 1):
            if str(ws.cell(r, idx["No."]).value).split(".")[0] == str(no) and str(ws.cell(r, idx["ID Entrega"]).value) == str(id_entrega):
                return r
        return None

    def log(no, id_e, campo, antes, depois):
        fmt = lambda v: v.strftime("%d/%m/%Y") if isinstance(v, (datetime, date)) else ("" if v is None else v)
        hist.append([agora(), quem, no, id_e, campo, fmt(antes), fmt(depois)])

    hoje = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)
    for op in ops:
        t = op.get("tipo")
        if t == "atualizar":
            r = achar(op["no"], op["id"])
            if not r:
                continue
            for campo, valor in (op.get("campos") or {}).items():
                garantir_coluna(campo)
                novo = para_excel(campo, valor)
                antes = ws.cell(r, idx[campo]).value
                a = para_json(antes) if antes is not None else ""
                n = para_json(novo) if novo is not None else ""
                if str(a) == str(n):
                    continue
                ws.cell(r, idx[campo]).value = novo
                log(op["no"], op["id"], campo, antes, novo)
                if campo == "Data Final" and antes:
                    cel = ws.cell(r, idx["Reprogramações"])
                    cel.value = int(cel.value or 0) + 1
            ws.cell(r, idx["Última atualização"]).value = hoje
        elif t == "incluir":
            for linha in op.get("linhas", []):
                for k in linha:
                    garantir_coluna(k)
                row = [None] * len(cab)
                for k, v in linha.items():
                    row[idx[k] - 1] = para_excel(k, v)
                row[idx["No."] - 1] = int(linha.get("No."))
                row[idx["Reprogramações"] - 1] = 0
                row[idx["Última atualização"] - 1] = hoje
                ws.append(row)
                log(linha.get("No."), linha.get("ID Entrega"), "inclusão", "", linha.get("Principais Entregas", ""))
        elif t == "excluir":
            r = achar(op["no"], op["id"])
            if r:
                log(op["no"], op["id"], "exclusão", ws.cell(r, idx["Principais Entregas"]).value, "")
                ws.delete_rows(r)
        elif t == "comentar":
            coms.append([agora(), quem, int(op["no"]), op.get("texto", "")])
        elif t == "usuario":
            wu = aba(wb, "Usuarios")
            cu = cabecalho(wu)
            for r in range(2, wu.max_row + 1):
                if str(wu.cell(r, cu.index("usuario") + 1).value) == str(op.get("usuarioAlvo")):
                    for k, v in (op.get("campos") or {}).items():
                        if k in ("nivel", "status"):
                            antes = wu.cell(r, cu.index(k) + 1).value
                            wu.cell(r, cu.index(k) + 1).value = int(v) if k == "nivel" else v
                            log("", "", f"usuário {op.get('usuarioAlvo')}: {k}", antes, v)


@app.post("/api")
async def api(request: Request):
    try:
        p = json.loads((await request.body()).decode("utf-8") or "{}")
    except Exception:
        return erro("Requisição inválida", status=400)
    acao = p.get("acao")

    if acao == "login":
        wb = abrir()
        for u in ler_aba(wb, "Usuarios")[1:]:
            d = dict(zip(ler_aba(wb, "Usuarios")[0], u))
            if str(d.get("usuario", "")).lower() == str(p.get("usuario", "")).lower():
                if d.get("senha_hash") != p.get("senha_hash"):
                    break
                st = str(d.get("status") or "ativo").lower()
                if st != "ativo":
                    return erro("Cadastro aguardando aprovação do administrador." if st == "pendente" else "Usuário bloqueado.")
                usuario = {"usuario": d["usuario"], "nome": d.get("nome"), "email": d.get("email"), "nivel": int(d.get("nivel") or 3)}
                token = secrets.token_urlsafe(24)
                SESSOES[token] = (usuario, time.time() + 8 * 3600)
                return {"ok": True, "usuario": usuario, "token": token}
        return erro("Usuário ou senha incorretos.")

    if acao == "registrar":
        with TRAVA:
            wb = abrir()
            ws = aba(wb, "Usuarios")
            cu = cabecalho(ws)
            if any(str(r[cu.index("usuario")]).lower() == str(p.get("usuario")).lower() for r in ws.iter_rows(min_row=2, values_only=True) if r[0]):
                return erro("Este nome de usuário já existe.")
            ws.append([p.get("usuario"), p.get("senha_hash"), p.get("nome"), p.get("email"), 3, "pendente", datetime.now()])
            wb.save(XLSX)
        return {"ok": True}

    usuario = usuario_do_token(p.get("token"))
    if not usuario:
        return erro("Sessão expirada. Entre novamente.", codigo="SESSAO")

    if acao == "dados":
        wb = abrir()
        dados = {a: ler_aba(wb, a) for a in ("Entregas", "Historico", "Comentarios")}
        if usuario["nivel"] == 1:
            u = ler_aba(wb, "Usuarios")
            i = u[0].index("senha_hash") if u and "senha_hash" in u[0] else None
            dados["Usuarios"] = [[v for j, v in enumerate(r) if j != i] for r in u]
        return {"ok": True, "dados": dados}

    if acao == "salvar":
        ops = p.get("ops") or []
        if usuario["nivel"] > 2:
            return erro("Seu usuário é somente leitura.")
        if any(o.get("tipo") == "usuario" for o in ops) and usuario["nivel"] != 1:
            return erro("Só administradores alteram usuários.")
        with TRAVA:
            wb = abrir()
            aplicar_ops(wb, ops, usuario["usuario"])
            wb.save(XLSX)
        return {"ok": True}

    return erro("Ação desconhecida", status=400)


# páginas do painel (index.html, painel.html, assets...)
app.mount("/", StaticFiles(directory=str(RAIZ), html=True), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)
