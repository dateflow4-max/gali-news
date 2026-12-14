import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import {
  getAppUrl,
  parseCookies,
  type NormalizedTokscriptItem,
} from './tokscriptMcp.ts';

const TRANSCRIPT_API_BASE = 'https://transcriptapi.com/api/v2';
const TRANSCRIPT_MCP_URL = 'https://transcriptapi.com/mcp';
const TRANSCRIPT_REGISTER_URL = 'https://transcriptapi.com/api/oauth/register';
const TRANSCRIPT_AUTHORIZE_URL = 'https://transcriptapi.com/api/oauth/authorize';
const TRANSCRIPT_TOKEN_URL = 'https://transcriptapi.com/api/oauth/token';

export const TRANSCRIPT_STATE_COOKIE = 'transcriptapi_oauth_nonce';

const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const COOLDOWN_MS = 15 * 60 * 1000;
const MAX_PENDING_STATES = 500;
const MAX_SESSIONS = 2000;
const MAX_SLOTS_PER_SESSION = 15;

export interface TranscriptInternalSlot {
  id: string;
  label: string;
  source: 'oauth' | 'env';
  accessToken: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  expiresAt?: number;
  connectedAt: string;
  callCount: number;
  rateLimitedUntil: number | null;
  lastError: string | null;
}

export interface PublicTranscriptSlot {
  id: string;
  label: string;
  source: 'oauth' | 'env';
  status: 'ready' | 'cooldown' | 'expired';
  callCount: number;
  connectedAt: string;
  lastError?: string | null;
  rateLimitedUntil?: number | null;
}

interface PendingTranscriptOAuthState {
  nonceHash: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  label: string;
  sessionId: string;
  expiresAt: number;
}

interface TranscriptSessionPool {
  slots: TranscriptInternalSlot[];
  roundRobinCursor: number;
  expiresAt: number;
}

const globalTranscriptStore = globalThis as typeof globalThis & {
  __transcriptPendingStates?: Map<string, PendingTranscriptOAuthState>;
  __transcriptSessionPools?: Map<string, TranscriptSessionPool>;
  __transcriptClientsByRedirect?: Map<string, { clientId: string; clientSecret: string }>;
  __transcriptEnvCooldowns?: Map<
    string,
    { callCount: number; rateLimitedUntil: number | null; lastError: string | null }
  >;
};

const pendingStates = (globalTranscriptStore.__transcriptPendingStates ??= new Map());
const sessionPools = (globalTranscriptStore.__transcriptSessionPools ??= new Map());
const clientsByRedirect = (globalTranscriptStore.__transcriptClientsByRedirect ??= new Map());
const envCooldowns = (globalTranscriptStore.__transcriptEnvCooldowns ??= new Map());

function getConfiguredTranscriptApiKeys(): string[] {
  const raw = process.env.TRANSCRIPT_API_KEY || process.env.TRANSCRIPT_API_KEYS || '';
  return raw
    .split(/[\n,;]+/)
    .map((k) => k.trim())
    .filter(Boolean);
}

export function isTranscriptApiConfigured(): boolean {
  return getConfiguredTranscriptApiKeys().length > 0;
}

export function getTranscriptApiKeyCount(): number {
  return getConfiguredTranscriptApiKeys().length;
}

export function isYouTubeUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  return lower.includes('youtube.com/') || lower.includes('youtu.be/');
}

export function parseCompactViewCount(raw?: string | number | null): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const match = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const suffix = (match[2] || '').toUpperCase();
  if (suffix === 'B') return Math.round(num * 1_000_000_000);
  if (suffix === 'M') return Math.round(num * 1_000_000);
  if (suffix === 'K') return Math.round(num * 1_000);
  return Math.round(num);
}

