/**
 * Daily Quest: inscrições da newsletter.
 *
 * Fica ligado a uma Planilha Google. Recebe inscrições do site,
 * envia o e-mail de confirmação e trata confirmações e descadastros.
 *
 * Fluxo:
 *   1. O site envia o e-mail (POST).          -> status "pendente" + e-mail de confirmação
 *   2. O leitor clica no link de confirmação. -> status "confirmado"
 *   3. O leitor clica em "cancelar inscrição". -> status "descadastrado"
 */

const CONFIG = {
  SHEET_NAME: 'Inscritos',
  SITE_URL: 'https://roxicaro.github.io/dailyquest/',
  NEWSLETTER: 'Daily Quest',
  // Tempo mínimo entre dois e-mails de confirmação para o mesmo endereço.
  RESEND_MINUTES: 10,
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
      if (rec.status === 'confirmado') return text_('ok');
      const last = rec.ultimo_envio_confirmacao ? new Date(rec.ultimo_envio_confirmacao) : null;
      if (last && now - last < CONFIG.RESEND_MINUTES * 60 * 1000) return text_('ok');
      token = newToken_();
      writeFields_(sh, row, {
        status: 'pendente',
        token: token,
        descadastro: '',
        ultimo_envio_confirmacao: now,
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
    return true;
  } finally {
    lock.releaseLock();
  }
}

function sendConfirmation_(email, token) {
  const base = ScriptApp.getService().getUrl();
  const link = base + '?action=confirm&token=' + token;
  const subject = 'Confirme sua inscrição na ' + CONFIG.NEWSLETTER;

  const body =
    'Olá!\n\n' +
    'Falta só um passo para você receber a ' + CONFIG.NEWSLETTER + ': confirme sua inscrição no link abaixo.\n\n' +
    link + '\n\n' +
    'Se não foi você que se inscreveu, é só ignorar este e-mail.\n';

  const htmlBody =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1a1a1a;line-height:1.6">' +
      '<p style="font-weight:800;letter-spacing:.04em;text-transform:uppercase;margin:0 0 20px">' + CONFIG.NEWSLETTER + '</p>' +
      '<p>Olá!</p>' +
      '<p>Falta só um passo para você receber a ' + CONFIG.NEWSLETTER + ': confirme sua inscrição.</p>' +
      '<p style="margin:28px 0"><a href="' + link + '" style="background:#f5b301;color:#1a1400;font-weight:700;' +
        'text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block">Confirmar inscrição</a></p>' +
      '<p style="color:#666;font-size:13px">Se não foi você que se inscreveu, é só ignorar este e-mail.</p>' +
    '</div>';

  MailApp.sendEmail({ to: email, subject: subject, body: body, htmlBody: htmlBody, name: CONFIG.NEWSLETTER });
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
