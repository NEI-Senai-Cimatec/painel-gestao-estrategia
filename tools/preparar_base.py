"""
Gera a base limpa do painel (data/bd_gestao.xlsx) a partir das planilhas antigas.

Uso:
    python tools/preparar_base.py <bd_gestao_vf_2.xlsx> <BDsen.xlsx> [bases_antigas.xlsx ...]

- Uma linha por ENTREGA (aba "Entregas").
- Status, progresso, tempo decorrido etc. NÃO ficam no Excel: o painel calcula
  tudo a partir das datas (regras do Documento de Requisitos).
- "Objetivo Estratégico" estava vazio na vf_2; é preenchido a partir das bases
  antigas quando o texto da entrega bate exatamente (conferir!).
- Senhas são guardadas como SHA-256 de "usuario:senha" (nunca em texto puro).
"""
import hashlib
import sys
from collections import Counter

import pandas as pd

COLS_ENTREGAS = [
    "No.", "Iniciativa Estratégica", "Classificação", "Diretoria", "Negócio/ Núcleo",
    "Linha de Atuação", "Sponsor", "Owner", "Complexidade", "Objetivo Estratégico",
    "Áreas de Foco Estratégico", "Objetivo da Iniciativa", "Descrição da oportunidade",
    "ID Entrega", "Principais Entregas", "Responsável", "Apoio",
    "Data de Início", "Data Final", "Data de Conclusão",
    "Reprogramações", "Última atualização", "Comentários",
]
COLS_USUARIOS = ["usuario", "senha_hash", "nome", "email", "nivel", "status", "criado_em"]
COLS_HIST = ["Data/hora", "Usuário", "No.", "ID Entrega", "Campo", "Valor anterior", "Valor novo"]
COLS_COMENT = ["Data/hora", "Usuário", "No.", "Comentário"]


def senha_hash(usuario: str, senha: str) -> str:
    return hashlib.sha256(f"{usuario}:{senha}".encode("utf-8")).hexdigest()


def norm(s):
    return str(s).strip().lower().rstrip(".")


def main(vf2, bdsen, antigas, saida="data/bd_gestao.xlsx"):
    df = pd.read_excel(vf2)
    df = df[df["Iniciativa Estratégica"].notna()].copy()
    df = df.rename(columns={"]": "No.", "Apoio ": "Apoio"})
    df["No."] = df["No."].astype(int)
    for c in ["Linha de Atuação", "Iniciativa Estratégica", "Principais Entregas"]:
        df[c] = df[c].astype(str).str.replace(r"\s*\n\s*", " ", regex=True).str.strip()

    # Objetivo Estratégico a partir das bases antigas (match pelo texto da entrega)
    mapa = {}
    for f in antigas:
        for sh in pd.ExcelFile(f).sheet_names:
            try:
                o = pd.read_excel(f, sheet_name=sh)
            except Exception:
                continue
            if {"Principais Entregas", "Objetivo Estratégico"} <= set(o.columns):
                for _, r in o.dropna(subset=["Objetivo Estratégico"]).iterrows():
                    mapa.setdefault(norm(r["Principais Entregas"]), str(r["Objetivo Estratégico"]).strip())
    df["Objetivo Estratégico"] = df["Objetivo Estratégico"].astype(object)
    preenchidas = 0
    for nome, g in df.groupby("Iniciativa Estratégica"):
        objs = [mapa[norm(e)] for e in g["Principais Entregas"] if norm(e) in mapa]
        if objs:
            df.loc[g.index, "Objetivo Estratégico"] = Counter(objs).most_common(1)[0][0]
            preenchidas += 1

    df = df.sort_values(["No.", "Data de Início", "Data Final"]).reset_index(drop=True)
    df["ID Entrega"] = df.groupby("No.").cumcount().add(1).map(lambda i: f"E{i:03d}")
    df["Reprogramações"] = 0
    df["Última atualização"] = pd.NaT
    df["Comentários"] = ""
    for c in COLS_ENTREGAS:
        if c not in df.columns:
            df[c] = None
    ent = df[COLS_ENTREGAS]

    u = pd.read_excel(bdsen).dropna(subset=["usuario"])
    usuarios = pd.DataFrame({
        "usuario": u["usuario"].astype(str),
        "senha_hash": [senha_hash(str(a), str(b)) for a, b in zip(u["usuario"], u["senha"])],
        "nome": (u["Nome"].astype(str) + " " + u["Sobrenome"].astype(str)).str.strip(),
        "email": u["e-mail"],
        "nivel": u["nivel"].astype(int),
        "status": "ativo",
        "criado_em": pd.Timestamp.today().normalize(),
    })[COLS_USUARIOS]

    leia = pd.DataFrame({"Coluna / Aba": [
        "Entregas", "  No.", "  ID Entrega", "  Data de Início / Data Final", "  Data de Conclusão",
        "  Reprogramações", "  Última atualização", "Usuarios", "  senha_hash", "  nivel", "  status",
        "Historico", "Comentarios",
    ], "Descrição": [
        "Uma linha por entrega. Os dados da iniciativa se repetem em todas as linhas dela.",
        "Número da iniciativa (agrupa as entregas).",
        "Código da entrega dentro da iniciativa (E001, E002...).",
        "Prazo planejado da entrega.",
        "Preencha quando a entrega for concluída. Vazio = não concluída.",
        "Quantas vezes o prazo foi alterado (o painel soma 1 a cada alteração de Data Final).",
        "Data da última edição feita pelo painel (usada no alerta de engajamento).",
        "Usuários do painel.",
        "SHA-256 de 'usuario:senha'. Gere com tools/gerar_hash.py ou deixe o cadastro do painel gerar.",
        "1 = administrador, 2 = editor, 3 = leitura.",
        "ativo / pendente / bloqueado. Novos cadastros entram como pendente.",
        "Registro (backlog) de toda alteração feita pelo painel.",
        "Comentários por iniciativa.",
    ]})

    with pd.ExcelWriter(saida, engine="openpyxl", datetime_format="DD/MM/YYYY", date_format="DD/MM/YYYY") as w:
        ent.to_excel(w, sheet_name="Entregas", index=False)
        usuarios.to_excel(w, sheet_name="Usuarios", index=False)
        pd.DataFrame(columns=COLS_HIST).to_excel(w, sheet_name="Historico", index=False)
        pd.DataFrame(columns=COLS_COMENT).to_excel(w, sheet_name="Comentarios", index=False)
        leia.to_excel(w, sheet_name="LEIA-ME", index=False)
        for ws in w.book.worksheets:
            ws.freeze_panes = "A2"
            for col in ws.columns:
                width = max(len(str(c.value or "")) for c in col[:50])
                ws.column_dimensions[col[0].column_letter].width = min(max(10, width + 2), 60)

    print(f"{saida}: {len(ent)} entregas, {ent['No.'].nunique()} iniciativas, "
          f"{len(usuarios)} usuário(s); Objetivo Estratégico preenchido em {preenchidas} iniciativas")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
