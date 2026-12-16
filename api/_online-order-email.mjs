/**
 * Transactional emails for online pre-orders.
 * Provider: Resend (RESEND_API_KEY) or Brevo (BREVO_API_KEY) — whichever is set.
 * Sender:  ONLINE_ORDER_EMAIL_FROM, e.g. "Papers & Petals <orders@papersandpetals.ph>"
 *          (must be a verified domain on the provider; never a personal Gmail).
 * Links:   ONLINE_SHOP_URL, e.g. https://order.papersandpetals.ph
 *
 * These are no-reply emails: replies are not read. Every email points
 * customers to the shop's Facebook page or Instagram for questions
 * (ONLINE_ORDER_FACEBOOK_URL / ONLINE_ORDER_INSTAGRAM_URL override the links).
 */

const MAROON = '#8d1a21';
const CREAM = '#fbf6ee';
const INK = '#2b1b1d';
const MUTED = '#7c6a66';
const LINE = '#eaded2';

function peso(amount) {
  return `₱${Math.round(Number(amount) || 0).toLocaleString('en-PH')}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(dateKey) {
  const [y, m, d] = String(dateKey).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 4)).toLocaleDateString('en-PH', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Manila',
  });
}

function formatDateTime(iso) {
  return new Date(iso).toLocaleString('en-PH', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Manila',
  });
}

const NO_REPLY_NOTE = 'This is an automated email — replies to it are not read.';

function socialLinks() {
  return {
    facebook: process.env.ONLINE_ORDER_FACEBOOK_URL || 'https://www.facebook.com/share/1BZWfZeYod/',
    instagram: process.env.ONLINE_ORDER_INSTAGRAM_URL || 'https://www.instagram.com/papersandpetalsph',
  };
}

function contactHtml() {
  const { facebook, instagram } = socialLinks();
  const link = (href, label) =>
    `<a href="${escapeHtml(href)}" style="color:${MAROON};font-weight:bold;text-decoration:underline;">${label}</a>`;
  return `Questions? Message us on ${link(facebook, 'Facebook')} or ${link(instagram, 'Instagram')}.`;
}

function contactText() {
  const { facebook, instagram } = socialLinks();
  return `${NO_REPLY_NOTE}\nQuestions? Message us on Facebook (${facebook}) or Instagram (${instagram}).`;
}

export function shopBaseUrl() {
  return String(process.env.ONLINE_SHOP_URL || '').replace(/\/+$/, '');
}

export function orderLink(order) {
  return `${shopBaseUrl()}/order/${order.token}`;
}

function linesSummary(order) {
  return (order.lines || [])
    .map((line) => `${line.quantity > 1 ? `${line.quantity} × ` : ''}${line.product_name}`)
    .join(', ');
}

function layout({ preheader, eyebrow, title, intro, rows, button, footnote }) {
  const logo = `${shopBaseUrl()}/brand/logo-512.png`;
  const rowsHtml = rows
    .map(
      ([label, value, strong]) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid ${LINE};font:13px/1.4 Helvetica,Arial,sans-serif;color:${MUTED};">${escapeHtml(label)}</td>
        <td align="right" style="padding:10px 0;border-bottom:1px solid ${LINE};font:${strong ? 'bold 16px' : '14px'}/1.4 Helvetica,Arial,sans-serif;color:${strong ? MAROON : INK};">${escapeHtml(value)}</td>
      </tr>`,
    )
    .join('');
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:${CREAM};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid ${LINE};">
      <tr><td align="center" style="background:${MAROON};padding:28px 24px 22px;">
        <img src="${logo}" width="72" height="72" alt="Papers &amp; Petals" style="display:block;border:0;width:72px;height:72px;">
        <div style="margin-top:10px;font:15px/1 Georgia,'Times New Roman',serif;letter-spacing:4px;color:${CREAM};">PAPERS &amp; PETALS</div>
      </td></tr>
      <tr><td style="padding:32px 28px 8px;">
        <div style="font:bold 11px/1 Helvetica,Arial,sans-serif;letter-spacing:3px;color:#b8925a;text-transform:uppercase;">${escapeHtml(eyebrow)}</div>
        <h1 style="margin:12px 0 0;font:normal 28px/1.2 Georgia,'Times New Roman',serif;color:${INK};">${escapeHtml(title)}</h1>
        <p style="margin:14px 0 0;font:15px/1.6 Helvetica,Arial,sans-serif;color:${INK};">${intro}</p>
      </td></tr>
      <tr><td style="padding:16px 28px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table>
      </td></tr>
      ${
        button
          ? `<tr><td align="center" style="padding:28px 28px 8px;">
        <a href="${button.href}" style="display:inline-block;background:${MAROON};color:${CREAM};text-decoration:none;font:bold 12px/1 Helvetica,Arial,sans-serif;letter-spacing:3px;text-transform:uppercase;padding:18px 28px;">${escapeHtml(button.label)}</a>
      </td></tr>`
          : ''
      }
      <tr><td style="padding:16px 28px 0;font:12px/1.6 Helvetica,Arial,sans-serif;color:${MUTED};">${footnote}</td></tr>
      <tr><td style="padding:16px 28px 28px;">
        <div style="border-top:1px solid ${LINE};padding-top:16px;font:13px/1.6 Helvetica,Arial,sans-serif;color:${INK};">${contactHtml()}</div>
        <div style="margin-top:6px;font:11px/1.6 Helvetica,Arial,sans-serif;color:${MUTED};">${NO_REPLY_NOTE}</div>
      </td></tr>
    </table>
    <div style="padding:18px;font:11px/1.6 Helvetica,Arial,sans-serif;color:${MUTED};">Papers &amp; Petals · Dagupan · San Carlos · Urdaneta</div>
  </td></tr>
