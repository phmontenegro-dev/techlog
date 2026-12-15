"""
Gerador de relatório PDF de conferência de estoque.

Foca nos lotes com status "Escolha manual", apresentando cada um em um cartão
visual que compara Leitura 1 (C1), Leitura 2 (C2), valor do sistema (SB8) e
o valor final, apoiando a decisão do conferente.

Também detecta automaticamente pares suspeitos: dois lotes do mesmo produto
com nomes muito parecidos (típico de erro de digitação) ou com o mesmo peso,
onde um foi lido só no C1 e outro só no C2 - provavelmente é o mesmo lote.

Uso:
    python gerar_relatorio_conferencia.py <caminho_csv> [caminho_pdf_saida]
"""

import argparse
import csv
import glob
import os
import re
import sys
from collections import defaultdict
from datetime import datetime
from difflib import SequenceMatcher

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm, mm
from reportlab.platypus import (
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

# ------------------------------------------------------------------
# Paleta de cores (uma só, aplicada de forma consistente)
# ------------------------------------------------------------------
COR_OK = colors.HexColor("#2E7D32")          # verde: bateu
COR_ATENCAO = colors.HexColor("#F9A825")     # amarelo: divergência pequena
COR_ALERTA = colors.HexColor("#EF6C00")      # laranja: divergência moderada / falta leitura
COR_CRITICO = colors.HexColor("#C62828")     # vermelho: divergência grande
COR_INFO = colors.HexColor("#1565C0")        # azul: informativo (par suspeito)
COR_CINZA_CLARO = colors.HexColor("#F5F5F5")
COR_CINZA_MEDIO = colors.HexColor("#E0E0E0")
COR_CINZA_ESCURO = colors.HexColor("#424242")
COR_TEXTO = colors.HexColor("#212121")


# ------------------------------------------------------------------
# Leitura e parsing do CSV
# ------------------------------------------------------------------
def parse_numero(valor):
    """Converte string com vírgula/ponto decimal em float. Retorna None se vazio."""
    if valor is None:
        return None
    v = valor.strip()
    if not v:
        return None
    # Prioriza ponto como decimal (formato das colunas c1/c2/sb8),
    # mas aceita vírgula (formato de valor_final)
    v = v.replace(",", ".")
    try:
        return float(v)
    except ValueError:
        return None


def formatar_peso(valor, um="KG"):
    """Formata peso para exibição no padrão brasileiro."""
    if valor is None:
        return "—"
    # Milhar com ponto, decimal com vírgula
    if valor == int(valor):
        s = f"{int(valor):,}".replace(",", ".")
    else:
        s = f"{valor:,.4f}".replace(",", "X").replace(".", ",").replace("X", ".")
        s = s.rstrip("0").rstrip(",")
    return f"{s} {um}"


def carregar_csv(caminho):
    """Lê o CSV e devolve lista de dicts já com números convertidos."""
    itens = []
    with open(caminho, "r", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f, delimiter=";")
        for linha in reader:
            item = {
                "status": (linha.get("status") or "").strip(),
                "rua": (linha.get("rua") or "").strip(),
                "produto": (linha.get("produto") or "").strip(),
                "lote": (linha.get("lote") or "").strip(),
                "um": (linha.get("um") or "").strip(),
                "sem_etiqueta": (linha.get("sem_etiqueta") or "").strip().lower() == "sim",
                "c1": parse_numero(linha.get("c1")),
                "ordem_c1": (linha.get("ordem_c1") or "").strip(),
                "c2": parse_numero(linha.get("c2")),
                "ordem_c2": (linha.get("ordem_c2") or "").strip(),
                "sb8": parse_numero(linha.get("sb8")),
                "valor_final": parse_numero(linha.get("valor_final")),
            }
            itens.append(item)
    return itens


# ------------------------------------------------------------------
# Classificação de divergência por lote
# ------------------------------------------------------------------
def classificar_lote(item):
    """
    Devolve (tag_curta, cor, descricao_longa) sobre o estado da leitura.
    """
    c1, c2 = item["c1"], item["c2"]

    if c1 is None and c2 is None:
        return ("SEM LEITURA", COR_CRITICO, "Nenhuma leitura foi realizada.")

    if c1 is None:
        return ("SÓ C2 LEU", COR_ALERTA, "Apenas o conferente 2 leu esse lote.")

    if c2 is None:
        return ("SÓ C1 LEU", COR_ALERTA, "Apenas o conferente 1 leu esse lote.")

    # Ambos leram: compara
    if abs(c1 - c2) < 0.01:
        return ("PESOS IGUAIS", COR_OK, "Os dois pesos coincidem.")

    base = max(abs(c1), abs(c2), 1e-9)
    diff_pct = abs(c1 - c2) / base * 100

    if diff_pct <= 2:
        return ("DIFERENÇA PEQUENA", COR_ATENCAO, f"Diferença de {diff_pct:.1f}% entre C1 e C2.")
    if diff_pct <= 15:
        return ("DIFERENÇA MODERADA", COR_ALERTA, f"Diferença de {diff_pct:.1f}% entre C1 e C2.")
    return ("DIFERENÇA GRANDE", COR_CRITICO, f"Diferença de {diff_pct:.1f}% entre C1 e C2.")


# ------------------------------------------------------------------
# Detecção de "pares suspeitos" (mesmo lote lido de duas formas)
# ------------------------------------------------------------------
def similaridade_lote(a, b):
    """Similaridade entre dois códigos de lote (0 a 1)."""
    return SequenceMatcher(None, a, b).ratio()


def detectar_pares_suspeitos(itens_escolha_manual):
    """
    Retorna dict {indice_no_grupo: [indice_do_par]} com pares que
    parecem ser o mesmo lote lido de formas diferentes por C1 e C2.

    Critério: mesmo produto, e (nomes de lote muito parecidos OU pesos idênticos),
    e um lote tem só C1 enquanto o outro tem só C2 (ou pesos batem).
    """
    pares = defaultdict(list)
    por_produto = defaultdict(list)
    for idx, item in enumerate(itens_escolha_manual):
        por_produto[item["produto"]].append(idx)

    for produto, indices in por_produto.items():
        if len(indices) < 2:
            continue
        for i in range(len(indices)):
            for j in range(i + 1, len(indices)):
                a = itens_escolha_manual[indices[i]]
                b = itens_escolha_manual[indices[j]]

                # Peso lido em cada um (o único que tem)
                peso_a = a["c1"] if a["c1"] is not None else a["c2"]
                peso_b = b["c1"] if b["c1"] is not None else b["c2"]

                # Só faz sentido comparar se cada um tem exatamente uma leitura,
                # e essas leituras vêm de conferentes diferentes.
                a_so_c1 = a["c1"] is not None and a["c2"] is None
                a_so_c2 = a["c2"] is not None and a["c1"] is None
                b_so_c1 = b["c1"] is not None and b["c2"] is None
                b_so_c2 = b["c2"] is not None and b["c1"] is None

                conferentes_diferentes = (a_so_c1 and b_so_c2) or (a_so_c2 and b_so_c1)
                if not conferentes_diferentes:
                    continue

                nomes_parecidos = similaridade_lote(a["lote"], b["lote"]) >= 0.80
                pesos_iguais = (
                    peso_a is not None and peso_b is not None
                    and abs(peso_a - peso_b) < 0.01
                )

                if nomes_parecidos or pesos_iguais:
                    motivo = []
                    if nomes_parecidos:
                        motivo.append("nomes de lote quase idênticos")
                    if pesos_iguais:
                        motivo.append("mesmo peso lido")
                    pares[indices[i]].append((indices[j], ", ".join(motivo)))
                    pares[indices[j]].append((indices[i], ", ".join(motivo)))
    return pares


# ------------------------------------------------------------------
# Componentes visuais
# ------------------------------------------------------------------
def _estilo_texto(size=9, bold=False, color=COR_TEXTO, align="LEFT"):
    return ParagraphStyle(
        name=f"txt_{size}_{bold}_{color}",
        fontName="Helvetica-Bold" if bold else "Helvetica",
        fontSize=size,
        leading=size + 2,
        textColor=color,
        alignment={"LEFT": 0, "CENTER": 1, "RIGHT": 2}.get(align, 0),
    )


def montar_cartao_escolha_manual(item, par_info=None):
    """
    Monta um KeepTogether com o cartão visual de um lote em Escolha Manual.
    par_info: lista de tuplas (item_par, motivo) ou None.
    """
    tag, cor_tag, descricao = classificar_lote(item)
    um = item["um"] or "KG"

    # ---- Badge grande com o número da ordem (define a sequência da rua) ----
    ordens = []
    for campo in ("ordem_c1", "ordem_c2"):
        try:
            ordens.append(int(item[campo]))
        except (ValueError, TypeError):
            pass
    ordem_principal = min(ordens) if ordens else "—"

    ordem_badge_p = Paragraph(
        f'<font color="white"><b>{ordem_principal}</b></font>',
        ParagraphStyle(
            name="ordem_badge",
            fontName="Helvetica-Bold",
            fontSize=22,
            leading=26,
            textColor=colors.white,
            alignment=1,
            backColor=COR_CINZA_ESCURO,
        ),
    )
    ordem_badge_label = Paragraph(
        '<font color="white" size="6"><b>ORDEM</b></font>',
        ParagraphStyle(
            name="ordem_lbl",
            fontName="Helvetica-Bold",
            fontSize=6,
            leading=7,
            alignment=1,
            backColor=COR_CINZA_ESCURO,
        ),
    )
    ordem_badge = Table(
        [[ordem_badge_label], [ordem_badge_p]],
        colWidths=[1.6 * cm],
        rowHeights=[0.35 * cm, 0.9 * cm],
    )
    ordem_badge.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), COR_CINZA_ESCURO),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
    ]))

    # ---- Cabeçalho do cartão: ordem + badge de status + produto/lote ----
    badge = Paragraph(
        f'<font color="white"><b> {tag} </b></font>',
        ParagraphStyle(
            name="badge",
            fontName="Helvetica-Bold",
            fontSize=9,
            leading=11,
            textColor=colors.white,
            alignment=1,
            backColor=cor_tag,
            borderPadding=(3, 6, 3, 6),
        ),
    )

    prod_lote = Paragraph(
        f'<b>Produto:</b> <font color="#1565C0"><b>{item["produto"]}</b></font> &nbsp;&nbsp;'
        f'<b>Lote:</b> <font name="Courier"><b>{item["lote"]}</b></font>'
        + (f' &nbsp;<font color="#EF6C00"><b>[SEM ETIQUETA]</b></font>' if item["sem_etiqueta"] else ""),
        _estilo_texto(size=10),
    )

    header_table = Table(
        [[ordem_badge, badge, prod_lote]],
        colWidths=[1.6 * cm, 4.2 * cm, None],
    )
    header_table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ("LEFTPADDING", (0, 0), (0, 0), 0),
    ]))

    # ---- Grade 4 colunas: C1 | C2 | SB8 | Valor final ----
    def celula_leitura(titulo, peso, ordem, destaque=False, cor_destaque=COR_CINZA_MEDIO):
        cor_titulo = colors.white if destaque else COR_CINZA_ESCURO
        cor_bg_titulo = cor_destaque if destaque else COR_CINZA_MEDIO

        cor_peso_texto = COR_TEXTO
        peso_str = formatar_peso(peso, um) if peso is not None else "— não lido —"
        if peso is None:
            cor_peso_texto = COR_CRITICO

        ordem_str = f"ordem {ordem}" if ordem else "sem ordem"
        cor_ordem = COR_CINZA_ESCURO if ordem else COR_CRITICO

        titulo_p = Paragraph(
            f'<font color="{cor_titulo.hexval()}"><b>{titulo}</b></font>',
            ParagraphStyle(name="t", fontName="Helvetica-Bold", fontSize=8,
                           leading=10, alignment=1, backColor=cor_bg_titulo,
                           borderPadding=(2, 3, 2, 3)),
        )
        peso_p = Paragraph(
            f'<font color="{cor_peso_texto.hexval()}"><b>{peso_str}</b></font>',
            _estilo_texto(size=13, bold=True, align="CENTER"),
        )
        ordem_p = Paragraph(
            f'<font color="{cor_ordem.hexval()}"><b>{ordem_str}</b></font>',
            _estilo_texto(size=9, bold=True, align="CENTER"),
        )

        return [titulo_p, peso_p, ordem_p]

    col_c1 = celula_leitura("LEITURA 1 (C1)", item["c1"], item["ordem_c1"], destaque=True, cor_destaque=COR_INFO)
    col_c2 = celula_leitura("LEITURA 2 (C2)", item["c2"], item["ordem_c2"], destaque=True, cor_destaque=COR_INFO)

    # SB8 (sistema)
    sb8_titulo = Paragraph(
        '<font color="white"><b>SISTEMA (SB8)</b></font>',
        ParagraphStyle(name="sb8t", fontName="Helvetica-Bold", fontSize=8,
                       leading=10, alignment=1, backColor=COR_CINZA_ESCURO,
                       borderPadding=(2, 3, 2, 3)),
    )
    sb8_peso = Paragraph(
        f'<b>{formatar_peso(item["sb8"], um)}</b>' if item["sb8"] is not None else '— sem valor —',
        _estilo_texto(size=13, bold=True, align="CENTER",
                      color=COR_TEXTO if item["sb8"] is not None else COR_CINZA_ESCURO),
    )
    col_sb8 = [sb8_titulo, sb8_peso, Paragraph("&nbsp;", _estilo_texto(size=9))]

    # Valor final: fica em branco para o conferente preencher à mão
    vf_titulo = Paragraph(
        '<font color="white"><b>VALOR FINAL</b></font>',
        ParagraphStyle(name="vft", fontName="Helvetica-Bold", fontSize=8,
                       leading=10, alignment=1, backColor=COR_OK,
                       borderPadding=(2, 3, 2, 3)),
    )
    # Linha de preenchimento manual (sublinhada) + rótulo pequeno com a unidade
    vf_espaco = Paragraph(
        '<font color="#BDBDBD"><u>' + "&nbsp;" * 30 + f'</u></font> <font size="8" color="#9E9E9E">{um}</font>',
        _estilo_texto(size=13, bold=True, align="CENTER"),
    )
    col_vf = [vf_titulo, vf_espaco, Paragraph("&nbsp;", _estilo_texto(size=9))]

    grade = Table(
        [[col_c1, col_c2, col_sb8, col_vf]],
        colWidths=[6.2 * cm, 6.2 * cm, 6.2 * cm, 6.2 * cm],
    )
    grade.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BOX", (0, 0), (0, -1), 0.5, COR_CINZA_MEDIO),
        ("BOX", (1, 0), (1, -1), 0.5, COR_CINZA_MEDIO),
        ("BOX", (2, 0), (2, -1), 0.5, COR_CINZA_MEDIO),
        ("BOX", (3, 0), (3, -1), 0.5, COR_CINZA_MEDIO),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))

    # ---- Rodapé do cartão: análise + par suspeito ----
    linhas_rodape = []
    linhas_rodape.append(
        Paragraph(
            f'<b>Análise:</b> {descricao}',
            _estilo_texto(size=8, color=COR_CINZA_ESCURO),
        )
    )

    # Se ambos leram e são diferentes, mostrar a diferença absoluta
    if item["c1"] is not None and item["c2"] is not None and abs(item["c1"] - item["c2"]) >= 0.01:
        diff = item["c1"] - item["c2"]
        sinal = "+" if diff > 0 else "−"
        linhas_rodape.append(
            Paragraph(
                f'<b>Diferença C1 − C2:</b> <font color="{cor_tag.hexval()}"><b>{sinal}{formatar_peso(abs(diff), um)}</b></font>',
                _estilo_texto(size=8, color=COR_CINZA_ESCURO),
            )
        )

    # Par suspeito
    if par_info:
        for par_item, motivo in par_info:
            linhas_rodape.append(
                Paragraph(
                    f'<font color="{COR_INFO.hexval()}"><b>⚠ Possível mesmo lote:</b></font> '
                    f'<font name="Courier">{par_item["lote"]}</font> '
                    f'(mesmo produto — {motivo}). '
                    f'Confira se um dos códigos foi digitado errado.',
                    _estilo_texto(size=8, color=COR_INFO),
                )
            )

    rodape = Table(
        [[linha] for linha in linhas_rodape],
        colWidths=[24.8 * cm],
    )
    rodape.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), COR_CINZA_CLARO),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 2),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
    ]))

    # ---- Cartão final envolvendo tudo ----
    cartao = Table(
        [[header_table], [grade], [rodape]],
        colWidths=[24.8 * cm],
    )
    cartao.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 1.5, cor_tag),
        ("BACKGROUND", (0, 0), (-1, 0), colors.white),
        ("LINEBELOW", (0, 0), (-1, 0), 0.5, COR_CINZA_MEDIO),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
    ]))

    return KeepTogether([cartao, Spacer(1, 5 * mm)])


