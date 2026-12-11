// Envia o e-mail do formulário para o Google Apps Script (configurado em _config.yml).
(function () {
  var endpoint = window.DQ_SIGNUP_ENDPOINT || "";
  var emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // Erros de digitação comuns no domínio do e-mail.
  var dominios = {
    "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmal.com": "gmail.com",
    "gamil.com": "gmail.com", "gnail.com": "gmail.com", "gmail.co": "gmail.com",
    "gmail.con": "gmail.com", "gmail.cm": "gmail.com", "gmail.om": "gmail.com",
    "gmail.com.br": "gmail.com", "hotmial.com": "hotmail.com", "hotmal.com": "hotmail.com",
    "hotmail.con": "hotmail.com", "hotmail.co": "hotmail.com", "hotmai.com": "hotmail.com",
    "outlok.com": "outlook.com", "outlook.con": "outlook.com", "outloo.com": "outlook.com",
    "yahoo.con": "yahoo.com", "yaho.com": "yahoo.com",
    "icloud.con": "icloud.com", "iclod.com": "icloud.com"
  };

  // Origem da visita (?ref=reddit-nintendo, ou utm_source). Fica guardada só
  // durante a visita, para valer mesmo se a pessoa navegar antes de se inscrever.
  var ref = "";
  try {
    var params = new URLSearchParams(location.search);
    ref = (params.get("ref") || params.get("utm_source") || "")
      .toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
    if (ref) sessionStorage.setItem("dq_ref", ref);
    else ref = sessionStorage.getItem("dq_ref") || "";
  } catch (err) { /* armazenamento bloqueado: segue sem origem */ }

  function sugestao(email) {
    var partes = email.split("@");
    var certo = dominios[(partes[1] || "").toLowerCase()];
    return certo ? partes[0] + "@" + certo : "";
  }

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
      // Sugere a correção uma vez; se a pessoa repetir o mesmo endereço, aceita.
      var corrigido = sugestao(email);
      if (corrigido && form.dataset.avisado !== email) {
        form.dataset.avisado = email;
        form.email.value = corrigido;
        show("Você quis dizer " + corrigido + "? Corrigimos o endereço. Confira e clique em inscrever de novo.", "aviso");
        return;
      }
      if (!endpoint) {
        show("As inscrições abrem em breve. Volte daqui a alguns dias.", "aviso");
        return;
      }

      button.disabled = true;
      show("Enviando...", "");

      var body = new URLSearchParams({ email: email, origem: (ref ? ref + " " : "") + location.pathname });
      fetch(endpoint, { method: "POST", mode: "no-cors", body: body })
        .then(function () {
          form.reset();
          delete form.dataset.avisado;
          show("Quase lá! Enviamos o link de confirmação para " + email + ". " +
            "Não chegou em alguns minutos? Confira as pastas Spam e Promoções. " +
            "Digitou o e-mail errado? É só se inscrever de novo com o endereço certo.", "ok");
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