</table>
</body></html>`;
}

function textVersion(title, rows, link, extra = '') {
  return [title, '', ...rows.map(([label, value]) => `${label}: ${value}`), '', extra, link ? `Your order: ${link}` : '', '', contactText()]
    .filter((line) => line !== undefined)
    .join('\n');
}

export function buildOrderEmail(kind, order) {
  const link = orderLink(order);
  const isDelivery = order.fulfillment === 'delivery';
  const when = `${formatDate(order.fulfillment_date)} · ${isDelivery ? 'Delivery' : 'Pick up'}`;
  const ref = order.reference;

  if (kind === 'confirmed') {
    const full = Number(order.downpayment_percent) >= 100;
    const payWord = full ? 'full payment' : 'downpayment';
    const rows = [
      ['Order', `${ref} · ${linesSummary(order)}`],
      ['When', when],
      ['Order total', peso(order.total)],
      ...(isDelivery ? [['Includes delivery fee', peso(order.delivery_fee)]] : []),
      [full ? 'Full payment' : `Downpayment (${order.downpayment_percent}%)`, peso(order.downpayment_amount), true],
      ['Pay before', formatDateTime(order.payment_deadline)],
    ];
    return {
      subject: `Confirmed — please pay your ${payWord} (${ref})`,
      html: layout({
        preheader: `Pay ${peso(order.downpayment_amount)} before ${formatDateTime(order.payment_deadline)} to secure your bouquet.`,
        eyebrow: 'Order confirmed',
        title: `Your order is confirmed, ${order.customer_name.split(' ')[0]}`,
        intro: `To secure your bouquet, pay the ${payWord} using the QR on your order page and upload your screenshot there.`,
        rows,
        button: { href: link, label: 'Pay & upload screenshot' },
        footnote: `If we don't receive your ${payWord} by the deadline, the order expires and the slot is released.`,
      }),
      text: textVersion('Your Papers & Petals order is confirmed.', rows, link, `Pay the ${payWord} on your order page and upload your screenshot.`),
    };
  }

  if (kind === 'payment_rejected') {
    const rows = [
      ['Order', ref],
      [Number(order.downpayment_percent) >= 100 ? 'Full payment' : 'Downpayment', peso(order.downpayment_amount), true],
      ['New deadline', formatDateTime(order.payment_deadline)],
    ];
    return {
      subject: `Please re-upload your payment screenshot (${ref})`,
      html: layout({
        preheader: 'We could not verify your screenshot yet.',
        eyebrow: 'Action needed',
        title: 'We need another look at your payment',
        intro: escapeHtml(order.payment_reject_reason || 'Please upload a clearer screenshot that shows the reference number.'),
        rows,
        button: { href: link, label: 'Upload a new screenshot' },
        footnote: 'If you think this is a mistake, message us and we will sort it out.',
      }),
      text: textVersion('Please re-upload your payment screenshot.', rows, link, order.payment_reject_reason),
    };
  }

  if (kind === 'paid') {
    const balance = Number(order.total) - Number(order.downpayment_amount);
    const rows = [
      ['Order', `${ref} · ${linesSummary(order)}`],
      ['When', when],
      [balance > 0 ? 'Downpayment received' : 'Paid in full', peso(order.downpayment_amount), balance <= 0],
      ...(balance > 0 ? [['Balance on the day', peso(balance), true]] : []),
    ];
    return {
      subject: `Payment verified — your bouquet is secured (${ref})`,
      html: layout({
        preheader: `Your bouquet is reserved for ${formatDate(order.fulfillment_date)}.`,
        eyebrow: 'Paid & secured',
        title: 'Your bouquet is secured',
        intro: isDelivery
          ? `We'll deliver on ${formatDate(order.fulfillment_date)} between 7:00 AM and 3:00 PM. We'll email you when it's on the way.`
          : `See you on ${formatDate(order.fulfillment_date)} at our ${escapeHtml(order.branch_name || '')} branch — any time.`,
        rows,
        button: { href: link, label: 'View your order' },
        footnote: 'Thank you for choosing Papers & Petals.',
      }),
      text: textVersion('Payment verified — your bouquet is secured.', rows, link),
    };
  }

  // out_for_delivery
  const rows = [
    ['Order', ref],
    ['Deliver to', `${order.recipient_name} · ${order.delivery_address}`],
  ];
  return {
    subject: `Your flowers are on the way (${ref})`,
    html: layout({
      preheader: 'Our rider just left with your bouquet.',
      eyebrow: 'Out for delivery',
      title: 'Your flowers are on the way',
      intro: 'Our rider has left with your bouquet. Please keep the recipient’s phone nearby.',
      rows,
      button: { href: link, label: 'View your order' },
      footnote: 'Thank you for choosing Papers & Petals.',
    }),
    text: textVersion('Your flowers are on the way.', rows, link),
  };
}

