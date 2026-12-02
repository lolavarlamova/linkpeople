// Transactional emails via Resend (already a project dependency).
// Env: RESEND_API_KEY, FORM_FROM_EMAIL (sender), TELEGRAM_CHANNEL_URL (optional).
// Set EMAIL_DRYRUN=1 to log instead of sending (tests).
import { Resend } from "resend";

const FROM = process.env.FORM_FROM_EMAIL || "LinkPeople <website@linkpeople.agency>";
const SUPPORT = "lola@linkpeople.agency";

function telegramUrl() {
  return process.env.TELEGRAM_CHANNEL_URL || "";
}

function dryrun() {
  return process.env.EMAIL_DRYRUN === "1";
}

function client() {
  if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY missing");
  return new Resend(process.env.RESEND_API_KEY);
}

async function send({ to, subject, html }) {
  if (dryrun()) {
    console.log(`[EMAIL_DRYRUN] to=${to} subject=${subject}`);
    return { id: "dryrun" };
  }
  const resend = client();
  const { data, error } = await resend.emails.send({ from: FROM, to, subject, html, replyTo: SUPPORT });
  if (error) throw new Error("resend: " + (error.message || JSON.stringify(error)));
  return data;
}

const ACCENT = "#5b7c2a";
function layout(innerHtml) {
  const tg = telegramUrl();
  const tgBlock = tg
    ? `<p style="margin:24px 0 0"><a href="${tg}" style="display:inline-block;padding:11px 20px;border:1px solid #d7d2c6;border-radius:10px;color:#1a1a1a;text-decoration:none;font-size:14px">Приєднатися до Telegram-каналу →</a></p>`
    : "";
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1a1a1a;line-height:1.55;font-size:15px">
${innerHtml}
${tgBlock}
<hr style="border:none;border-top:1px solid #eee;margin:28px 0 14px" />
<p style="font-size:12px;color:#888;margin:0">LinkPeople Lab · Знайди роботу з ШІ · Підтримка: <a href="mailto:${SUPPORT}" style="color:#888">${SUPPORT}</a></p>
</div>`;
}

const btn = (url, label) =>
  `<p style="margin:22px 0"><a href="${url}" style="display:inline-block;padding:13px 26px;border-radius:10px;background:${ACCENT};color:#fff;text-decoration:none;font-weight:600;font-size:15px">${label}</a></p>`;

/**
 * Sent after a verified payment.
 */
export async function sendPurchaseEmail(order, enterUrl) {
  const html = layout(
    `<h1 style="font-size:20px;margin:0 0 6px">Оплату отримано. Ласкаво просимо!</h1>
<p style="margin:0 0 4px">Дякуємо за покупку курсу «Знайди роботу з ШІ».</p>
<p style="margin:0 0 2px;color:#555;font-size:13px">Доступ до курсу відкрито на 12 місяців.</p>
${btn(enterUrl, "Відкрити курс")}
<p style="margin:0 0 4px;font-size:13px;color:#555">Це персональне посилання для входу — пароль не потрібен. Відкрийте його у своєму браузері, і він памʼятатиме вас.</p>
<p style="margin:0;font-size:13px;color:#555">Загубили лист — завжди можна <a href="https://www.linkpeople.agency/lab/job-search-os/access" style="color:${ACCENT}">надіслати посилання ще раз</a> за цією поштою.</p>`
  );
  return send({ to: order.email, subject: "Ваш доступ до курсу «Знайди роботу з ШІ»", html });
}

/**
 * Sent when the buyer requests their login link again.
 */
export async function sendLoginLinkEmail(email, enterUrl) {
  const html = layout(
    `<h1 style="font-size:20px;margin:0 0 6px">Ваше посилання для входу</h1>
<p style="margin:0 0 4px">Натисніть, щоб відкрити курс. Пароль не потрібен.</p>
${btn(enterUrl, "Увійти в курс")}
<p style="margin:0;font-size:13px;color:#555">Якщо ви не запитували це посилання — просто проігноруйте лист.</p>`
  );
  return send({ to: email, subject: "Вхід до курсу «Знайди роботу з ШІ»", html });
}
