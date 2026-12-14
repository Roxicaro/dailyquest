/**
 * Daily Quest: inscrições da newsletter.
 *
 * Fica ligado a uma Planilha Google. Recebe inscrições do site,
 * envia o e-mail de confirmação e trata confirmações e descadastros.
 *
 * Fluxo:
 *   1. O site envia o e-mail (POST).          -> status "pendente" + e-mail de confirmação
 *   2. O leitor clica no link de confirmação. -> status "confirmado" + e-mail de boas-vindas
 *   3. O leitor clica em "cancelar inscrição". -> status "descadastrado"
 *      (pelo link do e-mail de boas-vindas, na hora; pelo link "Cancelar
 *      inscrição" das edições, que é do Resend, a planilha é atualizada
 *      todo dia às 14h por sincronizarDescadastros)
 *
 * Quem não confirma recebe um lembrete 2 dias depois. Se ainda assim não
 * confirmar em 5 dias, a inscrição é apagada da planilha. Quem cancela a
 * inscrição é apagado da planilha e do Resend 30 dias depois (LGPD). Para
 * ligar, rode configurarLembretes uma vez (veja a seção "Lembretes").
 *
 * Quem confirma também é copiado para o Resend, que envia as edições
 * (veja a seção "Resend" mais abaixo).
 */

const CONFIG = {
  SHEET_NAME: 'Inscritos',
  SITE_URL: 'https://dailyquest.com.br/',
  NEWSLETTER: 'Daily Quest',
  // Tempo mínimo entre dois e-mails de confirmação para o mesmo endereço.
  REENVIO_MINUTOS: 10,
  // Lembrete para quem não confirmou, e prazo final antes de apagar a inscrição.
  LEMBRETE_DIAS: 2,
  APAGAR_DIAS_APOS_LEMBRETE: 5,
  // Dias que o registro de quem cancelou a inscrição fica guardado antes de ser apagado.
  APAGAR_DESCADASTRADOS_DIAS: 30,
};

const COLS = [
  'email',
  'status',
  'token',
  'inscricao',
  'confirmacao',
  'descadastro',
  'origem',
  'ultimo_envio_confirmacao',
  'lembretes',
];