def montar_cabecalho(rua, data_str, itens):
    """Título e resumo geral no topo do PDF."""
    total = len(itens)
    escolha_manual = [i for i in itens if i["status"].lower() == "escolha manual"]
    bateu = [i for i in itens if i["status"].lower() == "bateu"]

    somente_c1 = sum(1 for i in escolha_manual if i["c1"] is not None and i["c2"] is None)
    somente_c2 = sum(1 for i in escolha_manual if i["c2"] is not None and i["c1"] is None)
    ambos_divergentes = sum(
        1 for i in escolha_manual
        if i["c1"] is not None and i["c2"] is not None and abs(i["c1"] - i["c2"]) >= 0.01
    )

    titulo = Paragraph(
        f'<font color="{COR_CINZA_ESCURO.hexval()}"><b>Relatório de Conferência — Rua {rua}</b></font>',
        ParagraphStyle(name="titulo", fontName="Helvetica-Bold", fontSize=18,
                       leading=22, textColor=COR_CINZA_ESCURO),
    )
    subtitulo = Paragraph(
        f'Gerado em {data_str}',
        _estilo_texto(size=9, color=COR_CINZA_ESCURO),
    )

    # Cards de resumo
    def card_resumo(titulo, valor, cor):
        return Table(
            [[Paragraph(f'<font color="white"><b>{titulo}</b></font>',
                        ParagraphStyle(name="ct", fontName="Helvetica-Bold", fontSize=8,
                                       leading=10, alignment=1, textColor=colors.white))],
             [Paragraph(f'<font color="{cor.hexval()}"><b>{valor}</b></font>',
                        ParagraphStyle(name="cv", fontName="Helvetica-Bold", fontSize=22,
                                       leading=26, alignment=1))]],
            colWidths=[4.5 * cm],
            style=TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), cor),
                ("BACKGROUND", (0, 1), (-1, 1), colors.white),
                ("BOX", (0, 0), (-1, -1), 0.5, cor),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]),
        )

    resumo = Table(
        [[
            card_resumo("TOTAL DE LOTES", str(total), COR_CINZA_ESCURO),
            card_resumo("BATERAM", str(len(bateu)), COR_OK),
            card_resumo("ESCOLHA MANUAL", str(len(escolha_manual)), COR_ALERTA),
            card_resumo("SÓ C1 LEU", str(somente_c1), COR_ALERTA),
            card_resumo("SÓ C2 LEU", str(somente_c2), COR_ALERTA),
            card_resumo("C1 ≠ C2", str(ambos_divergentes), COR_CRITICO),
        ]],
        colWidths=[4.5 * cm] * 6,
    )
    resumo.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 2),
        ("RIGHTPADDING", (0, 0), (-1, -1), 2),
    ]))

    return [titulo, subtitulo, Spacer(1, 4 * mm), resumo, Spacer(1, 6 * mm)]


