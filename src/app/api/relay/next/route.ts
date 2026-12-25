import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedServerAuth } from '@/lib/server-auth';
import { getRelaySecret, SecretConfigError } from '@/lib/server-secrets';
import { RelayOrchestrator } from '@/lib/services/relay-orchestrator';
import { errorMessage } from '@/lib/utils';

export async function POST(request: NextRequest) {
  try {
    const { user } = await getVerifiedServerAuth();
    if (!user) {
      return NextResponse.json(
        { success: false, error: { code: 'AUTH_001', message: 'Authentication required' } },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { token, response, error } = body;

    if (!token) {
      return NextResponse.json(
        { success: false, error: { code: 'VALIDATION_001', message: 'Token is required' } },
        { status: 400 }
      );
    }

    const orchestrator = new RelayOrchestrator(getRelaySecret(), user.id);

    if (error) {
      return NextResponse.json({
        relay: false,
        result: { success: false, error: { code: 'RELAY_CLIENT_ERROR', message: error } },
      });
    }

    if (!response) {
      return NextResponse.json(
        { success: false, error: { code: 'VALIDATION_002', message: 'Response or error is required' } },
        { status: 400 }
      );
    }

    const result = await orchestrator.advanceWorkflow(token, response);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof SecretConfigError) {
      console.error(`[Relay] ${error.message}`);
      return NextResponse.json(
        { relay: false, result: { success: false, error: { code: 'RELAY_CONFIG', message: 'This server is not set up for local AI services. Ask its administrator to set RELAY_TOKEN_SECRET.' } } },
        { status: 503 }
      );
    }

    const message = error instanceof Error ? error.message : 'Unknown error';

    if (message.includes('expired') || message.includes('invalid') || message.includes('Invalid')) {
      return NextResponse.json(
        { relay: false, result: { success: false, error: { code: 'RELAY_TOKEN_ERROR', message } } },
        { status: 401 }
      );
    }

    console.error('Relay next error:', errorMessage(error));
    return NextResponse.json(
      { relay: false, result: { success: false, error: { code: 'RELAY_002', message: 'Failed to advance relay workflow' } } },
      { status: 500 }
    );
  }
}
