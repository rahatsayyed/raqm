import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendWaitlistConfirmation } from './send-confirmation';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('sendWaitlistConfirmation', () => {
  it('does nothing when RESEND_API_KEY is missing', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    const fetchMock = vi.fn();
    await sendWaitlistConfirmation('a@b.com', fetchMock as unknown as typeof fetch);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts a normalized recipient to Resend with the bearer key', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    await sendWaitlistConfirmation('  Person@Example.com ', fetchMock as unknown as typeof fetch);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_test');
    const body = JSON.parse(init.body);
    expect(body.to).toEqual(['person@example.com']);
    expect(body.from).toBe('Raqm <hello@raqm.money>');
    expect(body.html).toContain('/apple-icon');
  });

  it('throws when Resend returns a non-ok status', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 422 });
    await expect(
      sendWaitlistConfirmation('a@b.com', fetchMock as unknown as typeof fetch)
    ).rejects.toThrow('422');
  });
});
