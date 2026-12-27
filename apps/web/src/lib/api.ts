export const API_BASE =
  typeof process !== 'undefined' && process.env.NEXT_PUBLIC_API_URL
    ? process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, '')
    : 'http://localhost:4000';

const TOKEN_KEY = 'twiggy_access_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

export async function apiFetch<T = Record<string, unknown>>(
  path: string,
  options: RequestInit & { auth?: boolean } = {}
): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  const token = auth ? getStoredToken() : null;

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers ?? {}),
    },
  });

  if (res.status === 401 && auth && !path.includes('/auth/refresh')) {
    // Attempt silent refresh rotation once
    const refreshed = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (refreshed.ok) {
      const rData = (await refreshed.json()) as { accessToken?: string };
      if (rData.accessToken) {
        setStoredToken(rData.accessToken);
        const retry = await fetch(`${API_BASE}${path}`, {
          ...rest,
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${rData.accessToken}`,
            ...(headers ?? {}),
          },
        });
        const retryData = (await retry.json().catch(() => ({}))) as Record<string, unknown>;
        if (retry.ok) return retryData as T;
        const retryErr = (retryData.error ?? {}) as { code?: string; message?: string };
        throw new ApiError(
          retry.status,
          retryErr.code ?? 'HTTP_ERROR',
          retryErr.message ?? `Request failed (${retry.status})`
        );
      }
    }
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errObj = (data.error ?? {}) as { code?: string; message?: string };
    throw new ApiError(
      res.status,
      errObj.code ?? 'HTTP_ERROR',
      errObj.message ?? `Request failed (${res.status})`
    );
  }
  return data as T;
}

export interface StreamCallbacks {
  onMeta?: (data: { conversationId: string }) => void;
  onStatus?: (message: string) => void;
  onToolStart?: (ev: { id: string; toolName: string; args: Record<string, unknown> }) => void;
  onToolEnd?: (ev: { trace: Record<string, unknown> }) => void;
  onToken?: (text: string) => void;
  onPreview?: (preview: Record<string, unknown>) => void;
  onCartUpdated?: () => void;
  onOrderPlaced?: (order: Record<string, unknown>) => void;
  onDone?: (payload: Record<string, unknown>) => void;
}

export async function streamGenieChat(
  body: { conversationId?: string; message: string },
  callbacks: StreamCallbacks
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/genie/chat?stream=true`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new ApiError(res.status, 'STREAM_ERROR', err.error?.message ?? 'Chat stream failed.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(dataStr) as Record<string, unknown>;
      } catch {
        continue;
      }
      switch (eventName) {
        case 'meta':
          callbacks.onMeta?.(parsed as { conversationId: string });
          break;
        case 'status':
          callbacks.onStatus?.(String(parsed.message ?? ''));
          break;
        case 'tool_start':
          callbacks.onToolStart?.(parsed as { id: string; toolName: string; args: Record<string, unknown> });
          break;
        case 'tool_end':
          callbacks.onToolEnd?.(parsed as { trace: Record<string, unknown> });
          break;
        case 'token':
          callbacks.onToken?.(String(parsed.text ?? ''));
          break;
        case 'preview':
          callbacks.onPreview?.(parsed.preview as Record<string, unknown>);
          break;
        case 'cart_updated':
          callbacks.onCartUpdated?.();
          break;
        case 'order_placed':
          callbacks.onOrderPlaced?.(parsed.order as Record<string, unknown>);
          break;
        case 'done':
          callbacks.onDone?.(parsed);
          break;
      }
    }
  }
}
