const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Raqm <hello@raqm.money>';

const SUBJECT = "You're on the Raqm waitlist";

const TEXT = [
  "You're on the list.",
  '',
  'Raqm is a private personal finance tracker. Your bank SMS and transactions stay on your phone.',
  "We'll email you once, when Raqm launches. Nothing else.",
  '',
  'Questions? Just reply to this email.',
  '',
  'Team Raqm',
].join('\n');

const HTML = `<div style="font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1a1a1a;line-height:1.6">
<h1 style="font-size:22px;margin:0 0 16px">You're on the list.</h1>
<p>Raqm is a private personal finance tracker. Your bank SMS and transactions stay on your phone.</p>
<p>We'll email you once, when Raqm launches. Nothing else.</p>
<p>Questions? Just reply to this email.</p>
<p style="margin-top:24px">Team Raqm</p>
</div>`;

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
