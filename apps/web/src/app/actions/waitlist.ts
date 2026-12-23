'use server';

import { submitWaitlistEmail, type WaitlistResult } from '@/lib/waitlist';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { sendWaitlistConfirmation } from '@/lib/send-confirmation';

export async function waitlistSignupAction(
  _prevState: WaitlistResult | null,
  formData: FormData
): Promise<WaitlistResult> {
  const email = String(formData.get('email') ?? '');
  const source = String(formData.get('source') ?? 'unknown');
  const honeypot = String(formData.get('company') ?? '');

  if (honeypot.trim() !== '') {
    return { status: 'success' };
  }

  let result: WaitlistResult;
  try {
    result = await submitWaitlistEmail(email, source, createServerSupabaseClient());
  } catch {
    return { status: 'error', message: 'Something went wrong. Please try again.' };
  }

  if (result.status === 'success') {
    try {
      await sendWaitlistConfirmation(email);
    } catch (error) {
      console.error('Waitlist confirmation email failed', error);
    }
  }

  return result;
}