const EMAIL_RE = /^[^\s@"'<>(),;:\\]+@[^\s@"'<>(),;:\\]+\.[a-z]{2,}$/i;

/** Rode esta função uma vez pelo editor para criar a aba e autorizar o script. */
function setup() {
  getSheet_();
  Logger.log('Pronto. Aba "%s" criada. Cota de e-mails restante hoje: %s',
    CONFIG.SHEET_NAME, MailApp.getRemainingDailyQuota());
}

/* ---------- Entradas do app da web ---------- */

function doPost(e) {
  const p = (e && e.parameter) || {};

  // Descadastro com um clique (cabeçalho List-Unsubscribe-Post dos e-mails).
  if (p.action === 'unsubscribe') {
    unsubscribe_(p.token);
    return text_('ok');
  }

  if (p.site_url) return text_('ok'); // campo invisível preenchido = robô

  const email = String(p.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return text_('invalid');

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sh = getSheet_();
    const now = new Date();
    const row = findRow_(sh, 'email', email, false);
    let token;

    if (row) {
      const rec = readRow_(sh, row);
      // Confirmado na planilha e ativo no Resend: nada a fazer. Se saiu pelo
      // link do Resend e ainda não foi sincronizado, segue como nova inscrição.
      if (rec.status === 'confirmado' && !resendDescadastrado_(email)) return text_('ok');
      const last = rec.ultimo_envio_confirmacao ? new Date(rec.ultimo_envio_confirmacao) : null;
      if (last && now - last < CONFIG.REENVIO_MINUTOS * 60 * 1000) return text_('ok');
      token = newToken_();
      writeFields_(sh, row, {
        status: 'pendente',
        token: token,
        descadastro: '',
        ultimo_envio_confirmacao: now,
        lembretes: 0,
      });
    } else {
      token = newToken_();
      const values = {
        email: email,
        status: 'pendente',
        token: token,
        inscricao: now,
        confirmacao: '',
        descadastro: '',
        origem: safe_(String(p.origem || '').slice(0, 100)),
        ultimo_envio_confirmacao: now,
        lembretes: 0,
      };
      sh.appendRow(COLS.map(function (c) { return values[c]; }));
    }

    sendConfirmation_(email, token);
    return text_('ok');
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  const p = (e && e.parameter) || {};

  if (p.action === 'confirm') {
    const ok = confirm_(p.token);
    return ok
      ? page_('Inscrição confirmada!',
          'Pronto, você está na lista. A próxima edição da ' + CONFIG.NEWSLETTER + ' chega no seu e-mail.')
      : page_('Link inválido',
          'Este link de confirmação não é válido ou já foi substituído por um mais novo. Tente se inscrever de novo no site.');
  }

  if (p.action === 'unsubscribe') {
    const ok = unsubscribe_(p.token);
    return ok
      ? page_('Inscrição cancelada',
          'Você não vai mais receber a ' + CONFIG.NEWSLETTER + '. Se mudar de ideia, é só se inscrever de novo no site.')
      : page_('Link inválido', 'Não encontramos esta inscrição. Ela pode já ter sido cancelada.');
  }

  return page_(CONFIG.NEWSLETTER, 'Notícias de games em 5 minutos.');
}

/* ---------- Ações ---------- */

function confirm_(token) {
  if (!isToken_(token)) return false;
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sh = getSheet_();
    const row = findRow_(sh, 'token', token, true);
    if (!row) return false;
    const rec = readRow_(sh, row);
    if (rec.status !== 'confirmado') {
      writeFields_(sh, row, { status: 'confirmado', confirmacao: new Date(), descadastro: '' });
      resendAdicionar_(rec.email, true); // a pessoa confirmou agora: pode reativar
      enviarBoasVindas_(rec.email, token);
    }
    return true;
  } finally {
    lock.releaseLock();
  }
}

function unsubscribe_(token) {
  if (!isToken_(token)) return false;
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sh = getSheet_();
    const row = findRow_(sh, 'token', token, true);
    if (!row) return false;
    writeFields_(sh, row, { status: 'descadastrado', descadastro: new Date() });
    resendDescadastrar_(readRow_(sh, row).email);
    return true;
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Resend (envio das edições) ----------
 *
 * Os inscritos confirmados são copiados para o Resend, que envia as edições.
 * A planilha continua sendo a lista principal.
 *
 * Configuração (uma vez):
 *   1. No editor: Configurações do projeto (engrenagem) > Propriedades do script >
 *      adicione RESEND_API_KEY com a chave do Resend (permissão "Full access").
 *   2. Rode a função configurarResend.
 *   3. Rode a função sincronizarConfirmados para enviar quem já confirmou.
 */

const RESEND_API = 'https://api.resend.com';
const RESEND_SEGMENT_NAME = 'Daily Quest';

/** Cria (ou encontra) o segmento "Daily Quest" no Resend e guarda o ID. */
function configurarResend() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('RESEND_API_KEY')) {
    throw new Error('Adicione a propriedade RESEND_API_KEY nas configurações do projeto.');
  }
  const lista = resendApi_('get', '/segments');
  if (lista.code !== 200) throw new Error('Erro ao listar segmentos: ' + lista.code + ' ' + lista.text);
  let seg = (lista.json.data || []).filter(function (s) { return s.name === RESEND_SEGMENT_NAME; })[0];
  if (!seg) {
    const criado = resendApi_('post', '/segments', { name: RESEND_SEGMENT_NAME });
    if (criado.code >= 300) throw new Error('Erro ao criar segmento: ' + criado.code + ' ' + criado.text);
    seg = criado.json;
  }
  props.setProperty('RESEND_SEGMENT_ID', seg.id);
  Logger.log('Resend configurado. Segmento "%s": %s', RESEND_SEGMENT_NAME, seg.id);
}

/** Envia ao Resend todos os inscritos confirmados da planilha. Pode rodar mais de uma vez. */
function sincronizarConfirmados() {
  sincronizarDescadastros(); // primeiro traz quem saiu pelo Resend, para não reativar ninguém
  const sh = getSheet_();
  const last = sh.getLastRow();
  if (last < 2) return Logger.log('Nenhum inscrito ainda.');
  const rows = sh.getRange(2, 1, last - 1, COLS.length).getValues();
  let ok = 0, falhas = 0;
  rows.forEach(function (r) {
    const email = r[COLS.indexOf('email')];
    const status = r[COLS.indexOf('status')];
    const certo = status === 'confirmado' ? resendAdicionar_(email)
      : status === 'descadastrado' ? resendDescadastrar_(email) : null;
    if (certo === true) ok++;
    if (certo === false) falhas++;
    Utilities.sleep(150); // respeita o limite de requisições do Resend
  });
  Logger.log('Sincronização concluída: %s ok, %s falhas.', ok, falhas);
}