function shouldUseSecureCookies(req: Request): boolean {
  return Boolean(req.secure || getAppUrl().startsWith('https://'));
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function getOrCreatePool(sessionId: string): TranscriptSessionPool {
  const now = Date.now();
  for (const [k, rec] of sessionPools.entries()) {
    if (rec.expiresAt <= now) sessionPools.delete(k);
  }
  while (sessionPools.size >= MAX_SESSIONS) {
    const oldest = sessionPools.keys().next().value;
    if (!oldest) break;
    sessionPools.delete(oldest);
  }
  let pool = sessionPools.get(sessionId);
  if (!pool) {
    pool = { slots: [], roundRobinCursor: 0, expiresAt: now + SESSION_TTL_MS };
    sessionPools.set(sessionId, pool);
  } else {
    pool.expiresAt = now + SESSION_TTL_MS;
  }
  return pool;
}

function getEnvTranscriptSlots(): TranscriptInternalSlot[] {
  return getConfiguredTranscriptApiKeys().map((key, idx) => {
    const slotId = `env_tr_${idx + 1}`;
    const rt = envCooldowns.get(slotId) || {
      callCount: 0,
      rateLimitedUntil: null,
      lastError: null,
    };
    return {
      id: slotId,
      label: `Server Key #${idx + 1} (.env)`,
      source: 'env' as const,
      accessToken: key,
      connectedAt: 'Configured on Server',
      callCount: rt.callCount,
      rateLimitedUntil: rt.rateLimitedUntil,
      lastError: rt.lastError,
    };
  });
}

export function listPublicTranscriptSlots(sessionId: string): PublicTranscriptSlot[] {
  const now = Date.now();
  const pool = getOrCreatePool(sessionId);
  const all = [...pool.slots, ...getEnvTranscriptSlots()];
  return all.map((slot) => {
    const isCooldown = Boolean(slot.rateLimitedUntil && slot.rateLimitedUntil > now);
    const isExpired = Boolean(slot.expiresAt && slot.expiresAt <= now && !slot.refreshToken);
    return {
      id: slot.id,
      label: slot.label,
      source: slot.source,
      status: isExpired ? 'expired' : isCooldown ? 'cooldown' : 'ready',
      callCount: slot.callCount,
      connectedAt: slot.connectedAt,
      lastError: slot.lastError,
      rateLimitedUntil: isCooldown ? slot.rateLimitedUntil : null,
    };
  });
}

export function hasAnyTranscriptConnection(sessionId: string): boolean {
  return listPublicTranscriptSlots(sessionId).length > 0;
}

export function removeTranscriptSessionSlot(sessionId: string, slotId: string): boolean {
  const pool = getOrCreatePool(sessionId);
  const before = pool.slots.length;
  pool.slots = pool.slots.filter((s) => s.id !== slotId);
  return pool.slots.length !== before;
}

async function ensureDynamicTranscriptOAuthClient(
  redirectUri: string
): Promise<{ clientId: string; clientSecret: string }> {
  const cached = clientsByRedirect.get(redirectUri);
  if (cached) return cached;

  const regRes = await fetch(TRANSCRIPT_REGISTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Gali News Studio',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_post',
      scope: 'mcp:access',
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!regRes.ok) {
    const errText = await regRes.text();
    throw new Error(`TranscriptAPI OAuth registration failed (${regRes.status}): ${errText.slice(0, 220)}`);
  }

  const regJson = (await regRes.json()) as { client_id?: string; client_secret?: string };
  if (!regJson.client_id || !regJson.client_secret) {
    throw new Error('TranscriptAPI OAuth registration did not return client credentials.');
  }

  const creds = { clientId: regJson.client_id, clientSecret: regJson.client_secret };
  clientsByRedirect.set(redirectUri, creds);
  return creds;
}

export async function createTranscriptApiAuthUrl(params: {
  sessionId: string;
  label?: string;
  req: Request;
  res: Response;
}): Promise<{ url: string; redirectUri: string }> {
  const redirectUri = `${getAppUrl()}/api/transcriptapi/oauth/callback`;
  const { clientId, clientSecret } = await ensureDynamicTranscriptOAuthClient(redirectUri);

  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) pendingStates.delete(k);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldest = pendingStates.keys().next().value;
    if (!oldest) break;
    pendingStates.delete(oldest);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = toBase64Url(crypto.randomBytes(48));
  const codeChallenge = toBase64Url(
    crypto.createHash('sha256').update(codeVerifier, 'ascii').digest()
  );

  const pool = getOrCreatePool(params.sessionId);
  const slotLabel =
    params.label?.trim() || `YouTube MCP Account #${pool.slots.length + 1}`;

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    clientId,
    clientSecret,
    redirectUri,
    label: slotLabel,
    sessionId: params.sessionId,
    expiresAt: now + STATE_TTL_MS,
  });

  const secure = shouldUseSecureCookies(params.req);
  params.res.cookie(TRANSCRIPT_STATE_COOKIE, nonce, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    maxAge: 600 * 1000,
    path: '/api/transcriptapi/oauth/callback',
  });

  const authUrl = new URL(TRANSCRIPT_AUTHORIZE_URL);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'mcp:access');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  return { url: authUrl.toString(), redirectUri };
}

