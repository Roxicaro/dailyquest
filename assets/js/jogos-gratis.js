// Página /jogos-gratis/: esconde o que venceu e mostra o que começou desde a
// última montagem do site, que só acontece quando uma edição é publicada.
(function () {
  var LOGO = 48 * 60 * 60 * 1000;

  function atualizar() {
    var agora = Date.now();
    var total = 0;
    document.querySelectorAll(".gratis-grupo").forEach(function (grupo) {
      var visiveis = 0;
      grupo.querySelectorAll(".achado").forEach(function (item) {
        var de = item.dataset.de ? Date.parse(item.dataset.de) : -Infinity;
        var ate = item.dataset.ate ? Date.parse(item.dataset.ate) : Infinity;
        item.hidden = agora < de || agora >= ate;
        if (!item.hidden) visiveis++;
        var logo = ate - agora < LOGO;
        var prazo = item.querySelector(".gratis-prazo");
        if (prazo) {
          prazo.classList.toggle("acaba-logo", logo);
          prazo.querySelector(".gratis-logo").hidden = !logo;
        }
      });
      grupo.hidden = visiveis === 0;
      total += visiveis;
    });
    document.querySelector(".gratis-vazio").hidden = total > 0;
  }

  atualizar();
  setInterval(atualizar, 60 * 1000);
})();
