/**
 * POST /api/auth/demo
 * Signs the visitor in to the demo account. The password stays on the server.
 */
import type { NextResponse } from 'next/server';
import { errorResponse, type ErrorEnvelope } from '@/lib/api/error-envelope';
import { jsonResponseWithAuth } from '@/lib/auth-cookies';
import { createPocketBaseClient } from '@/lib/pocketbase';
import { toAuthCookieData } from '@/lib/server-auth';
import { getDemoAccount } from '@/lib/services/demo';
import { errorMessage } from '@/lib/utils';

interface DemoSignInResponse {
  success: true;
}

export async function POST(): Promise<NextResponse<DemoSignInResponse | ErrorEnvelope>> {
  const demo = getDemoAccount();
  if (!demo) return errorResponse('NOT_FOUND');

  try {
    const { token, record } = await createPocketBaseClient()
      .collection('users')
      .authWithPassword(demo.email, demo.password);
    return jsonResponseWithAuth<DemoSignInResponse>({ success: true }, toAuthCookieData(token, record));
  } catch (error) {
    console.error('[Demo] Sign-in failed:', errorMessage(error));
    return errorResponse('INTERNAL_ERROR', { message: 'Demo sign-in failed' });
  }
}