export function renderTranscriptApiCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'TRANSCRIPTAPI_OAUTH_SUCCESS' }
    : {
        type: 'TRANSCRIPTAPI_OAUTH_ERROR',
        error: errorMessage || 'TranscriptAPI connection failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'TranscriptAPI MCP account connected! This window will close automatically.'
    : 'TranscriptAPI authentication failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>TranscriptAPI OAuth</title></head>
  <body style="background:#0E0F12;color:#F4F4F5;font-family:sans-serif;padding:24px;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

export async function completeTranscriptApiOAuthCallback(params: {
  code?: string;
  state?: string;
  error?: string;
  req: Request;
  res: Response;
}): Promise<{ ok: boolean; error?: string }> {
  if (params.error) {
    return { ok: false, error: params.error };
  }

  const cookies = parseCookies(params.req.headers.cookie);
  const cookieNonce = cookies[TRANSCRIPT_STATE_COOKIE];

  const secure = shouldUseSecureCookies(params.req);
  params.res.clearCookie(TRANSCRIPT_STATE_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/api/transcriptapi/oauth/callback',
  });

  if (!params.state || !cookieNonce || !params.code) {
    return { ok: false, error: 'Missing OAuth state, nonce, or authorization code.' };
  }

  const pending = pendingStates.get(params.state);
  if (!pending) {
    return { ok: false, error: 'OAuth state expired or invalid.' };
  }
  pendingStates.delete(params.state);

  if (pending.expiresAt <= Date.now()) {
    return { ok: false, error: 'OAuth authorization session expired.' };
  }

  const expectedBuf = Buffer.from(pending.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { ok: false, error: 'Browser state verification mismatch.' };
  }

  try {
    const tokenRes = await fetch(TRANSCRIPT_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: params.code,
        redirect_uri: pending.redirectUri,
        client_id: pending.clientId,
        client_secret: pending.clientSecret,
        code_verifier: pending.codeVerifier,
      }).toString(),
      signal: AbortSignal.timeout(12000),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      return {
        ok: false,
        error: `TranscriptAPI token exchange failed (${tokenRes.status}): ${errText.slice(0, 220)}`,
      };
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (!tokenJson.access_token) {
      return { ok: false, error: 'TranscriptAPI did not return an access token.' };
    }

    const pool = getOrCreatePool(pending.sessionId);
    const newSlot: TranscriptInternalSlot = {
      id: `tr_oauth_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      label: pending.label,
      source: 'oauth',
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token,
      clientId: pending.clientId,
      clientSecret: pending.clientSecret,
      expiresAt: tokenJson.expires_in
        ? Date.now() + Number(tokenJson.expires_in) * 1000
        : undefined,
      connectedAt: new Date().toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      }),
      callCount: 0,
      rateLimitedUntil: null,
      lastError: null,
    };

    pool.slots = [newSlot, ...pool.slots].slice(0, MAX_SLOTS_PER_SESSION);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'TranscriptAPI token exchange error.',
    };
  }
}

async function refreshTranscriptSlotToken(slot: TranscriptInternalSlot): Promise<boolean> {
  if (!slot.refreshToken || !slot.clientId || !slot.clientSecret) return false;
  try {
    const res = await fetch(TRANSCRIPT_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: slot.refreshToken,
        client_id: slot.clientId,
        client_secret: slot.clientSecret,
      }).toString(),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!json.access_token) return false;
    slot.accessToken = json.access_token;
    if (json.refresh_token) slot.refreshToken = json.refresh_token;
    if (json.expires_in) slot.expiresAt = Date.now() + Number(json.expires_in) * 1000;
    slot.lastError = null;
    return true;
  } catch {
    return false;
  }
}

async function parseMcpResponseBody(res: globalThis.Response): Promise<unknown> {
  const ctype = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();
  if (!rawText.trim()) return {};

  if (ctype.includes('text/event-stream') || rawText.includes('data:')) {
    const lines = rawText.split('\n');
    let lastJson: unknown = null;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        if (parsed && (parsed.result !== undefined || parsed.error !== undefined)) {
          lastJson = parsed;
        }
      } catch {
        // ignore partial line
      }
    }
    if (lastJson !== null) return lastJson;
  }

  try {
    return JSON.parse(rawText);
  } catch {
    return { rawText };
  }
}

async function sendTranscriptMcpRpc(
  accessToken: string,
  method: string,
  params: Record<string, unknown>,
  mcpSessionId?: string
): Promise<{ result: unknown; mcpSessionId?: string }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (mcpSessionId) {
    headers['mcp-session-id'] = mcpSessionId;
  }

  const res = await fetch(TRANSCRIPT_MCP_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method,
      params,
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (res.status === 401 || res.status === 402 || res.status === 429) {
    const txt = await res.text();
    throw Object.assign(new Error(`TranscriptAPI MCP (${res.status}): ${txt.slice(0, 220)}`), {
      status: res.status,
    });
  }
  if (!res.ok) {
    const txt = await res.text();
    throw Object.assign(new Error(`TranscriptAPI MCP HTTP ${res.status}: ${txt.slice(0, 220)}`), {
      status: res.status,
    });
  }

  const nextSessionHeader = res.headers.get('mcp-session-id') || mcpSessionId;
  const body = (await parseMcpResponseBody(res)) as {
    result?: unknown;
    error?: { message?: string };
  };

  if (body?.error) {
    const msg = body.error.message || 'TranscriptAPI MCP returned an error.';
    const lower = msg.toLowerCase();
    const isQuota =
      lower.includes('limit') ||
      lower.includes('quota') ||
      lower.includes('credit') ||
      lower.includes('402') ||
      lower.includes('429');
    throw Object.assign(new Error(msg), { status: isQuota ? 429 : 400 });
  }

  return { result: body?.result ?? body, mcpSessionId: nextSessionHeader };
}

async function callSingleTranscriptMcpSlot(
  slot: TranscriptInternalSlot,
  rpcMethod: 'tools/list' | 'tools/call',
  params: Record<string, unknown>
): Promise<unknown> {
  if (slot.expiresAt && slot.expiresAt <= Date.now() && slot.refreshToken) {
    await refreshTranscriptSlotToken(slot);
  }

  const runWithToken = async (token: string) => {
    const init = await sendTranscriptMcpRpc(token, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'gali-news-studio', version: '1.0.0' },
    });

    await fetch(TRANSCRIPT_MCP_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(init.mcpSessionId ? { 'mcp-session-id': init.mcpSessionId } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});

    const res = await sendTranscriptMcpRpc(token, rpcMethod, params, init.mcpSessionId);
    return res.result;
  };

  try {
    return await runWithToken(slot.accessToken);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 401 && (await refreshTranscriptSlotToken(slot))) {
      return await runWithToken(slot.accessToken);
    }
    throw err;
  }
}

export async function callTranscriptMcpWithFailover(
  sessionId: string,
  rpcMethod: 'tools/list' | 'tools/call',
  params: Record<string, unknown>
): Promise<{ result: unknown; slotLabel: string; poolSize: number }> {
  const now = Date.now();
  const pool = getOrCreatePool(sessionId);
  const combined = [...pool.slots, ...getEnvTranscriptSlots()];
  if (combined.length === 0) {
    throw new Error(
      'No TranscriptAPI accounts connected. Click "Connect YouTube MCP (Browser Sign-In)" or set TRANSCRIPT_API_KEY in Secrets.'
    );
  }

  const ready = combined.filter((s) => !(s.rateLimitedUntil && s.rateLimitedUntil > now));
  const candidates = ready.length > 0 ? ready : combined;
  const start = pool.roundRobinCursor % candidates.length;
  const ordered = [...candidates.slice(start), ...candidates.slice(0, start)];
  pool.roundRobinCursor = (pool.roundRobinCursor + 1) % candidates.length;

  let lastErr: unknown;
  for (const slot of ordered) {
    try {
      const result = await callSingleTranscriptMcpSlot(slot, rpcMethod, params);
      slot.callCount += 1;
      slot.lastError = null;
      slot.rateLimitedUntil = null;
      if (slot.source === 'env') {
        envCooldowns.set(slot.id, {
          callCount: slot.callCount,
          rateLimitedUntil: null,
          lastError: null,
        });
      }
      return { result, slotLabel: slot.label, poolSize: combined.length };
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : String(err);
      slot.lastError = msg;
      if (status === 401 || status === 402 || status === 429 || msg.toLowerCase().includes('limit')) {
        slot.rateLimitedUntil = Date.now() + COOLDOWN_MS;
        if (slot.source === 'env') {
          envCooldowns.set(slot.id, {
            callCount: slot.callCount,
            rateLimitedUntil: slot.rateLimitedUntil,
            lastError: msg,
          });
        }
        continue;
      }
      if (ordered.length > 1) continue;
      throw err;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('All connected TranscriptAPI accounts hit limits or failed.');
}

function extractMcpTextAndJson(rawResult: unknown): { text: string; jsonObj: Record<string, unknown> | null } {
  const resObj = rawResult as {
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
  };
  const text = (resObj?.content || [])
    .map((c) => c.text || '')
    .filter(Boolean)
    .join('\n')
    .trim();

  if (resObj?.structuredContent && typeof resObj.structuredContent === 'object') {
    return { text, jsonObj: resObj.structuredContent as Record<string, unknown> };
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') {
      return { text, jsonObj: parsed as Record<string, unknown> };
    }
  } catch {
    // Markdown text response
  }
  return { text, jsonObj: null };
}

function parseTranscriptMarkdownResponse(rawText: string, videoUrl: string): {
  title: string;
  creator: string;
  transcript: string;
} {
  const titleMatch = rawText.match(/^##\s*Title:\s*(.+)$/im);
  const authorMatch = rawText.match(/^##\s*Author:\s*(.+)$/im);
  const transcriptSplit = rawText.split(/^#\s*Transcript\s*$/im);
  const transcriptBody =
    transcriptSplit.length > 1 ? transcriptSplit.slice(1).join('\n').trim() : rawText;

  return {
    title: titleMatch?.[1]?.trim() || `YouTube Video (${videoUrl})`,
    creator: authorMatch?.[1]?.trim() || 'YouTube Creator',
    transcript: transcriptBody,
  };
}

interface TranscriptApiResponse {
  video_id?: string;
  language?: string;
  transcript?: string | Array<{ text?: string }>;
  length_seconds?: number | null;
  lengthText?: string | null;
  metadata?: {
    title?: string;
    author_name?: string;
    author_url?: string;
  };
}

interface TranscriptSearchResultItem {
  type?: string;
  videoId?: string;
  video_id?: string;
  title?: string;
  channel?: string;
  channelTitle?: string;
  channelHandle?: string;
  view_count?: string;
  viewCountText?: string | null;
  published?: string;
  publishedTimeText?: string;
  hasCaptions?: boolean;
}

let keyCursor = 0;

async function fetchWithTranscriptApiKeys<T>(pathAndQuery: string): Promise<T> {
  const keys = getConfiguredTranscriptApiKeys();
  if (keys.length === 0) {
    throw new Error('TRANSCRIPT_API_KEY is not configured in Settings > Secrets.');
  }

  const start = keyCursor % keys.length;
  const orderedKeys = [...keys.slice(start), ...keys.slice(0, start)];
  keyCursor = (keyCursor + 1) % keys.length;

  let lastErr: Error | null = null;
  for (const key of orderedKeys) {
    const res = await fetch(`${TRANSCRIPT_API_BASE}${pathAndQuery}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (res.ok) {
      return (await res.json()) as T;
    }

    const bodyText = await res.text();
    let detail = bodyText;
    try {
      const parsed = JSON.parse(bodyText) as {
        detail?: string | { message?: string };
        message?: string;
      };
      if (typeof parsed.detail === 'string') {
        detail = parsed.detail;
      } else if (parsed.detail && typeof parsed.detail === 'object' && parsed.detail.message) {
        detail = parsed.detail.message;
      } else if (parsed.message) {
        detail = parsed.message;
      }
    } catch {
      // keep raw
    }

    lastErr = new Error(`TranscriptAPI error (${res.status}): ${detail.slice(0, 260)}`);
    if (res.status === 401 || res.status === 402 || res.status === 429) {
      continue;
    }
    throw lastErr;
  }

  throw lastErr || new Error('TranscriptAPI request failed.');
}