/**
 * Adiciona o contato no Resend e no segmento. Retorna true se deu certo.
 * Só reativa quem se descadastrou no Resend quando reativar = true, ou seja,
 * quando a pessoa acabou de confirmar a inscrição de novo.
 */
function resendAdicionar_(email, reativar) {
  const segId = PropertiesService.getScriptProperties().getProperty('RESEND_SEGMENT_ID');
  if (!segId) return false; // Resend ainda não configurado
  try {
    const path = '/contacts/' + encodeURIComponent(email);
    const atual = resendApi_('get', path);
    if (atual.code === 404) {
      const r = resendApi_('post', '/contacts', { email: email, unsubscribed: false, segments: [{ id: segId }] });
      if (r.code >= 300) throw new Error(r.code + ' ' + r.text);
    } else if (atual.code === 200) {
      if (atual.json && atual.json.unsubscribed === true && !reativar) {
        Logger.log('%s se descadastrou no Resend. Não foi reativado.', email);
        return true;
      }
      const u = resendApi_('patch', path, { unsubscribed: false });
      if (u.code >= 300) throw new Error(u.code + ' ' + u.text);
      resendApi_('post', path + '/segments/' + segId); // se já estiver no segmento, tudo bem
    } else {
      throw new Error(atual.code + ' ' + atual.text);
    }
    return true;
  } catch (err) {
    Logger.log('Falha ao adicionar %s no Resend: %s', email, err);
    return false;
  }
}

/** Marca o contato como descadastrado no Resend. Retorna true se deu certo. */
function resendDescadastrar_(email) {
  if (!PropertiesService.getScriptProperties().getProperty('RESEND_API_KEY')) return false;
  try {
    const r = resendApi_('patch', '/contacts/' + encodeURIComponent(email), { unsubscribed: true });
    if (r.code >= 300 && r.code !== 404) throw new Error(r.code + ' ' + r.text);
    return true;
  } catch (err) {
    Logger.log('Falha ao descadastrar %s no Resend: %s', email, err);
    return false;
  }
}

/** Apaga o contato do Resend. Retorna true se deu certo ou se ele já não existia. */
function resendApagar_(email) {
  if (!PropertiesService.getScriptProperties().getProperty('RESEND_API_KEY')) return true;
  try {
    const r = resendApi_('delete', '/contacts/' + encodeURIComponent(email));
    if (r.code >= 300 && r.code !== 404) throw new Error(r.code + ' ' + r.text);
    return true;
  } catch (err) {
    Logger.log('Falha ao apagar %s do Resend: %s', email, err);
    return false;
  }
}

/** true se o contato existe no Resend e está descadastrado. Na dúvida, false. */
function resendDescadastrado_(email) {
  if (!PropertiesService.getScriptProperties().getProperty('RESEND_API_KEY')) return false;
  try {
    const r = resendApi_('get', '/contacts/' + encodeURIComponent(email));
    return r.code === 200 && !!r.json && r.json.unsubscribed === true;
  } catch (err) {
    Logger.log('Falha ao consultar %s no Resend: %s', email, err);
    return false;
  }
}

/**
 * Traz para a planilha quem cancelou a inscrição pelo link do Resend.
 * Quem está "confirmado" na planilha e "unsubscribed" no Resend passa a
 * "descadastrado", com a data de hoje na coluna descadastro.
 * Roda sozinha todo dia junto com os lembretes (14h). Pode rodar à mão.
 */
