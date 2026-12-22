// Páginas /jogos-gratis/ e /promocoes/: esconde o que venceu e mostra o que
// começou desde a última montagem do site, que só acontece quando há publicação.
//   data-grupo: bloco que some quando não tem nenhum item visível
//   data-item: item, com data-de e data-ate opcionais (data ISO com fuso)
//   data-prazo / data-acaba-logo: texto do prazo e o aviso das últimas 48 horas
//   data-vazio: mensagem mostrada quando não sobra nenhum item na página
(function () {
  var LOGO = 48 * 60 * 60 * 1000;

  function atualizar() {
    var agora = Date.now();
    var total = 0;
    document.querySelectorAll("[data-grupo]").forEach(function (grupo) {
      var visiveis = 0;
      grupo.querySelectorAll("[data-item]").forEach(function (item) {
        var de = item.dataset.de ? Date.parse(item.dataset.de) : -Infinity;
        var ate = item.dataset.ate ? Date.parse(item.dataset.ate) : Infinity;
        item.hidden = agora < de || agora >= ate;
        if (!item.hidden) visiveis++;
        var logo = ate - agora < LOGO;
        var prazo = item.querySelector("[data-prazo]");
        if (prazo) {
          prazo.classList.toggle("acaba-logo", logo);
          prazo.querySelector("[data-acaba-logo]").hidden = !logo;
        }
      });
      grupo.hidden = visiveis === 0;
      total += visiveis;
    });
    var vazio = document.querySelector("[data-vazio]");
    if (vazio) vazio.hidden = total > 0;
  }

  atualizar();
  setInterval(atualizar, 60 * 1000);
})();