export async function fetchTranscriptForYouTubeVideo(
  videoUrlOrId: string,
  extraMetrics?: { views?: number | null; publishedAt?: string; title?: string; creator?: string }
): Promise<NormalizedTokscriptItem> {
  const qp = new URLSearchParams({
    video_url: videoUrlOrId,
    format: 'text',
    include_timestamp: 'false',
    send_metadata: 'true',
  });
  const data = await fetchWithTranscriptApiKeys<TranscriptApiResponse>(
    `/youtube/transcript?${qp.toString()}`
  );

  const rawTranscript = Array.isArray(data.transcript)
    ? data.transcript.map((s) => s.text || '').join(' ').trim()
    : String(data.transcript || '').trim();

  const videoId = data.video_id || videoUrlOrId;
  const canonicalUrl = videoId.startsWith('http')
    ? videoId
    : `https://www.youtube.com/watch?v=${videoId}`;

  return {
    id: `yt_tr_${videoId}_${Date.now()}`,
    url: canonicalUrl,
    platform: 'YouTube',
    creator: data.metadata?.author_name || extraMetrics?.creator || 'YouTube Creator',
    title: data.metadata?.title || extraMetrics?.title || 'YouTube Transcript',
    transcript: rawTranscript,
    metrics: {
      views: extraMetrics?.views ?? null,
      likes: null,
      comments: null,
      shares: null,
      bookmarks: null,
      engagementRate: null,
    },
    publishedAt: extraMetrics?.publishedAt,
    slotLabel: 'YouTube TranscriptAPI',
  };
}

