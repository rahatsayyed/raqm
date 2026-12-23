const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Raqm <hello@raqm.money>';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://raqm.money';
const ICON_URL = `${SITE_URL}/apple-icon`;
const PRIVACY_URL = `${SITE_URL}/privacy`;

const SUBJECT = "You're on the Raqm waitlist";
const PREHEADER = "We'll email you once, when Raqm launches. Nothing else.";

const POINTS = [
  ['Private by design', 'Your bank SMS and transactions stay on your phone.'],
  ['Read and sorted on-device', 'Auto-categorized on your phone, nothing uploaded.'],
  ['One email from us', "We'll write once, on launch day."],
];

const TEXT = [
  "You're in. Share nothing.",
  '',
  'Thanks for joining the Raqm waitlist. Raqm turns the bank SMS already on your phone into a clean budget.',
  '',
  ...POINTS.map(([title, body], i) => `0${i + 1}  ${title}: ${body}`),
  '',
  `How Raqm handles your data: ${PRIVACY_URL}`,
  '',
  'Questions? Just reply to this email.',
  '',
  'Team Raqm',
].join('\n');

// Card theme (docs/content/linkedin/post-1): dark inverse, amber accent, mono labels; inline styles for email clients.
const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif";
const MONO = "'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace";
const BG = '#101A15';
const INK = '#F2F4EF';
const MUTED = '#989D98';
const FAINT = '#8C928D';
const LINE = '#2D3531';
const AMBER = '#FFB448';

const pointRows = POINTS.map(
  ([title, body], i) => `<tr>
<td width="26" valign="top" style="padding:22px 0;border-bottom:1px solid ${LINE};font:400 18px/1.2 ${MONO};color:${AMBER}">+</td>
<td valign="top" style="padding:22px 0;border-bottom:1px solid ${LINE};font:300 18px/1.35 ${FONT};color:${INK}">${title}<br><span style="font:300 14px/1.5 ${FONT};color:${FAINT}">${body}</span></td>
<td width="36" align="right" valign="top" style="padding:24px 0;border-bottom:1px solid ${LINE};font:400 11px/1 ${MONO};letter-spacing:.14em;color:${FAINT}">0${i + 1}</td>
</tr>`
).join('\n');

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${SUBJECT}</title>
</head>
<body style="margin:0;padding:0;background:${BG}" bgcolor="${BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${PREHEADER}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${BG}" style="background:${BG}">
<tr><td align="center" style="padding:40px 20px">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="width:100%;max-width:520px">
<tr><td style="padding:0 0 56px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px"><img src="${ICON_URL}" width="36" height="36" alt="" style="display:block;border-radius:9px;border:0"></td>
<td style="font:500 22px/1 ${FONT};color:${INK}">Raqm</td>
</tr></table></td>
<td align="right" style="font:400 11px/1 ${MONO};letter-spacing:.14em;text-transform:uppercase;color:${INK}"><span style="color:${AMBER}">&#9632;</span>&nbsp; Waitlist confirmed</td>
</tr></table>
</td></tr>
<tr><td style="padding:0 0 20px;font:300 44px/1.05 ${FONT};letter-spacing:-0.03em;color:${INK}">You're in.<br><span style="color:${FAINT}">Share nothing.</span></td></tr>
<tr><td style="padding:0 0 36px;font:300 17px/1.55 ${FONT};color:${MUTED}">Thanks for joining the Raqm waitlist. Raqm turns the bank SMS already on your phone into a clean budget. <span style="color:${INK};font-weight:400">No bank login. No account.</span></td></tr>
<tr><td style="padding:0 0 48px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${LINE}">
${pointRows}
</table>
</td></tr>
<tr><td style="padding:0 0 16px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td bgcolor="${INK}" style="background:${INK};border-radius:999px"><a href="${PRIVACY_URL}" style="display:inline-block;padding:16px 28px;font:500 16px/1 ${FONT};color:${BG};text-decoration:none">How Raqm handles your data <span style="color:#B87A1E">&rarr;</span></a></td>
</tr></table>
</td></tr>
<tr><td style="padding:0 0 40px;font:400 11px/1 ${MONO};letter-spacing:.14em;text-transform:uppercase;color:${FAINT}">On-device &middot; No account &middot; Free</td></tr>
<tr><td style="padding:20px 0 0;border-top:1px solid ${LINE};font:300 13px/1.6 ${FONT};color:${FAINT}">
You're getting this because this email joined the Raqm waitlist. Questions? Just reply to this email.<br>
<span style="color:${INK}">Team Raqm</span> &middot; raqm.money
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

export async function sendWaitlistConfirmation(
  email: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;

  const response = await fetchImpl(RESEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.WAITLIST_FROM_EMAIL || DEFAULT_FROM,
      to: [email.trim().toLowerCase()],
      subject: SUBJECT,
      html: HTML,
      text: TEXT,
    }),
  });

  if (!response.ok) {
    throw new Error(`Resend responded with ${response.status}`);
  }
}
