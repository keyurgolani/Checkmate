/**
 * POST /api/auth/demo
 * Signs the visitor in to the demo account. The password stays on the server.
 */
import { NextResponse } from 'next/server';
import { jsonResponseWithAuth } from '@/lib/auth-cookies';
import { createPocketBaseClient } from '@/lib/pocketbase';
import { toAuthCookieData } from '@/lib/server-auth';
import { getDemoAccount } from '@/lib/services/demo';
import { errorMessage } from '@/lib/utils';

interface DemoSignInResponse {
  success: boolean;
  message?: string;
}

export async function POST(): Promise<NextResponse<DemoSignInResponse>> {
  const demo = getDemoAccount();
  if (!demo) {
    return NextResponse.json({ success: false, message: 'There is no demo account' }, { status: 404 });
  }

  try {
    const { token, record } = await createPocketBaseClient()
      .collection('users')
      .authWithPassword(demo.email, demo.password);
    return jsonResponseWithAuth<DemoSignInResponse>({ success: true }, toAuthCookieData(token, record));
  } catch (error) {
    console.error('[Demo] Sign-in failed:', errorMessage(error));
    return NextResponse.json({ success: false, message: 'Demo sign-in failed' }, { status: 500 });
  }
}