async function inspectViaTranscriptMcpOAuth(
  sessionId: string,
  queryOrUrls: string
): Promise<{
  items: NormalizedTokscriptItem[];
  slotLabel: string;
  poolSize: number;
  rawSummary: string;
}> {
  const input = queryOrUrls.trim();
  const urls = (input.match(/https?:\/\/[^\s]+/gi) || []).filter(isYouTubeUrl);

  if (urls.length > 0) {
    const settled = await Promise.allSettled(
      urls.slice(0, 5).map(async (u, idx): Promise<NormalizedTokscriptItem> => {
        const { result, slotLabel } = await callTranscriptMcpWithFailover(
          sessionId,
          'tools/call',
          {
            name: 'get_youtube_transcript',
            arguments: {
              video_url: u,
              format: 'text',
              include_timestamp: false,
              send_metadata: true,
            },
          }
        );
        const { text } = extractMcpTextAndJson(result);
        const parsed = parseTranscriptMarkdownResponse(text, u);
        return {
          id: `yt_mcp_${Date.now()}_${idx}`,
          url: u,
          platform: 'YouTube',
          creator: parsed.creator,
          title: parsed.title,
          transcript: parsed.transcript,
          metrics: {},
          slotLabel,
        };
      })
    );

    const items = settled
      .filter((r): r is PromiseFulfilledResult<NormalizedTokscriptItem> => r.status === 'fulfilled')
      .map((r) => r.value);
    if (items.length === 0) {
      const firstErr = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      throw firstErr?.reason instanceof Error
        ? firstErr.reason
        : new Error('TranscriptAPI MCP failed to pull YouTube transcripts.');
    }

    return {
      items,
      slotLabel: items[0].slotLabel || 'YouTube MCP OAuth',
      poolSize: listPublicTranscriptSlots(sessionId).length,
      rawSummary: items.map((i) => `${i.title}: ${i.transcript.slice(0, 200)}`).join('\n'),
    };
  }

  // @handle uses free RSS tool `get_channel_latest_videos`; topic search uses `search_youtube`
  const isHandle = input.startsWith('@');
  const toolName = isHandle ? 'get_channel_latest_videos' : 'search_youtube';
  const toolArgs = isHandle
    ? { channel: input }
    : { query: input.slice(0, 180), search_type: 'video', sort: 'views' };

  const { result, slotLabel, poolSize } = await callTranscriptMcpWithFailover(
    sessionId,
    'tools/call',
    { name: toolName, arguments: toolArgs }
  );

  const { text, jsonObj } = extractMcpTextAndJson(result);
  const rawResults = (
    (jsonObj?.results as TranscriptSearchResultItem[] | undefined) ||
    (jsonObj?.videos as TranscriptSearchResultItem[] | undefined) ||
    []
  ).slice(0, 4);

  const items: NormalizedTokscriptItem[] = [];
  for (let idx = 0; idx < rawResults.length; idx += 1) {
    const v = rawResults[idx];
    const vid = v.video_id || v.videoId;
    if (!vid) continue;
    const videoUrl = `https://www.youtube.com/watch?v=${vid}`;
    let transcript = '';
    try {
      const tr = await callTranscriptMcpWithFailover(sessionId, 'tools/call', {
        name: 'get_youtube_transcript',
        arguments: {
          video_url: vid,
          format: 'text',
          include_timestamp: false,
          send_metadata: true,
        },
      });
      const extracted = extractMcpTextAndJson(tr.result);
      transcript = parseTranscriptMarkdownResponse(extracted.text, videoUrl).transcript;
    } catch {
      transcript = '(Preview metadata loaded — click or connect paid transcript credits for full transcript.)';
    }

    items.push({
      id: `yt_mcp_${vid}_${idx}`,
      url: videoUrl,
      platform: 'YouTube',
      creator: v.channelHandle || v.channelTitle || v.channel || input,
      title: v.title || 'YouTube Video',
      transcript,
      metrics: {
        views: parseCompactViewCount(v.view_count ?? v.viewCountText),
        likes: null,
        comments: null,
        shares: null,
        bookmarks: null,
        engagementRate: null,
      },
      publishedAt: v.published || v.publishedTimeText,
      slotLabel,
    });
  }

  if (items.length === 0 && text) {
    items.push({
      id: `yt_mcp_raw_${Date.now()}`,
      url: '',
      platform: 'YouTube',
      creator: input,
      title: `${toolName} Result`,
      transcript: text,
      metrics: {},
      slotLabel,
    });
  }

  return {
    items,
    slotLabel,
    poolSize,
    rawSummary: items.map((i) => `${i.title}: ${i.transcript.slice(0, 200)}`).join('\n'),
  };
}

