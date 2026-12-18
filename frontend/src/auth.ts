export type AuthSession = {
  accessToken: string;
  email: string;
};

export type AuthBootstrap = {
  configured: boolean;
  session: AuthSession | null;
};

type AuthResponse = {
  configured?: boolean;
  authenticated?: boolean;
  accessToken?: string;
  email?: string;
  error?: string;
};

let bootstrapRequest: Promise<AuthBootstrap> | null = null;

async function authRequest(payload: Record<string, string> = {}, method = 'POST'): Promise<AuthResponse> {
  const response = await fetch('/api/auth', {
    method,
    headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
    body: method === 'POST' ? JSON.stringify(payload) : undefined,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  let result: AuthResponse;
  try {
    result = await response.json() as AuthResponse;
  } catch {
    if (response.status === 504) {
      throw new Error('ERP login timed out while contacting Google Sheets. Please retry; if it continues, contact your ERP administrator.');
    }
    if (response.status === 502 || response.status === 503) {
      throw new Error(`ERP login service is temporarily unavailable (HTTP ${response.status}). Please retry shortly.`);
    }
    throw new Error(`ERP authentication API returned an unexpected response (HTTP ${response.status}). Open the deployed ERP site or check its Vercel API deployment.`);
  }
  if (!response.ok) throw new Error(result.error || 'Authentication request failed.');
  return result;
}

export function getAuthBootstrap(): Promise<AuthBootstrap> {
  if (!bootstrapRequest) {
    bootstrapRequest = (async () => {
      const session = await authRequest({ action: 'session' });
      return {
        configured: session.configured === true,
        session: session.authenticated && session.accessToken
          ? { accessToken: session.accessToken, email: session.email || '' }
          : null,
      };
    })().finally(() => {
      bootstrapRequest = null;
    });
  }
  return bootstrapRequest;
}

export async function signInWithEmail(email: string, password: string): Promise<AuthSession> {
  const result = await authRequest({ action: 'login', email: email.trim(), password });
  if (!result.accessToken || !result.email) throw new Error('Apps Script did not return an authenticated ERP session.');
  return { accessToken: result.accessToken, email: result.email };
}

export async function refreshErpSession(): Promise<AuthSession | null> {
  const result = await authRequest({ action: 'session' });
  if (!result.authenticated || !result.accessToken || !result.email) return null;
  return { accessToken: result.accessToken, email: result.email };
}

export async function signOutFromErp(): Promise<void> {
  await authRequest({ action: 'logout' });
}