function sincronizarDescadastros() {
  if (!PropertiesService.getScriptProperties().getProperty('RESEND_API_KEY')) return;

  // 1. Lista todos os contatos do Resend, 100 por página.
  const sairam = {};
  let after = '';
  for (let pagina = 0; pagina < 200; pagina++) {
    const r = resendApi_('get', '/contacts?limit=100' + (after ? '&after=' + encodeURIComponent(after) : ''));
    if (r.code !== 200 || !r.json) throw new Error('Erro ao listar contatos do Resend: ' + r.code + ' ' + r.text);
    const lista = r.json.data || [];
    lista.forEach(function (c) {
      if (c.unsubscribed === true && c.email) sairam[String(c.email).toLowerCase()] = true;
    });
    if (!r.json.has_more || !lista.length) break;
    after = lista[lista.length - 1].id;
  }

  // 2. Atualiza a planilha.
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = getSheet_();
    const last = sh.getLastRow();
    if (last < 2) return;
    const rows = sh.getRange(2, 1, last - 1, COLS.length).getValues();
    const iEmail = COLS.indexOf('email');
    const iStatus = COLS.indexOf('status');
    const agora = new Date();
    const atualizados = [];
    rows.forEach(function (r, i) {
      const email = String(r[iEmail] || '').toLowerCase();
      if (r[iStatus] === 'confirmado' && sairam[email]) {
        writeFields_(sh, i + 2, { status: 'descadastrado', descadastro: agora });
        atualizados.push(email);
      }
    });
    Logger.log('Descadastros vindos do Resend: %s. %s', atualizados.length, atualizados.join(', '));
  } finally {
    lock.releaseLock();
  }
}

function resendApi_(method, path, body) {
  const key = PropertiesService.getScriptProperties().getProperty('RESEND_API_KEY');
  const opts = {
    method: method,
    headers: { Authorization: 'Bearer ' + key },
    contentType: 'application/json',
    muteHttpExceptions: true,
  };
  if (body) opts.payload = JSON.stringify(body);
  const res = UrlFetchApp.fetch(RESEND_API + path, opts);
  const text = res.getContentText();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* resposta sem JSON */ }
  return { code: res.getResponseCode(), text: text, json: json };
}

function sendConfirmation_(email, token, lembrete) {
  const base = ScriptApp.getService().getUrl();
  const link = base + '?action=confirm&token=' + token;
  const subject = lembrete
    ? 'Lembrete: confirme sua inscrição na ' + CONFIG.NEWSLETTER
    : 'Confirme sua inscrição na ' + CONFIG.NEWSLETTER;
  const intro = lembrete
    ? 'Você se inscreveu na ' + CONFIG.NEWSLETTER + ' há alguns dias, mas a inscrição ainda não foi confirmada. ' +
      'Sem a confirmação, você não recebe as edições, e o seu e-mail é apagado da lista em ' +
      CONFIG.APAGAR_DIAS_APOS_LEMBRETE + ' dias.'
    : 'Falta só um passo para você receber a ' + CONFIG.NEWSLETTER + ': confirme sua inscrição.';

  const body =
    'Olá!\n\n' + intro + '\n\n' +
    'Confirmar inscrição: ' + link + '\n\n' +
    'Se não foi você que se inscreveu, é só ignorar este e-mail.\n';

  const htmlBody =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1a1a1a;line-height:1.6">' +
      '<p style="font-weight:800;letter-spacing:.04em;text-transform:uppercase;margin:0 0 20px">' + CONFIG.NEWSLETTER + '</p>' +
      '<p>Olá!</p>' +
      '<p>' + esc_(intro) + '</p>' +
      '<p style="margin:28px 0"><a href="' + link + '" style="background:#f5b301;color:#1a1400;font-weight:700;' +
        'text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block">Confirmar inscrição</a></p>' +
      '<p style="color:#666;font-size:13px">Se não foi você que se inscreveu, é só ignorar este e-mail.</p>' +
    '</div>';

  MailApp.sendEmail({ to: email, subject: subject, body: body, htmlBody: htmlBody, name: CONFIG.NEWSLETTER });
}

/* ---------- Boas-vindas ----------
 *
 * Enviado pelo Resend logo depois da confirmação, do mesmo remetente das
 * edições. Se der erro, a confirmação continua valendo.
 */

function enviarBoasVindas_(email, token) {
  try {
    if (!PropertiesService.getScriptProperties().getProperty('RESEND_API_KEY')) return;
    const sair = ScriptApp.getService().getUrl() + '?action=unsubscribe&token=' + token;
    const r = resendApi_('post', '/emails', {
      from: EMAIL_FROM, to: [email], reply_to: EMAIL_REPLY_TO,
      subject: 'Bem-vindo à ' + CONFIG.NEWSLETTER,
      html: htmlBoasVindas_(sair),
      text: textoBoasVindas_(sair),
    });
    if (r.code >= 300) throw new Error(r.code + ' ' + r.text);
  } catch (err) {
    Logger.log('Falha ao enviar boas-vindas para %s: %s', email, err);
  }
}