export async function inspectViaTranscriptApi(queryOrUrls: string): Promise<{
  items: NormalizedTokscriptItem[];
  slotLabel: string;
  poolSize: number;
  rawSummary: string;
}> {
  const input = queryOrUrls.trim();
  const urls = (input.match(/https?:\/\/[^\s]+/gi) || []).filter(isYouTubeUrl);

  if (urls.length > 0) {
    const settled = await Promise.allSettled(
      urls.slice(0, 6).map((u) => fetchTranscriptForYouTubeVideo(u))
    );
    const items = settled
      .filter((r): r is PromiseFulfilledResult<NormalizedTokscriptItem> => r.status === 'fulfilled')
      .map((r) => r.value);

    if (items.length === 0) {
      const firstErr = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      throw firstErr?.reason instanceof Error
        ? firstErr.reason
        : new Error('Could not pull YouTube transcripts via TranscriptAPI.');
    }

    return {
      items,
      slotLabel: 'YouTube TranscriptAPI (.env Key)',
      poolSize: getTranscriptApiKeyCount(),
      rawSummary: items.map((i) => `${i.title}: ${i.transcript.slice(0, 220)}`).join('\n'),
    };
  }

  const isHandle = input.startsWith('@');
  let searchItems: TranscriptSearchResultItem[] = [];

  if (isHandle) {
    const qp = new URLSearchParams({
      channel: input,
      tab: 'videos',
      sort: 'popular',
    });
    const channelRes = await fetchWithTranscriptApiKeys<{ results?: TranscriptSearchResultItem[] }>(
      `/youtube/channel/videos?${qp.toString()}`
    );
    searchItems = (channelRes.results || []).filter((r) => Boolean(r.videoId || r.video_id));
  } else {
    const qp = new URLSearchParams({
      q: input.slice(0, 180),
      type: 'video',
      sort: 'views',
    });
    const searchRes = await fetchWithTranscriptApiKeys<{ results?: TranscriptSearchResultItem[] }>(
      `/youtube/search?${qp.toString()}`
    );
    searchItems = (searchRes.results || []).filter(
      (r) => Boolean(r.videoId || r.video_id) && r.hasCaptions !== false
    );
  }

  const topVideos = searchItems.slice(0, 4);
  if (topVideos.length === 0) {
    return {
      items: [],
      slotLabel: 'YouTube TranscriptAPI (.env Key)',
      poolSize: getTranscriptApiKeyCount(),
      rawSummary: 'No captioned YouTube videos found for that query.',
    };
  }

  const settled = await Promise.allSettled(
    topVideos.map((v) =>
      fetchTranscriptForYouTubeVideo((v.videoId || v.video_id)!, {
        views: parseCompactViewCount(v.viewCountText ?? v.view_count),
        publishedAt: v.publishedTimeText || v.published,
        title: v.title,
        creator: v.channelHandle || v.channelTitle || v.channel || input,
      })
    )
  );

  const items: NormalizedTokscriptItem[] = [];
  topVideos.forEach((v, idx) => {
    const vid = (v.videoId || v.video_id)!;
    const res = settled[idx];
    if (res.status === 'fulfilled') {
      items.push(res.value);
    } else if (vid) {
      items.push({
        id: `yt_meta_${vid}_${idx}`,
        url: `https://www.youtube.com/watch?v=${vid}`,
        platform: 'YouTube',
        creator: v.channelHandle || v.channelTitle || v.channel || input,
        title: v.title || 'YouTube Video',
        transcript: '(Transcript unavailable or disabled for this video.)',
        metrics: {
          views: parseCompactViewCount(v.viewCountText ?? v.view_count),
          likes: null,
          comments: null,
          shares: null,
          bookmarks: null,
          engagementRate: null,
        },
        publishedAt: v.publishedTimeText || v.published,
        slotLabel: 'YouTube TranscriptAPI',
      });
    }
  });

  return {
    items,
    slotLabel: 'YouTube TranscriptAPI (.env Key)',
    poolSize: getTranscriptApiKeyCount(),
    rawSummary: items.map((i) => `${i.title}: ${i.transcript.slice(0, 200)}`).join('\n'),
  };
}

export async function inspectViaTranscriptService(params: {
  sessionId: string;
  queryOrUrls: string;
}): Promise<{
  items: NormalizedTokscriptItem[];
  slotLabel: string;
  poolSize: number;
  rawSummary: string;
}> {
  const pool = getOrCreatePool(params.sessionId);
  if (pool.slots.length > 0) {
    return inspectViaTranscriptMcpOAuth(params.sessionId, params.queryOrUrls);
  }
  if (isTranscriptApiConfigured()) {
    return inspectViaTranscriptApi(params.queryOrUrls);
  }
  return inspectViaTranscriptMcpOAuth(params.sessionId, params.queryOrUrls);
}
