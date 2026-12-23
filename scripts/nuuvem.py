"""Gera _data/nuuvem.yml com os mais vendidos em promoção na Nuuvem.

Uso, na raiz do repositório: python scripts/nuuvem.py
Só usa a biblioteca padrão. Se a leitura falhar ou vier incompleta, sai com
erro e não mexe no arquivo que já existe.
"""
import datetime
import html
import json
import re
import subprocess
import sys
import unicodedata

CATALOGO = "https://www.nuuvem.com/br-pt/catalog/price/promo/sort/bestselling/sort-mode/desc"
DESTINO = "_data/nuuvem.yml"
PAGINAS = 4
MAIS_VENDIDOS = 13      # um vira o destaque; os outros 12 fecham as linhas de 3
BARATOS = 9
TETO_BARATO = 3000      # centavos
DESCONTO_MINIMO = 25    # %
MAX_POR_SERIE = 2
BRASILIA = datetime.timezone(datetime.timedelta(hours=-3))
CAPA = "https://assets.nuuvem.com/image/upload/"
ROMANOS = re.compile(r"^[IVX]+$")
MINUSCULAS = {"OF", "THE", "AND", "DE", "DO", "DA", "E"}


def baixar(pagina):
    url = CATALOGO + (f"/page/{pagina}" if pagina > 1 else "")
    r = subprocess.run(["curl", "-sfL", "--max-time", "40", "-A", "Mozilla/5.0", url], capture_output=True)
    if r.returncode:
        sys.exit(f"ERRO: a página {pagina} da Nuuvem não abriu (curl {r.returncode}). Nada foi alterado.")
    return r.stdout.decode("utf-8", "replace")


def limpar_nome(nome):
    nome = re.sub(r"[™®©]", "", nome)
    nome = re.sub(r"\s*/\s*BIOHAZARD.*$", "", nome, flags=re.I)
    nome = re.sub(r"\s+", " ", nome).strip()
    if nome.upper() == nome and len(re.findall(r"[A-Z]", nome)) > 4:
        partes = []
        for i, p in enumerate(nome.split(" ")):
            if ROMANOS.match(p):
                partes.append(p)
            elif i and p in MINUSCULAS:
                partes.append(p.lower())
            else:
                partes.append(p[:1] + p[1:].lower())
        nome = " ".join(partes)
    return nome


def serie(nome):
    s = unicodedata.normalize("NFKD", nome.lower())
    return " ".join(re.findall(r"[a-z]+", s.replace("'", ""))[:2])


def reais(centavos):
    return f"{centavos // 100:,}".replace(",", ".") + f",{centavos % 100:02d}"


def atributo(trecho, nome):
    m = re.search(nome + r'="(.*?)"', trecho, re.S)
    return json.loads(html.unescape(m[1])) if m else None


def ler(pagina, agora):
    for card in baixar(pagina).split("game-card__product-name")[1:]:
        try:
            produto = atributo(card, "product-data-value")
            preco, base = atributo(card, "data-price"), atributo(card, "data-base-price")
            extra = produto["ga4_item"]
            if not preco["e"] or extra.get("item_category4") == "DLC":
                continue
            fim = datetime.datetime.fromisoformat(preco["e"]).astimezone(BRASILIA)
            desconto = int(re.search(r"product-price--discount\">\s*-(\d+)%", card)[1])
            url = produto["url"]
        except (KeyError, TypeError, ValueError):
            continue
        capa = str(produto.get("image_url") or "")
        if re.match(re.escape(CAPA) + r"v1/[\w./-]+$", capa):
            capa = capa.replace("/upload/v1/", "/upload/t_banner_big/v1/")  # versão pequena, de 460x215
        else:
            capa = ""
        calculado = 100 - 100 * preco["v"] / base["v"]
        if fim <= agora or desconto < DESCONTO_MINIMO or abs(calculado - desconto) > 1.5:
            continue
        if not url.startswith("https://www.nuuvem.com/br-pt/item/"):
            continue
        yield {
            "nome": limpar_nome(produto["name"]),
            "chave": extra.get("item_category3", "").replace("(Ativação Direta)", "").replace(" - Minecraft", "").strip(),
            "url": url,
            "imagem": capa,
            "antes": reais(base["v"]),
            "preco": reais(preco["v"]),
            "centavos": preco["v"],
            "desconto": desconto,
            "ate": fim.strftime("%Y-%m-%d" if fim.strftime("%H:%M") == "23:59" else "%Y-%m-%d %H:%M"),
        }


def escolher(jogos, quantos, usados):
    series, lista = {}, []
    for j in jogos:
        s = serie(j["nome"])
        if j["url"] in usados or series.get(s, 0) >= MAX_POR_SERIE:
            continue
        series[s] = series.get(s, 0) + 1
        usados.add(j["url"])
        lista.append(j)
        if len(lista) == quantos:
            break
    return lista


def main():
    agora = datetime.datetime.now(BRASILIA)
    jogos = [j for p in range(1, PAGINAS + 1) for j in ler(p, agora)]
    usados = set()
    grupos = [
        ("Mais vendidos com desconto", escolher(jogos, MAIS_VENDIDOS, usados)),
        ("Por até R$ 30", escolher([j for j in jogos if j["centavos"] <= TETO_BARATO], BARATOS, usados)),
    ]
    if len(grupos[0][1]) < MAIS_VENDIDOS or len(grupos[1][1]) < 3:
        sys.exit(f"ERRO: só {len(jogos)} jogos lidos; a página da Nuuvem pode ter mudado. Nada foi alterado.")
    s = lambda v: json.dumps(v, ensure_ascii=False)
    linhas = [
        "# Gerado por scripts/nuuvem.py. Não edite à mão: a rotina diária refaz este arquivo.",
        "# O link de parceiro é montado na página, a partir de nuuvem_parceiro em _config.yml.",
        f"atualizado: {s(agora.strftime('%Y-%m-%d %H:%M'))}",
        "grupos:",
    ]
    for nome, itens in grupos:
        linhas += [f"  - nome: {s(nome)}", "    itens:"]
        for j in itens:
            linhas.append(f"      - nome: {s(j['nome'])}")
            for campo in ("chave", "url", "imagem", "antes", "preco", "desconto", "ate"):
                if j[campo] != "":
                    linhas.append(f"        {campo}: {s(j[campo])}")
    with open(DESTINO, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(linhas) + "\n")
    for nome, itens in grupos:
        print(f"{nome}: " + "; ".join(f"{j['nome']} R$ {j['preco']} (-{j['desconto']}%)" for j in itens))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