/** Manda o e-mail de boas-vindas só para você (EMAIL_TESTE ou o dono do script). */
function enviarBoasVindasTeste() {
  const para = PropertiesService.getScriptProperties().getProperty('EMAIL_TESTE') ||
    Session.getEffectiveUser().getEmail();
  enviarBoasVindas_(para, 'teste');
  Logger.log('Boas-vindas de teste enviado para %s.', para);
}

function textoBoasVindas_(sair) {
  return 'Inscrição confirmada. Bem-vindo à ' + CONFIG.NEWSLETTER + '!\n\n' +
    'De segunda a sexta, por volta das 11h, você recebe em 5 minutos de leitura: as principais notícias de games, ' +
    'os lançamentos da semana, as melhores promoções nas lojas brasileiras e os jogos grátis do momento.\n\n' +
    'Uma dica: se este e-mail caiu na aba Promoções do Gmail, arraste-o para a aba Principal. ' +
    'Assim as próximas edições chegam direto lá.\n\n' +
    'Enquanto a próxima edição não chega, as anteriores estão em ' + CONFIG.SITE_URL + 'edicoes/\n\n' +
    'Até a próxima edição!\n\n' +
    'Cancelar inscrição: ' + sair + '\n';
}

function htmlBoasVindas_(sair) {
  const fonte = "font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif;";
  const link = 'color:#0070c9;text-decoration:underline;font-weight:bold;';
  const p = '<p style="margin:0;padding-bottom:20px;margin-bottom:20px;border-bottom:1px solid #eeeeee;">';
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background-color:#ffffff;">' +
    '<div style="margin:0;' + fonte + '-webkit-font-smoothing:antialiased;color:#333333;background-color:#ffffff;">' +
    '<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:38px auto 0 auto;' +
      fonte + 'color:#333333;max-width:685px;padding:0 20px;">' +
    '<tr><td style="padding:0;text-align:left;' + fonte + 'font-size:17px;line-height:26px;color:#333333;">' +
    p + '<strong>Inscrição confirmada. Bem-vindo à ' + esc_(CONFIG.NEWSLETTER) + '!</strong></p>' +
    p + 'De segunda a sexta, por volta das 11h, você recebe em 5 minutos de leitura: as principais notícias de games, ' +
      'os lançamentos da semana, as melhores promoções nas lojas brasileiras e os jogos grátis do momento.</p>' +
    p + '<strong>Uma dica:</strong> se este e-mail caiu na aba Promoções do Gmail, arraste-o para a aba Principal. ' +
      'Assim as próximas edições chegam direto lá.</p>' +
    p + 'Enquanto a próxima edição não chega, as anteriores estão no site: ' +
      '<a href="' + esc_(CONFIG.SITE_URL) + 'edicoes/" style="' + link + '">ver edições</a>.</p>' +
    '<p style="margin:0 0 20px;">Até a próxima edição!</p>' +
    '<a href="' + esc_(sair) + '" style="' + link + '">Cancelar inscrição</a>' +
    '<div style="margin:20px 0 38px;font-size:11px;line-height:16px;color:#777777;">' +
      'Você recebe este e-mail porque confirmou sua inscrição em dailyquest.com.br.</div>' +
    '</td></tr></table></div></body></html>';
}

/* ---------- Lembretes ----------
 *
 * Rode configurarLembretes uma vez. Todo dia, por volta das 14h, o script:
 *   - manda um lembrete para quem está pendente há LEMBRETE_DIAS dias (uma vez só);
 *   - apaga quem continua pendente APAGAR_DIAS_APOS_LEMBRETE dias depois do lembrete;
 *   - apaga da planilha e do Resend quem cancelou a inscrição há
 *     APAGAR_DESCADASTRADOS_DIAS dias (LGPD: o dado não é guardado sem motivo).
 * O link do lembrete é o mesmo do e-mail original.
 */

