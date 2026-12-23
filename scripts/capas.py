"""Preenche o campo `imagem` (capa do jogo) em _data/jogos_gratis.yml e
_data/promocoes_consoles.yml, com a imagem da página do jogo na Steam.

Uso, na raiz do repositório:
  python scripts/capas.py                      preenche só o que ainda não tem capa
  python scripts/capas.py --busca "Nome"       mostra as capas achadas, sem gravar

Só aceita jogo com o mesmo nome. Sem capa, a página mostra um desenho no lugar.
Só usa a biblioteca padrão.
"""
import json
import re
import subprocess
import sys
import unicodedata
import urllib.parse

ARQUIVOS = ["_data/jogos_gratis.yml", "_data/promocoes_consoles.yml"]
NUMERO = re.compile(r"^(\d+|[ivx]+)$")


def ler(url):
    r = subprocess.run(["curl", "-sfL", "--max-time", "20", url], capture_output=True)
    try:
        return json.loads(r.stdout.decode("utf-8")) if r.returncode == 0 else None
    except ValueError:
        return None


def palavras(nome):
    nome = re.sub(r"[™®©'’]", "", nome.lower())
    nome = "".join(c for c in unicodedata.normalize("NFKD", nome) if not unicodedata.combining(c))
    return re.findall(r"[a-z0-9]+", nome)


def combina(jogo, achado):
    """O nome achado é igual, ou aparece inteiro dentro do nome do item (edições e pacotes)."""
    if jogo == achado:
        return True
    n = len(achado)
    if n < 2:
        return False
    for i in range(len(jogo) - n + 1):
        if jogo[i:i + n] == achado:
            # "Jogo X" não serve de capa para "Jogo X 2"
            return i + n == len(jogo) or not NUMERO.match(jogo[i + n])
    return False


def buscar(termo):
    q = urllib.parse.urlencode({"term": termo, "l": "portuguese", "cc": "BR"})
    dados = ler("https://store.steampowered.com/api/storesearch/?" + q) or {}
    return [(i["id"], i["name"]) for i in dados.get("items", []) if i.get("type") == "app"]


def imagem(app):
    dados = ler(f"https://store.steampowered.com/api/appdetails?appids={app}&filters=basic&cc=br") or {}
    url = (dados.get(str(app)) or {}).get("data", {}).get("header_image", "")
    return url if re.match(r"https://[a-z.]+\.steamstatic\.com/[^\s\"]+$", url) else ""


def capa(nome):
    alvo = palavras(nome)
    achados = buscar(nome) or buscar(" ".join(nome.split()[:3]))
    certos = [a for a in achados if combina(alvo, palavras(a[1]))]
    return imagem(max(certos, key=lambda a: len(palavras(a[1])))[0]) if certos else ""


def preencher(caminho):
    with open(caminho, encoding="utf-8") as f:
        linhas = f.read().split("\n")
    saida, i, novas = [], 0, 0
    while i < len(linhas):
        m = re.match(r"^(\s*)- nome: (.+)$", linhas[i])
        saida.append(linhas[i])
        i += 1
        if not m:
            continue
        recuo = m[1] + "  "
        bloco = []
        while i < len(linhas) and linhas[i].startswith(recuo) and not linhas[i].startswith(recuo + "- "):
            bloco.append(linhas[i])
            i += 1
        campos = {l[len(recuo):].split(":")[0] for l in bloco if not l.startswith(recuo + " ")}
        nome = m[2].strip().strip("\"'")
        # Grupos têm "itens"; assinaturas têm "jogos", cada um com a própria capa
        if not campos & {"itens", "jogos", "imagem"} and "misterioso" not in nome.lower():
            url = capa(nome)
            if url:
                saida.append(f'{recuo}imagem: "{url}"')
                novas += 1
            else:
                print(f"SEM CAPA: {nome} ({caminho})")
        # O que vem dentro de "itens" e "jogos" ainda precisa ser lido
        i -= len(bloco) if campos & {"itens", "jogos"} else 0
        if not campos & {"itens", "jogos"}:
            saida += bloco
    with open(caminho, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(saida))
    print(f"{caminho}: {novas} capas novas")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if sys.argv[1:2] == ["--busca"] and len(sys.argv) == 3:
        for app, nome in buscar(sys.argv[2])[:5]:
            print(nome, imagem(app), sep="\n  ")
    elif len(sys.argv) == 1:
        for arquivo in ARQUIVOS:
            preencher(arquivo)
    else:
        sys.exit(__doc__)
