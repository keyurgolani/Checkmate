/**
 * POST /api/auth/demo-reset
 * Lets the signed-in demo user wipe their own data. The account comes from the
 * verified session; the request body is not used.
 */
import { NextResponse } from 'next/server';
import { createSuperuserClient } from '@/lib/pocketbase';
import { getVerifiedServerAuth } from '@/lib/server-auth';
import { isDemoUser, resetDemoUserData } from '@/lib/services/demo';
import { errorMessage } from '@/lib/utils';

interface DemoResetResponse {
  success: boolean;
  message: string;
}

export async function POST(): Promise<NextResponse<DemoResetResponse>> {
  try {
    const { user } = await getVerifiedServerAuth();
    if (!isDemoUser(user)) {
      return NextResponse.json({ success: false, message: 'Not a demo user' }, { status: 403 });
    }

    await resetDemoUserData(await createSuperuserClient(), user.id);
    return NextResponse.json({ success: true, message: 'Demo data reset' });
  } catch (error) {
    console.error('[Demo Reset] Failed:', errorMessage(error));
    return NextResponse.json({ success: false, message: 'Reset failed' }, { status: 500 });
  }
}