function lembrarPendentes() {
  try {
    sincronizarDescadastros();
  } catch (err) {
    Logger.log('Não deu para sincronizar os descadastros do Resend: %s', err);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = getSheet_();
    const last = sh.getLastRow();
    if (last < 2) return;
    const rows = sh.getRange(2, 1, last - 1, COLS.length).getValues();
    const agora = new Date();
    const dia = 24 * 60 * 60 * 1000;
    let lembrados = 0, apagados = 0, saidas = 0;

    // De baixo para cima, para apagar linhas sem mudar o número das que faltam.
    for (let i = rows.length - 1; i >= 0; i--) {
      const rec = {};
      COLS.forEach(function (c, j) { rec[c] = rows[i][j]; });
      const linha = i + 2;

      if (rec.status === 'descadastrado') {
        // Sem data registrada: começa a contar hoje.
        if (!rec.descadastro) { writeFields_(sh, linha, { descadastro: agora }); continue; }
        if ((agora - new Date(rec.descadastro)) / dia < CONFIG.APAGAR_DESCADASTRADOS_DIAS) continue;
        // Só apaga a linha se conseguiu apagar no Resend; se falhar, tenta de novo amanhã.
        if (resendApagar_(rec.email)) {
          sh.deleteRow(linha);
          saidas++;
        }
        Utilities.sleep(600); // limite de 2 chamadas por segundo do Resend
        continue;
      }

      if (rec.status !== 'pendente') continue;
      const ultimo = new Date(rec.ultimo_envio_confirmacao || rec.inscricao);
      const dias = (agora - ultimo) / dia;
      const jaLembrado = Number(rec.lembretes || 0) >= 1;

      if (!jaLembrado && dias >= CONFIG.LEMBRETE_DIAS) {
        if (MailApp.getRemainingDailyQuota() < 5) break; // guarda cota para novas inscrições
        sendConfirmation_(rec.email, rec.token, true);
        writeFields_(sh, linha, { lembretes: 1, ultimo_envio_confirmacao: agora });
        lembrados++;
      } else if (jaLembrado && dias >= CONFIG.APAGAR_DIAS_APOS_LEMBRETE) {
        sh.deleteRow(linha);
        apagados++;
      }
    }
    Logger.log('Lembretes enviados: %s. Inscrições não confirmadas apagadas: %s. Descadastrados apagados após %s dias: %s.',
      lembrados, apagados, CONFIG.APAGAR_DESCADASTRADOS_DIAS, saidas);
  } finally {
    lock.releaseLock();
  }
}

function configurarLembretes() {
  getSheet_(); // garante a coluna "lembretes" no cabeçalho
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'lembrarPendentes'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('lembrarPendentes').timeBased()
    .everyDays(1).atHour(14).inTimezone('America/Sao_Paulo').create();
  Logger.log('Lembretes ligados: todo dia por volta das 14h.');
}

/* ---------- Planilha ---------- */

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sh) sh = ss.insertSheet(CONFIG.SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.appendRow(COLS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, COLS.length).setFontWeight('bold');
  } else if (sh.getLastColumn() < COLS.length) {
    // Planilha antiga: acrescenta as colunas novas no cabeçalho.
    sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
  }
  return sh;
}

function findRow_(sh, col, value, matchCase) {
  const last = sh.getLastRow();
  if (last < 2 || !value) return null;
  const idx = COLS.indexOf(col) + 1;
  const cell = sh.getRange(2, idx, last - 1, 1)
    .createTextFinder(String(value))
    .matchEntireCell(true)
    .matchCase(!!matchCase)
    .findNext();
  return cell ? cell.getRow() : null;
}

function readRow_(sh, row) {
  const vals = sh.getRange(row, 1, 1, COLS.length).getValues()[0];
  const rec = {};
  COLS.forEach(function (c, i) { rec[c] = vals[i]; });
  return rec;
}

function writeFields_(sh, row, fields) {
  Object.keys(fields).forEach(function (k) {
    sh.getRange(row, COLS.indexOf(k) + 1).setValue(fields[k]);
  });
}

/* ---------- Utilidades ---------- */

function newToken_() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
}

function isToken_(t) {
  return typeof t === 'string' && /^[a-f0-9]{40}$/.test(t);
}

// Evita que um texto vindo do site seja interpretado como fórmula na planilha.
function safe_(s) {
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function text_(s) {
  return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.TEXT);
}

function esc_(s) {
  return String(s).replace(/[&<>"]/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch];
  });
}