# ------------------------------------------------------------------
# Numeração de rodapé
# ------------------------------------------------------------------
def rodape_pagina(canvas_obj, doc):
    canvas_obj.saveState()
    canvas_obj.setFont("Helvetica", 8)
    canvas_obj.setFillColor(COR_CINZA_ESCURO)

    # Esquerda: identificação do relatório
    canvas_obj.drawString(
        1.5 * cm,
        1 * cm,
        "Relatório de conferência — gerado automaticamente",
    )

    # Centro: linha pra assinatura do conferente — presente em todas as
    # páginas porque a folha é frequentemente separada/arquivada por página.
    # "Conferido por:" em texto normal, seguido da linha de assinatura
    # desenhada como um traço (não underscores — fica mais nítido).
    canvas_obj.drawCentredString(
        doc.pagesize[0] / 2 - 3.5 * cm,
        1 * cm,
        "Conferido por:",
    )
    # Linha fina pra assinar — cerca de 7 cm, logo à direita do rótulo
    linha_inicio = doc.pagesize[0] / 2 - 2.3 * cm
    linha_fim    = doc.pagesize[0] / 2 + 4.7 * cm
    canvas_obj.setLineWidth(0.5)
    canvas_obj.line(linha_inicio, 1 * cm - 0.5, linha_fim, 1 * cm - 0.5)

    # Direita: paginação
    canvas_obj.drawRightString(
        doc.pagesize[0] - 1.5 * cm,
        1 * cm,
        f"Página {doc.page}",
    )
    canvas_obj.restoreState()


