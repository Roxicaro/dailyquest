// Páginas /jogos-gratis/ e /promocoes/: esconde o que venceu e mostra o que
// começou desde a última montagem do site, que só acontece quando há publicação.
//   data-grupo: bloco que some quando não tem nenhum item visível
//   data-item: item, com data-de e data-ate opcionais (data ISO com fuso)
//   data-prazo / data-acaba-logo: texto do prazo e o aviso das últimas 48 horas
//   data-destaque: grupo com um item em destaque: "prazo" (o que acaba antes) ou "desconto" (o maior)
//   data-relogio: contagem regressiva, só no item em destaque
//   data-filtros / data-filtro / data-plat: botões de plataforma; data-so: bloco de uma plataforma só
//   data-vazio: mensagem mostrada quando não sobra nenhum item na página
(function () {
  var HORA = 60 * 60 * 1000;
  var LOGO = 48 * HORA;
  var filtro = "";

  function todos(seletor, dentro) {
    return Array.prototype.slice.call((dentro || document).querySelectorAll(seletor));
  }
  function ate(item) {
    return item.dataset.ate ? Date.parse(item.dataset.ate) : Infinity;
  }
  function serve(item, plataforma) {
    return !plataforma || (item.dataset.plat || "").split(" ").indexOf(plataforma) >= 0;
  }

  function atualizar() {
    var agora = Date.now();
    var vivos = todos("[data-item]").filter(function (item) {
      var de = item.dataset.de ? Date.parse(item.dataset.de) : -Infinity;
      return agora >= de && agora < ate(item);
    });

    todos("[data-filtro]").forEach(function (botao) {
      var plataforma = botao.dataset.filtro;
      if (!plataforma) return;
      var n = vivos.filter(function (item) { return serve(item, plataforma); }).length;
      botao.querySelector("span").textContent = n;
      botao.hidden = n === 0;
      if (n === 0 && filtro === plataforma) filtro = "";
    });
    todos("[data-filtro]").forEach(function (botao) {
      botao.setAttribute("aria-pressed", String(botao.dataset.filtro === filtro));
    });
    todos("[data-so]").forEach(function (bloco) {
      bloco.hidden = !!filtro && bloco.dataset.so !== filtro;
    });

    todos("[data-grupo]").forEach(function (grupo) {
      var itens = todos("[data-item]", grupo);
      var visiveis = itens.filter(function (item) {
        item.hidden = vivos.indexOf(item) < 0 || !serve(item, filtro);
        var logo = ate(item) - agora < LOGO;
        var prazo = item.querySelector("[data-prazo]");
        if (prazo) {
          prazo.classList.toggle("acaba-logo", logo);
          prazo.querySelector("[data-acaba-logo]").hidden = !logo;
        }
        return !item.hidden;
      });
      grupo.hidden = visiveis.length === 0;

      var destaque = null;
      if (grupo.dataset.destaque === "prazo") {
        visiveis.forEach(function (item) {
          if (ate(item) < (destaque ? ate(destaque) : Infinity)) destaque = item;
        });
      } else if (grupo.dataset.destaque === "desconto") {
        visiveis.forEach(function (item) {
          if (!destaque || +item.dataset.desconto > +destaque.dataset.desconto) destaque = item;
        });
      }
      itens.forEach(function (item) { item.classList.toggle("destaque", item === destaque); });
      var resto = visiveis.length - (destaque ? 1 : 0);
      grupo.classList.toggle("so-destaques", resto === 0);
      grupo.classList.toggle("so-um", resto === 1);
    });

    var vazio = document.querySelector("[data-vazio]");
    if (vazio) vazio.hidden = vivos.length > 0;
    contar();
  }

  function contar() {
    todos("[data-relogio]").forEach(function (relogio) {
      var item = relogio.closest("[data-item]");
      var falta = ate(item) - Date.now();
      relogio.hidden = !item.classList.contains("destaque") || falta <= 0;
      if (relogio.hidden) return;
      var s = Math.floor(falta / 1000);
      var partes = falta < LOGO
        ? [[Math.floor(s / 3600), "horas"], [Math.floor(s / 60) % 60, "min"], [s % 60, "seg"]]
        : [[Math.floor(s / 86400), "dias"], [Math.floor(s / 3600) % 24, "horas"], [Math.floor(s / 60) % 60, "min"]];
      partes.forEach(function (parte, i) {
        relogio.children[i].children[0].textContent = (parte[0] < 10 ? "0" : "") + parte[0];
        relogio.children[i].children[1].textContent = parte[1];
      });
    });
  }

  var filtros = document.querySelector("[data-filtros]");
  if (filtros) {
    filtros.hidden = false;
    filtros.addEventListener("click", function (e) {
      var botao = e.target.closest("[data-filtro]");
      if (!botao) return;
      filtro = botao.dataset.filtro;
      atualizar();
    });
  }

  atualizar();
  setInterval(atualizar, 60 * 1000);
  if (document.querySelector("[data-relogio]")) setInterval(function () {
    // Na virada do prazo, troca o destaque na hora
    var atual = document.querySelector(".destaque[data-ate]");
    if (atual && ate(atual) <= Date.now()) atualizar(); else contar();
  }, 1000);
})();