function page_(title, message) {
  const html =
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<style>' +
      'body{margin:0;background:#0e1014;color:#e9e7e3;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;' +
        'display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}' +
      '.box{max-width:480px;background:#161a21;border:1px solid #2a303b;border-radius:10px;padding:32px}' +
      '.logo{font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#f5b301;font-size:14px;margin:0 0 16px}' +
      'h1{font-size:26px;margin:0 0 10px}p{line-height:1.6;color:#c9c6c1}' +
      'a{display:inline-block;margin-top:12px;background:#f5b301;color:#1a1400;font-weight:700;text-decoration:none;padding:10px 18px;border-radius:8px}' +
    '</style></head><body><div class="box">' +
      '<p class="logo">' + esc_(CONFIG.NEWSLETTER) + '</p>' +
      '<h1>' + esc_(title) + '</h1>' +
      '<p>' + esc_(message) + '</p>' +
      '<a href="' + esc_(CONFIG.SITE_URL) + '" target="_top">Ir para o site</a>' +
    '</div></body></html>';
  return HtmlService.createHtmlOutput(html)
    .setTitle(title + ' | ' + CONFIG.NEWSLETTER)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ---------- Envio das edições ----------
 *
 * O site gera a versão em e-mail da edição mais recente em
 * https://dailyquest.com.br/email/ultima.html. Para enviar:
 *   1. enviarTeste           -> manda a edição só para você (EMAIL_TESTE ou o dono do script)
 *   2. criarRascunho         -> cria a edição como rascunho no Resend, para revisar
 *   3. dispararRascunho      -> envia o rascunho para todos os inscritos
 *
 * Envio automático: rode configurarEnvioAutomatico uma vez. Todo dia, entre
 * 10h e 11h, o script confere se a edição publicada é de hoje e ainda não foi
 * enviada. Se for, agenda o envio no Resend para as 11h em ponto.
 * Para desligar: desligarEnvioAutomatico.
 */

const ENVIO_HORA = 11;            // horário de Brasília
const FUSO = 'America/Sao_Paulo';

const EMAIL_FROM = 'Daily Quest <newsletter@dailyquest.com.br>';
const EMAIL_REPLY_TO = 'dailyquest.newsletter@gmail.com';

function enviarTeste() {
  const ed = lerUltimaEdicao_();
  const para = PropertiesService.getScriptProperties().getProperty('EMAIL_TESTE') ||
    Session.getEffectiveUser().getEmail();
  const html = ed.html.split('{{{RESEND_UNSUBSCRIBE_URL}}}').join(CONFIG.SITE_URL);
  const r = resendApi_('post', '/emails', {
    from: EMAIL_FROM, to: [para], reply_to: EMAIL_REPLY_TO,
    subject: '[TESTE] ' + ed.subject, html: html,
  });
  if (r.code >= 300) throw new Error('Erro no envio de teste: ' + r.code + ' ' + r.text);
  Logger.log('Teste da edição #%s enviado para %s. Assunto: %s', ed.numero, para, ed.subject);
}

function criarRascunho() {
  const props = PropertiesService.getScriptProperties();
  const segId = props.getProperty('RESEND_SEGMENT_ID');
  if (!segId) throw new Error('Rode configurarResend antes.');
  const ed = lerUltimaEdicao_();
  const r = resendApi_('post', '/broadcasts', {
    segment_id: segId, from: EMAIL_FROM, reply_to: EMAIL_REPLY_TO,
    subject: ed.subject, html: ed.html, name: 'Edição #' + ed.numero,
  });
  if (r.code >= 300) throw new Error('Erro ao criar rascunho: ' + r.code + ' ' + r.text);
  props.setProperty('ULTIMO_RASCUNHO_ID', r.json.id);
  props.setProperty('ULTIMO_RASCUNHO_NOME', 'Edição #' + ed.numero + ': ' + ed.subject);
  props.setProperty('ULTIMO_RASCUNHO_NUMERO', String(ed.numero));
  Logger.log('Rascunho criado: "Edição #%s: %s". Revise em https://resend.com/broadcasts e depois rode dispararRascunho.',
    ed.numero, ed.subject);
}

function dispararRascunho() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('ULTIMO_RASCUNHO_ID');
  if (!id) throw new Error('Nenhum rascunho pendente. Rode criarRascunho antes.');
  const nome = props.getProperty('ULTIMO_RASCUNHO_NOME');
  const r = resendApi_('post', '/broadcasts/' + id + '/send', {});
  if (r.code >= 300) throw new Error('Erro ao disparar: ' + r.code + ' ' + r.text);
  const numero = props.getProperty('ULTIMO_RASCUNHO_NUMERO');
  if (numero) props.setProperty('ULTIMA_EDICAO_ENVIADA', numero);
  props.deleteProperty('ULTIMO_RASCUNHO_ID');
  props.deleteProperty('ULTIMO_RASCUNHO_NOME');
  props.deleteProperty('ULTIMO_RASCUNHO_NUMERO');
  Logger.log('Disparado para os inscritos: %s', nome);
}