function parseSender(from) {
  const match = /^(.*)<([^>]+)>\s*$/.exec(from);
  if (match) return { name: match[1].trim().replace(/^"|"$/g, ''), email: match[2].trim() };
  return { name: 'Papers & Petals', email: from.trim() };
}

/** Returns { sent: boolean, error?: string }. Never throws — a failed email must not undo a status change. */
export async function sendOrderEmail(kind, order) {
  const from = process.env.ONLINE_ORDER_EMAIL_FROM;
  // No-reply by default; set ONLINE_ORDER_REPLY_TO only if the shop later wants replies.
  const replyTo = process.env.ONLINE_ORDER_REPLY_TO || undefined;
  if (!from || !shopBaseUrl()) {
    return { sent: false, error: 'Email is not configured (ONLINE_ORDER_EMAIL_FROM / ONLINE_SHOP_URL).' };
  }
  const message = buildOrderEmail(kind, order);

  try {
    if (process.env.RESEND_API_KEY) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [order.customer_email],
          reply_to: replyTo,
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      });
      if (!response.ok) return { sent: false, error: `Resend ${response.status}: ${await response.text()}` };
      return { sent: true };
    }

    if (process.env.BREVO_API_KEY) {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: parseSender(from),
          to: [{ email: order.customer_email, name: order.customer_name }],
          replyTo: replyTo ? parseSender(replyTo) : undefined,
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text,
        }),
      });
      if (!response.ok) return { sent: false, error: `Brevo ${response.status}: ${await response.text()}` };
      return { sent: true };
    }

    return { sent: false, error: 'No email provider key (RESEND_API_KEY or BREVO_API_KEY) is set.' };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : String(error) };
  }
}