# ------------------------------------------------------------------
# Detecção da rua/data pelo nome do arquivo (fallback)
# ------------------------------------------------------------------
def extrair_rua_data(caminho_csv, itens):
    nome = os.path.basename(caminho_csv)
    # padrão esperado: conferencia_RUA_YYYY-MM-DD.csv
    m = re.match(r"conferencia_([^_]+)_(\d{4}-\d{2}-\d{2})", nome, re.IGNORECASE)
    if m:
        rua = m.group(1)
        data = m.group(2)
        try:
            data_fmt = datetime.strptime(data, "%Y-%m-%d").strftime("%d/%m/%Y")
        except ValueError:
            data_fmt = data
        return rua, data_fmt
    # fallback: pega rua dos próprios dados
    rua = itens[0]["rua"] if itens else "?"
    return rua, datetime.now().strftime("%d/%m/%Y")


# ------------------------------------------------------------------
# Função principal
# ------------------------------------------------------------------
def gerar_relatorio(caminho_csv, caminho_pdf=None):
    itens = carregar_csv(caminho_csv)
    rua, data_str = extrair_rua_data(caminho_csv, itens)

    if caminho_pdf is None:
        base = os.path.splitext(os.path.basename(caminho_csv))[0]
        caminho_pdf = os.path.join(os.path.dirname(caminho_csv) or ".", f"{base}.pdf")

    escolha_manual = [i for i in itens if i["status"].lower() == "escolha manual"]
    bateu = [i for i in itens if i["status"].lower() == "bateu"]

    # Ordenar pela sequência física da conferência: a menor ordem entre C1 e C2
    # (isto é, a primeira vez em que o lote foi visto por qualquer conferente).
    # Lotes sem nenhuma ordem vão pro fim.
    def chave_ordem(item):
        ordens = []
        for campo in ("ordem_c1", "ordem_c2"):
            try:
                ordens.append(int(item[campo]))
            except (ValueError, TypeError):
                pass
        primeira = min(ordens) if ordens else 10**9
        return (primeira, item["lote"])

    escolha_manual.sort(key=chave_ordem)

    # Detectar pares suspeitos (índices dentro da lista ordenada)
    pares = detectar_pares_suspeitos(escolha_manual)

    # Montar documento
    doc = SimpleDocTemplate(
        caminho_pdf,
        pagesize=landscape(A4),
        leftMargin=1.5 * cm,
        rightMargin=1.5 * cm,
        topMargin=1.2 * cm,
        bottomMargin=1.5 * cm,
        title=f"Conferência {rua} — {data_str}",
    )

    story = []
    story.extend(montar_cabecalho(rua, data_str, itens))

    # Seção de escolha manual
    if escolha_manual:
        story.append(Paragraph(
            f'<b>Lotes com escolha manual ({len(escolha_manual)})</b> — requerem decisão do conferente',
            ParagraphStyle(name="secao_em", fontName="Helvetica-Bold", fontSize=12,
                           leading=16, textColor=COR_ALERTA, spaceAfter=6),
        ))
        story.append(Paragraph(
            'Ordenados pela sequência da conferência (número em destaque à esquerda de cada cartão).',
            _estilo_texto(size=8, color=COR_CINZA_ESCURO),
        ))
        story.append(Spacer(1, 4 * mm))

        for idx, item in enumerate(escolha_manual):
            par_info = []
            for outro_idx, motivo in pares.get(idx, []):
                par_info.append((escolha_manual[outro_idx], motivo))
            story.append(montar_cartao_escolha_manual(item, par_info if par_info else None))

    doc.build(story, onFirstPage=rodape_pagina, onLaterPages=rodape_pagina)
    return caminho_pdf


