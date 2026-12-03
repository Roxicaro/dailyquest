// Envia o e-mail do formulário para o Google Apps Script (configurado em _config.yml).
(function () {
  var endpoint = window.DQ_SIGNUP_ENDPOINT || "";
  var emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  document.querySelectorAll(".signup-form").forEach(function (form) {
    var box = form.closest(".signup-box");
    var msg = box.querySelector(".signup-msg");
    var button = form.querySelector("button");

    function show(text, kind) {
      msg.textContent = text;
      msg.className = "signup-msg " + (kind || "");
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = form.email.value.trim();

      if (form.site_url.value) return; // robô preencheu o campo invisível
      if (!emailOk.test(email)) {
        show("Digite um e-mail válido.", "erro");
        return;
      }
      if (!endpoint) {
        show("As inscrições abrem em breve. Volte daqui a alguns dias.", "aviso");
        return;
      }

      button.disabled = true;
      show("Enviando...", "");

      var body = new URLSearchParams({ email: email, origem: location.pathname });
      fetch(endpoint, { method: "POST", mode: "no-cors", body: body })
        .then(function () {
          form.reset();
          show("Quase lá! Enviamos um e-mail para você confirmar a inscrição.", "ok");
        })
        .catch(function () {
          show("Não foi possível enviar agora. Tente de novo em instantes.", "erro");
        })
        .finally(function () {
          button.disabled = false;
        });
    });
  });
})();
