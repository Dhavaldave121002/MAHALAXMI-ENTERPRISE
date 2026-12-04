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
    throw new Error('ERP login service is unavailable. Use Vercel or `vercel dev` to connect the Google Sheets backend.');
  }
  if (!response.ok) throw new Error(result.error || 'Authentication request failed.');
  return result;
}

export function getAuthBootstrap(): Promise<AuthBootstrap> {
  if (!bootstrapRequest) {
    bootstrapRequest = (async () => {
      const config = await authRequest({}, 'GET');
      if (!config.configured) return { configured: false, session: null };
      const session = await authRequest({ action: 'session' });
      return {
        configured: true,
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
