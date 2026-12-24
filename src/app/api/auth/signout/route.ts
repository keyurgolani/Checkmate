/**
 * Sign Out API Route
 * 
 * POST /api/auth/signout
 * Signs out the current user by clearing the auth cookie.
 * For demo users, also wipes all user-created data.
 * 
 * Requirements: 1.2
 */

import { NextResponse } from 'next/server';
import { jsonResponseWithLogout } from '@/lib/auth-cookies';
import { createSuperuserClient } from '@/lib/pocketbase';
import { getVerifiedServerAuth } from '@/lib/server-auth';
import { isDemoUser, resetDemoUserData } from '@/lib/services/demo';
import { errorMessage } from '@/lib/utils';

interface SignOutResponse {
  success: boolean;
  message: string;
}

export async function POST(): Promise<NextResponse<SignOutResponse>> {
  // Signing out always succeeds, even if the demo data could not be wiped.
  try {
    const { user } = await getVerifiedServerAuth();
    if (isDemoUser(user)) {
      await resetDemoUserData(await createSuperuserClient(), user.id);
    }
  } catch (error) {
    console.error('[Sign Out] Demo reset failed:', errorMessage(error));
  }

  return jsonResponseWithLogout({ success: true, message: 'Successfully signed out' }, 200);
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(
    { error: 'Method not allowed. Use POST to sign out.' },
    { status: 405 }
  );
}
