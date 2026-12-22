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

// Button matches the site's primary CTA: Fresh Meadow green with dark ink.
const ACCENT = "#82ac70";
const INK = "#0b0d0f";

function layout(innerHtml) {
  const tg = telegramUrl();
  const tgBlock = tg
    ? `<p style="margin:26px 0 0"><a href="${tg}" style="display:inline-block;padding:11px 20px;border:1px solid #d7d2c6;border-radius:10px;color:#1a1a1a;text-decoration:none;font-size:14px">Приєднатися до Telegram-каналу →</a></p>`
    : "";
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1a1a1a;line-height:1.6;font-size:15px">
${innerHtml}
${tgBlock}
<hr style="border:none;border-top:1px solid #eee;margin:30px 0 14px" />
<p style="font-size:12px;color:#888;margin:0">LinkPeople Lab · Знайди роботу з ШІ · Підтримка: <a href="mailto:${SUPPORT}" style="color:#888">${SUPPORT}</a></p>
</div>`;
}

const btn = (url, label) =>
  `<p style="margin:26px 0"><a href="${url}" style="display:inline-block;padding:13px 28px;border-radius:10px;background:${ACCENT};color:${INK};text-decoration:none;font-weight:600;font-size:15px">${label}</a></p>`;

const h2 = (text) => `<h2 style="font-size:16px;margin:30px 0 10px">${text}</h2>`;

const sign = `<p style="margin:0"><strong>Лола Варламова</strong><br>LinkPeople Lab</p>`;

/**
 * Sent after a verified payment. The login link is valid for the whole access
 * window (12 months) and reusable, so "збережіть цей лист" is accurate.
 */
export async function sendPurchaseEmail(order, enterUrl) {
  const html = layout(
    `<h1 style="font-size:21px;margin:0 0 16px">Вітаю!</h1>
<p style="margin:0 0 16px">Дякую за покупку! Доступ до курсу «Знайди роботу з ШІ» відкритий на 12 місяців. Проходьте у своєму темпі й повертайтеся до потрібних уроків під час пошуку роботи.</p>
${btn(enterUrl, "Відкрити курс")}
<p style="margin:0 0 16px">Це ваше персональне посилання для входу — пароль не потрібен. Збережіть цей лист, щоб мати посилання під рукою.</p>
<p style="margin:0 0 16px"><strong>Щоб відкрити курс на телефоні.</strong> На сторінці після оплати є QR-код — наведіть на нього камеру, і телефон запамʼятає вас на рік. Якщо ви її вже закрили, кнопка «Відкрити на телефоні» є всередині курсу.</p>
${h2("З чого почати")}
<p style="margin:0 0 12px">На головній сторінці курсу відкрийте файл «З чого почати».</p>
<p style="margin:0 0 16px">Це коротка карта курсу на двох сторінках: про що кожен урок, які інструкції знадобляться та які файли завантажити. Вона допоможе зорієнтуватися й обрати, з чого почати саме вам.</p>
${h2("Як працювати з курсом")}
<p style="margin:0 0 12px">Шість уроків — трохи більше години відео загалом. Можна спочатку переглянути все, а потім повертатися до потрібного уроку, коли працюватимете з конкретною вакансією.</p>
<p style="margin:0 0 16px">Найбільше користі буде, якщо одразу пробувати інструкції на власному досвіді, резюме та вакансіях. Робочий зошит і трекер пошуку роботи також знайдете в курсі.</p>
<p style="margin:0 0 16px">Якщо щось не відкривається або виникло запитання — просто дайте відповідь на цей лист. Відповідаю особисто.</p>
<p style="margin:0 0 22px">Бажаю, щоб із курсом у вашому пошуку стало більше ясності й менше хаосу.</p>
${sign}`
  );
  return send({ to: order.email, subject: "Доступ до курсу «Знайди роботу з ШІ» відкрито", html });
}

/**
 * Automatic nudge: sent ~24h after payment when the buyer has not yet opened their
 * access link once. Reassures that the payment went through and access is active —
 * because the thank-you tab can be lost when payment finishes inside the bank app.
 */
export async function sendAccessReminderEmail(email, enterUrl) {
  const html = layout(
    `<h1 style="font-size:21px;margin:0 0 16px">Ваш доступ до курсу активний</h1>
<p style="margin:0 0 16px">Вітаю! Нагадую, що ваш доступ до курсу «Знайди роботу з ШІ» активний — на 12 місяців. Якщо ви ще не відкривали курс (наприклад, вкладка загубилася після оплати в застосунку банку), ось ваше персональне посилання для входу:</p>
${btn(enterUrl, "Відкрити курс")}
<p style="margin:0 0 16px">Це ваше персональне посилання для входу — пароль не потрібен. Збережіть цей лист, щоб мати його під рукою.</p>
<p style="margin:0 0 22px">Якщо щось не відкривається або виникло запитання — просто дайте відповідь на цей лист. Відповідаю особисто.</p>
${sign}`
  );
  return send({ to: email, subject: "Ваш доступ до курсу «Знайди роботу з ШІ» активний", html });
}

/**
 * Sent when the buyer requests their login link again.
 */
export async function sendLoginLinkEmail(email, enterUrl) {
  const html = layout(
    `<h1 style="font-size:21px;margin:0 0 16px">Вітаю!</h1>
<p style="margin:0 0 16px">Ось ваше посилання для входу в курс «Знайди роботу з ШІ».</p>
${btn(enterUrl, "Увійти в курс")}
<p style="margin:0 0 16px">Пароль не потрібен. Посилання персональне — не пересилайте його іншим.</p>
<p style="margin:0 0 16px">Якщо ви не запитували посилання для входу, просто проігноруйте цей лист. Нічого робити не потрібно.</p>
<p style="margin:0 0 22px">Не вдається увійти? Дайте відповідь на цей лист — допоможу розібратися.</p>
${sign}`
  );
  return send({ to: email, subject: "Ваше посилання для входу в курс", html });
}