def expandir_entradas(entradas):
    """
    Expande argumentos da CLI em uma lista final de arquivos .csv:
    - se for uma pasta, pega todos os .csv dentro dela (sem recursão);
    - se for um glob (*, ?, [ ]), expande;
    - se for um arquivo, usa direto.
    """
    resultado = []
    for entrada in entradas:
        if os.path.isdir(entrada):
            achados = sorted(glob.glob(os.path.join(entrada, "*.csv")))
            if not achados:
                print(f"  aviso: nenhum .csv em '{entrada}'", file=sys.stderr)
            resultado.extend(achados)
        elif any(c in entrada for c in "*?["):
            achados = sorted(glob.glob(entrada))
            if not achados:
                print(f"  aviso: padrão '{entrada}' não casou com nenhum arquivo", file=sys.stderr)
            resultado.extend(achados)
        elif os.path.isfile(entrada):
            resultado.append(entrada)
        else:
            print(f"  aviso: '{entrada}' não é arquivo, pasta ou glob válido", file=sys.stderr)
    # remover duplicatas mantendo ordem
    vistos = set()
    unicos = []
    for c in resultado:
        c_abs = os.path.abspath(c)
        if c_abs not in vistos:
            vistos.add(c_abs)
            unicos.append(c)
    return unicos


