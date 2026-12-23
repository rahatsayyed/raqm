const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Raqm <hello@raqm.money>';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://raqm.money';
const ICON_URL = `${SITE_URL}/apple-icon`;
const PRIVACY_URL = `${SITE_URL}/privacy`;

const SUBJECT = "You're on the Raqm waitlist";
const PREHEADER = "We'll email you once, when Raqm launches. Nothing else.";

const POINTS = [
  ['Private by design', 'Your bank SMS and transactions stay on your phone.'],
  ['No account needed', 'No sign-up, no analytics, no ads.'],
  ['One email from us', "We'll write once, on launch day."],
];

const TEXT = [
  "You're on the list.",
  '',
  'Thanks for joining the Raqm waitlist.',
  '',
  ...POINTS.map(([title, body]) => `- ${title}: ${body}`),
  '',
  `How Raqm handles your data: ${PRIVACY_URL}`,
  '',
  'Questions? Just reply to this email.',
  '',
  'Team Raqm',
].join('\n');

// Brand tokens mirror the Moss palette; email clients need inline styles and tables.
const FONT = "-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";

const pointRows = POINTS.map(
  ([title, body]) => `<tr>
<td width="28" valign="top" style="padding:0 12px 16px 0"><div style="width:20px;height:20px;border-radius:10px;background:#DCE9E3;color:#1F4A3B;text-align:center;font:700 12px/20px ${FONT}">&#10003;</div></td>
<td style="padding:0 0 16px;font:15px/1.5 ${FONT};color:#4B4F46"><strong style="color:#12140F">${title}</strong><br>${body}</td>
</tr>`
).join('\n');

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${SUBJECT}</title>
</head>
<body style="margin:0;padding:0;background:#F6F5F0">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${PREHEADER}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F5F0">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="width:100%;max-width:480px">
<tr><td style="padding:0 0 20px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px"><img src="${ICON_URL}" width="40" height="40" alt="" style="display:block;border-radius:10px;border:0"></td>
<td style="font:700 20px/1 ${FONT};color:#12140F">Raqm</td>
</tr></table>
</td></tr>
<tr><td style="background:#FFFFFF;border:1px solid #E4E2DA;border-radius:24px;padding:32px 28px">
<h1 style="margin:0 0 12px;font:700 26px/1.2 ${FONT};color:#12140F">You're on the list.</h1>
<p style="margin:0 0 24px;font:16px/1.6 ${FONT};color:#4B4F46">Thanks for joining the Raqm waitlist. Raqm is a private personal finance tracker that works fully on your phone.</p>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%">
${pointRows}
</table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 0"><tr>
<td style="background:#1F4A3B;border-radius:999px"><a href="${PRIVACY_URL}" style="display:inline-block;padding:12px 24px;font:600 15px/1 ${FONT};color:#FFFFFF;text-decoration:none">How Raqm handles your data</a></td>
</tr></table>
</td></tr>
<tr><td style="padding:20px 8px 0;font:13px/1.6 ${FONT};color:#5F6358">
You're getting this because this email joined the Raqm waitlist. Questions? Just reply to this email.<br>
Team Raqm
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
