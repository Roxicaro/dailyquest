# Daily Quest: site

Site da newsletter Daily Quest, publicado com GitHub Pages (Jekyll). O GitHub monta o site sozinho a cada alteração: não é preciso instalar nada no computador.

## Estrutura

| Caminho | O que é |
|---|---|
| `_config.yml` | Nome, descrição, endereço base e endereço do formulário de inscrição |
| `_posts/` | As edições, uma por arquivo |
| `index.html` | Página inicial com o formulário de inscrição |
| `edicoes/index.html` | Lista de todas as edições |
| `jogos-gratis/index.html` | Página de jogos grátis; os itens ficam em `_data/jogos_gratis.yml` e somem sozinhos quando o prazo acaba |
| `promocoes/index.html` | Página de promoções. PC: `_data/nuuvem.yml`, gerado por `python scripts/nuuvem.py`; consoles: `_data/promocoes_consoles.yml` |
| `scripts/capas.py` | Preenche as capas que faltam nos jogos grátis e nas promoções de console, com a imagem da Steam |
| `privacidade.md` | Política de privacidade (LGPD) |
| `_layouts/`, `_includes/` | Modelos das páginas |
| `assets/css/style.css` | Visual do site |
| `assets/js/signup.js` | Envio do formulário de inscrição |

## Como publicar uma nova edição

1. Crie um arquivo em `_posts/` com o nome `AAAA-MM-DD-edicao-NN.md`, por exemplo `2026-12-04-edicao-02.md`.
2. Comece o arquivo com este cabeçalho:

   ```
   ---
   layout: post
   numero: 2
   title: "Título da edição"
   description: "Resumo de uma linha, usado no Google e no compartilhamento."
   ---
   ```

3. Escreva a edição em Markdown abaixo do cabeçalho.
4. Salve no GitHub. Em um ou dois minutos a edição aparece no site.

## Configurações pendentes

- `signup_endpoint` em `_config.yml`: endereço do Google Apps Script que recebe as inscrições. Enquanto estiver vazio, o formulário avisa que as inscrições abrem em breve.
- `baseurl` em `_config.yml`: fica `""` porque o site usa o domínio próprio dailyquest.com.br (arquivo `CNAME`).