def _cli():
    parser = argparse.ArgumentParser(
        description="Gera relatório PDF de conferência a partir de um ou mais CSVs.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Exemplos:\n"
            "  gerar_relatorio_conferencia.py conferencia_A12_2026-09-05.csv\n"
            "  gerar_relatorio_conferencia.py conferencia_*.csv\n"
            "  gerar_relatorio_conferencia.py pasta_com_csvs/\n"
            "  gerar_relatorio_conferencia.py *.csv -o relatorios/\n"
        ),
    )
    parser.add_argument(
        "entradas", nargs="+",
        help="Arquivos .csv, padrões glob (ex: *.csv) ou pastas.",
    )
    parser.add_argument(
        "-o", "--saida", default=None,
        help="Pasta onde salvar os PDFs. Se omitido, cada PDF é salvo ao lado do seu CSV.",
    )
    args = parser.parse_args()

    arquivos = expandir_entradas(args.entradas)
    if not arquivos:
        print("Nenhum arquivo CSV para processar.", file=sys.stderr)
        sys.exit(1)

    if args.saida:
        os.makedirs(args.saida, exist_ok=True)

    print(f"Processando {len(arquivos)} arquivo(s)...\n")
    ok, falhou = 0, 0
    for i, csv_path in enumerate(arquivos, 1):
        base = os.path.splitext(os.path.basename(csv_path))[0]
        if args.saida:
            pdf_path = os.path.join(args.saida, f"{base}.pdf")
        else:
            pdf_path = os.path.join(os.path.dirname(csv_path) or ".", f"{base}.pdf")
        try:
            gerar_relatorio(csv_path, pdf_path)
            print(f"  [{i}/{len(arquivos)}] OK   {csv_path}  ->  {pdf_path}")
            ok += 1
        except Exception as e:
            print(f"  [{i}/{len(arquivos)}] ERRO {csv_path}: {e}", file=sys.stderr)
            falhou += 1

    print(f"\nConcluído: {ok} gerado(s), {falhou} com erro.")
    sys.exit(0 if falhou == 0 else 2)


if __name__ == "__main__":
    _cli()