/* Roda sozinho todo dia (gatilho criado por configurarEnvioAutomatico). */
function envioAutomatico() {
  const props = PropertiesService.getScriptProperties();
  const segId = props.getProperty('RESEND_SEGMENT_ID');
  if (!segId) throw new Error('Rode configurarResend antes.');
  const hoje = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
  const ed = lerUltimaEdicao_();
  const enviada = Number(props.getProperty('ULTIMA_EDICAO_ENVIADA') || 0);

  if (ed.data !== hoje) {
    Logger.log('Sem edição nova hoje (%s). A última publicada é de %s. Nada enviado.', hoje, ed.data);
    return;
  }
  if (Number(ed.numero) <= enviada) {
    Logger.log('A edição #%s já foi enviada. Nada enviado.', ed.numero);
    return;
  }

  const criar = resendApi_('post', '/broadcasts', {
    segment_id: segId, from: EMAIL_FROM, reply_to: EMAIL_REPLY_TO,
    subject: ed.subject, html: ed.html, name: 'Edição #' + ed.numero,
  });
  if (criar.code >= 300) throw new Error('Erro ao criar a edição no Resend: ' + criar.code + ' ' + criar.text);

  const horario = hoje + 'T' + ('0' + ENVIO_HORA).slice(-2) + ':00:00-03:00';
  const agora = new Date();
  const corpo = new Date(horario) > agora ? { scheduled_at: horario } : {};
  const enviar = resendApi_('post', '/broadcasts/' + criar.json.id + '/send', corpo);
  if (enviar.code >= 300) throw new Error('Erro ao enviar a edição: ' + enviar.code + ' ' + enviar.text);

  props.setProperty('ULTIMA_EDICAO_ENVIADA', String(ed.numero));
  Logger.log('Edição #%s %s: %s', ed.numero,
    corpo.scheduled_at ? 'agendada para ' + ENVIO_HORA + 'h' : 'enviada agora', ed.subject);
}

function configurarEnvioAutomatico() {
  desligarEnvioAutomatico();
  ScriptApp.newTrigger('envioAutomatico').timeBased()
    .everyDays(1).atHour(ENVIO_HORA - 1).inTimezone(FUSO).create();
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ULTIMA_EDICAO_ENVIADA')) {
    // Marca a edição publicada agora como já enviada, para não repetir.
    props.setProperty('ULTIMA_EDICAO_ENVIADA', String(lerUltimaEdicao_().numero));
  }
  Logger.log('Envio automático ligado: todo dia às %sh, se houver edição nova. Última enviada: #%s',
    ENVIO_HORA, props.getProperty('ULTIMA_EDICAO_ENVIADA'));
}

function desligarEnvioAutomatico() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'envioAutomatico'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

function lerUltimaEdicao_() {
  const url = CONFIG.SITE_URL + 'email/ultima.html?v=' + Date.now();
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    throw new Error('Não consegui ler ' + url + ' (status ' + res.getResponseCode() + ')');
  }
  const html = res.getContentText('UTF-8');
  const subject = (html.match(/<meta name="dq-subject" content="([^"]*)"/) || [])[1];
  const numero = (html.match(/<meta name="dq-numero" content="([^"]*)"/) || [])[1];
  const data = (html.match(/<meta name="dq-data" content="([^"]*)"/) || [])[1];
  if (!subject) throw new Error('A página da edição não tem assunto (dq-subject).');
  return { html: html, subject: decodeHtml_(subject), numero: numero, data: data };
}

function decodeHtml_(s) {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
