import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { Request, Response } from 'express';

export const TOKSCRIPT_MCP_URL = 'https://api.tokscript.com/mcp';
export const TOKSCRIPT_REGISTER_URL = 'https://api.tokscript.com/api/connector/oauth/register';
export const TOKSCRIPT_AUTHORIZE_URL = 'https://api.tokscript.com/api/connector/oauth/authorize';
export const TOKSCRIPT_TOKEN_URL = 'https://api.tokscript.com/api/connector/oauth/token';

export const MCP_SESSION_COOKIE = 'gali_mcp_session';
export const TOKSCRIPT_STATE_COOKIE = 'tokscript_oauth_nonce';

const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_PENDING_STATES = 500;
const MAX_SESSIONS = 2000;
const MAX_SLOTS_PER_SESSION = 15;
const COOLDOWN_MS = 15 * 60 * 1000;

export interface TokscriptInternalSlot {
  id: string;
  label: string;
  source: 'oauth' | 'env';
  accessToken: string;
  refreshToken?: string;
  clientId?: string;
  expiresAt?: number;
  connectedAt: string;
  callCount: number;
  rateLimitedUntil: number | null;
  lastError: string | null;
}

export interface PublicTokscriptSlot {
  id: string;
  label: string;
  source: 'oauth' | 'env';
  status: 'ready' | 'cooldown' | 'expired';
  callCount: number;
  connectedAt: string;
  lastError: string | null;
  rateLimitedUntil: number | null;
}

interface PendingOAuthState {
  nonceHash: string;
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  label: string;
  sessionId: string;
  expiresAt: number;
}

interface SessionPoolRecord {
  slots: TokscriptInternalSlot[];
  roundRobinCursor: number;
  expiresAt: number;
}

export interface InboundWebhookRecord {
  id: string;
  receivedAt: string;
  source: string;
  headline: string;
  url: string;
  notes: string;
  payloadPreview: string;
}

export interface NormalizedTokscriptItem {
  id: string;
  url: string;
  platform: string;
  creator: string;
  title: string;
  caption?: string;
  transcript: string;
  metrics: {
    views?: number | null;
    likes?: number | null;
    comments?: number | null;
    shares?: number | null;
    bookmarks?: number | null;
    engagementRate?: string | null;
  };
  publishedAt?: string;
  slotLabel?: string;
}

const globalMcpStore = globalThis as typeof globalThis & {
  __tokscriptPendingStates?: Map<string, PendingOAuthState>;
  __tokscriptSessionPools?: Map<string, SessionPoolRecord>;
  __tokscriptClientsByRedirect?: Map<string, string>;
  __tokscriptEnvCooldowns?: Map<string, { callCount: number; rateLimitedUntil: number | null; lastError: string | null }>;
  __galiInboundWebhooks?: InboundWebhookRecord[];
};

const pendingStates = (globalMcpStore.__tokscriptPendingStates ??= new Map());
const sessionPools = (globalMcpStore.__tokscriptSessionPools ??= new Map());
const clientsByRedirect = (globalMcpStore.__tokscriptClientsByRedirect ??= new Map());
const envSlotRuntime = (globalMcpStore.__tokscriptEnvCooldowns ??= new Map());
const inboundWebhooks = (globalMcpStore.__galiInboundWebhooks ??= []);

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || process.env['URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(req: Request): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;

  for (const envKey of ['URL', 'DEPLOY_PRIME_URL', 'DEPLOY_URL'] as const) {
    const val = process.env[envKey];
    if (val) {
      try {
        if (originHeader === new URL(val).origin) return true;
      } catch {
        // ignore invalid env URL
      }
    }
  }

  try {
    const parsedOrigin = new URL(originHeader);
    if (parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:') {
      const rawHost =
        (typeof req.headers['x-forwarded-host'] === 'string'
          ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
          : undefined) || req.get('host');
      if (rawHost && parsedOrigin.host === rawHost) {
        return true;
      }
    }
  } catch {
    return false;
  }

  if (
    process.env.NODE_ENV !== 'production' &&
    (originHeader === 'http://localhost:3000' || originHeader === 'http://127.0.0.1:3000')
  ) {
    return true;
  }
  return false;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const key = pair.slice(0, eq).trim();
    const val = pair.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function shouldUseSecureCookies(req: Request): boolean {
  return Boolean(req.secure || getAppUrl().startsWith('https://'));
}

export function getOrCreateSessionId(req: Request, res: Response): string {
  const cookies = parseCookies(req.headers.cookie);
  const existing = cookies[MCP_SESSION_COOKIE];
  if (existing && /^[a-f0-9]{32,128}$/i.test(existing)) {
    return existing;
  }
  const fresh = crypto.randomBytes(32).toString('hex');
  const secure = shouldUseSecureCookies(req);
  res.cookie(MCP_SESSION_COOKIE, fresh, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
  return fresh;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function getOrCreateSessionRecord(sessionId: string): SessionPoolRecord {
  const now = Date.now();
  for (const [k, rec] of sessionPools.entries()) {
    if (rec.expiresAt <= now) sessionPools.delete(k);
  }
  while (sessionPools.size >= MAX_SESSIONS) {
    const oldest = sessionPools.keys().next().value;
    if (!oldest) break;
    sessionPools.delete(oldest);
  }

  let rec = sessionPools.get(sessionId);
  if (!rec) {
    rec = { slots: [], roundRobinCursor: 0, expiresAt: now + SESSION_TTL_MS };
    sessionPools.set(sessionId, rec);
  } else {
    rec.expiresAt = now + SESSION_TTL_MS;
  }
  return rec;
}

function getEnvTokenSlots(): TokscriptInternalSlot[] {
  const raw = process.env['TOKSCRIPT_TOKENS'] || '';
  const tokens = raw
    .split(/[\n,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  return tokens.map((token, idx) => {
    const slotId = `env_tok_${idx + 1}`;
    const rt = envSlotRuntime.get(slotId) || {
      callCount: 0,
      rateLimitedUntil: null,
      lastError: null,
    };
    return {
      id: slotId,
      label: `Server Token #${idx + 1} (.env)`,
      source: 'env' as const,
      accessToken: token,
      connectedAt: 'Configured on Server',
      callCount: rt.callCount,
      rateLimitedUntil: rt.rateLimitedUntil,
      lastError: rt.lastError,
    };
  });
}

export function getEnvTokscriptSlotCount(): number {
  const raw = process.env['TOKSCRIPT_TOKENS'] || '';
  return raw
    .split(/[\n,;]+/)
    .map((t) => t.trim())
    .filter(Boolean).length;
}

export function listPublicSlots(sessionId: string): PublicTokscriptSlot[] {
  const now = Date.now();
  const rec = getOrCreateSessionRecord(sessionId);
  const all = [...rec.slots, ...getEnvTokenSlots()];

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

export function removeSessionSlot(sessionId: string, slotId: string): boolean {
  const rec = getOrCreateSessionRecord(sessionId);
  const before = rec.slots.length;
  rec.slots = rec.slots.filter((s) => s.id !== slotId);
  return rec.slots.length !== before;
}

async function ensureDynamicOAuthClient(redirectUri: string): Promise<string> {
  const cached = clientsByRedirect.get(redirectUri);
  if (cached) return cached;

  const regRes = await fetch(TOKSCRIPT_REGISTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Gali News Studio',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: 'mcp:access',
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!regRes.ok) {
    const errBody = await regRes.text();
    let detail = errBody;
    try {
      const parsed = JSON.parse(errBody) as { error_description?: string; error?: string };
      detail = parsed.error_description || parsed.error || errBody;
    } catch {
      // keep raw
    }
    if (errBody.includes('invalid_redirect_uri')) {
      throw new Error(
        `TokScript Browser OAuth only allows http://localhost callbacks (for local/GitHub self-hosting) or claude.ai/chatgpt.com. To use TokScript MCP on this hosted preview URL, add your TokScript Bearer token(s) to TOKSCRIPT_TOKENS in Settings > Secrets, or run locally on http://localhost:3000. (${detail})`
      );
    }
    throw new Error(`TokScript OAuth client registration failed (${regRes.status}): ${detail}`);
  }

  const regJson = (await regRes.json()) as { client_id?: string };
  if (!regJson.client_id) {
    throw new Error('TokScript OAuth registration did not return a client_id.');
  }

  clientsByRedirect.set(redirectUri, regJson.client_id);
  return regJson.client_id;
}

export async function createTokscriptAuthUrl(params: {
  sessionId: string;
  label?: string;
  req: Request;
  res: Response;
}): Promise<{ url: string; redirectUri: string }> {
  const redirectUri = `${getAppUrl()}/api/tokscript/oauth/callback`;
  const clientId = await ensureDynamicOAuthClient(redirectUri);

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

  const rec = getOrCreateSessionRecord(params.sessionId);
  const slotLabel =
    params.label?.trim() || `TokScript Account #${rec.slots.length + 1}`;

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    clientId,
    redirectUri,
    label: slotLabel,
    sessionId: params.sessionId,
    expiresAt: now + STATE_TTL_MS,
  });

  const secure = shouldUseSecureCookies(params.req);
  params.res.cookie(TOKSCRIPT_STATE_COOKIE, nonce, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    maxAge: 600 * 1000,
    path: '/api/tokscript/oauth/callback',
  });

  const authUrl = new URL(TOKSCRIPT_AUTHORIZE_URL);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'mcp:access');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  return { url: authUrl.toString(), redirectUri };
}

export function renderTokscriptCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'TOKSCRIPT_OAUTH_SUCCESS' }
    : { type: 'TOKSCRIPT_OAUTH_ERROR', error: errorMessage || 'TokScript connection failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'TokScript account connected! This window will close automatically.'
    : 'TokScript authentication failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>TokScript OAuth</title></head>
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

export async function completeTokscriptOAuthCallback(params: {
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
  const cookieNonce = cookies[TOKSCRIPT_STATE_COOKIE];

  const secure = shouldUseSecureCookies(params.req);
  params.res.clearCookie(TOKSCRIPT_STATE_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/api/tokscript/oauth/callback',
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
    const tokenRes = await fetch(TOKSCRIPT_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: params.code,
        redirect_uri: pending.redirectUri,
        client_id: pending.clientId,
        code_verifier: pending.codeVerifier,
      }).toString(),
      signal: AbortSignal.timeout(12000),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      return { ok: false, error: `TokScript token exchange failed (${tokenRes.status}): ${errText}` };
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };

    if (!tokenJson.access_token) {
      return { ok: false, error: 'TokScript did not return an access token.' };
    }

    const rec = getOrCreateSessionRecord(pending.sessionId);
    const newSlot: TokscriptInternalSlot = {
      id: `tok_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      label: pending.label,
      source: 'oauth',
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token,
      clientId: pending.clientId,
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

    rec.slots = [newSlot, ...rec.slots].slice(0, MAX_SLOTS_PER_SESSION);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'TokScript token exchange error.',
    };
  }
}

async function refreshTokscriptSlotToken(slot: TokscriptInternalSlot): Promise<boolean> {
  if (!slot.refreshToken || !slot.clientId) return false;
  try {
    const res = await fetch(TOKSCRIPT_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: slot.refreshToken,
        client_id: slot.clientId,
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

async function sendMcpRpc(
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

  const res = await fetch(TOKSCRIPT_MCP_URL, {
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

  if (res.status === 401) {
    throw Object.assign(new Error('TokScript account token unauthorized or expired (401).'), {
      status: 401,
    });
  }
  if (res.status === 429) {
    throw Object.assign(new Error('TokScript account rate limit reached (429).'), {
      status: 429,
    });
  }
  if (!res.ok) {
    const txt = await res.text();
    throw Object.assign(new Error(`TokScript MCP HTTP ${res.status}: ${txt.slice(0, 260)}`), {
      status: res.status,
    });
  }

  const nextSessionHeader = res.headers.get('mcp-session-id') || mcpSessionId;
  const body = (await parseMcpResponseBody(res)) as {
    result?: unknown;
    error?: { code?: number; message?: string };
  };

  if (body?.error) {
    const msg = body.error.message || 'TokScript MCP returned an error.';
    const lower = msg.toLowerCase();
    const isQuota =
      lower.includes('limit') ||
      lower.includes('quota') ||
      lower.includes('429') ||
      lower.includes('credit');
    throw Object.assign(new Error(msg), { status: isQuota ? 429 : 400 });
  }

  return { result: body?.result ?? body, mcpSessionId: nextSessionHeader };
}

async function callSingleTokscriptSlot(
  slot: TokscriptInternalSlot,
  rpcMethod: 'tools/list' | 'tools/call',
  params: Record<string, unknown>
): Promise<unknown> {
  if (slot.expiresAt && slot.expiresAt <= Date.now() && slot.refreshToken) {
    await refreshTokscriptSlotToken(slot);
  }

  const runWithToken = async (token: string) => {
    const init = await sendMcpRpc(token, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'gali-news-studio', version: '1.0.0' },
    });

    // Notify initialized cleanly (ignore non-fatal errors)
    await fetch(TOKSCRIPT_MCP_URL, {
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

    const callRes = await sendMcpRpc(token, rpcMethod, params, init.mcpSessionId);
    return callRes.result;
  };

  try {
    return await runWithToken(slot.accessToken);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 401 && (await refreshTokscriptSlotToken(slot))) {
      return await runWithToken(slot.accessToken);
    }
    throw err;
  }
}

export async function callTokscriptWithFailover(
  sessionId: string,
  rpcMethod: 'tools/list' | 'tools/call',
  params: Record<string, unknown>
): Promise<{ result: unknown; slotLabel: string; poolSize: number }> {
  const now = Date.now();
  const rec = getOrCreateSessionRecord(sessionId);
  const combined = [...rec.slots, ...getEnvTokenSlots()];

  if (combined.length === 0) {
    throw new Error(
      'No TokScript MCP accounts connected yet. Connect one or more accounts on the Connections & MCP page (or add TOKSCRIPT_TOKENS in Secrets).'
    );
  }

  const readySlots = combined.filter(
    (s) => !(s.rateLimitedUntil && s.rateLimitedUntil > now)
  );
  const candidates = readySlots.length > 0 ? readySlots : combined;

  // Rotate starting offset across pool so requests distribute evenly across accounts
  const startIdx = rec.roundRobinCursor % candidates.length;
  const ordered = [
    ...candidates.slice(startIdx),
    ...candidates.slice(0, startIdx),
  ];
  rec.roundRobinCursor = (rec.roundRobinCursor + 1) % candidates.length;

  let lastErr: unknown;
  for (const slot of ordered) {
    try {
      const result = await callSingleTokscriptSlot(slot, rpcMethod, params);
      slot.callCount += 1;
      slot.lastError = null;
      slot.rateLimitedUntil = null;
      if (slot.source === 'env') {
        envSlotRuntime.set(slot.id, {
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

      if (status === 429 || status === 401 || msg.toLowerCase().includes('limit')) {
        slot.rateLimitedUntil = Date.now() + COOLDOWN_MS;
        if (slot.source === 'env') {
          envSlotRuntime.set(slot.id, {
            callCount: slot.callCount,
            rateLimitedUntil: slot.rateLimitedUntil,
            lastError: msg,
          });
        }
        // Continue to next TokScript account slot in pool!
        continue;
      }

      // On transient non-tool error, also allow failover if another slot exists
      if (ordered.length > 1) continue;
      throw err;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('All connected TokScript MCP accounts hit limits or failed.');
}

function extractTextAndJsonFromMcpResult(rawResult: unknown): {
  parsedItems: Array<Record<string, unknown>>;
  rawText: string;
} {
  const resObj = rawResult as {
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
  };
  const textParts = (resObj?.content || [])
    .map((c) => c.text || '')
    .filter(Boolean);
  const rawText = textParts.join('\n').trim();

  const parsedItems: Array<Record<string, unknown>> = [];
  const tryPush = (val: unknown) => {
    if (!val || typeof val !== 'object') return;
    if (Array.isArray(val)) {
      for (const entry of val) {
        if (entry && typeof entry === 'object') {
          parsedItems.push(entry as Record<string, unknown>);
        }
      }
      return;
    }
    const obj = val as Record<string, unknown>;
    const listCandidate =
      obj.videos || obj.items || obj.results || obj.transcripts || obj.data || obj.posts || obj.reels;
    if (Array.isArray(listCandidate)) {
      for (const entry of listCandidate) {
        if (entry && typeof entry === 'object') {
          parsedItems.push(entry as Record<string, unknown>);
        }
      }
    } else {
      parsedItems.push(obj);
    }
  };

  if (resObj?.structuredContent) {
    tryPush(resObj.structuredContent);
  }
  for (const part of textParts) {
    try {
      tryPush(JSON.parse(part));
    } catch {
      // plain text transcript
    }
  }

  return { parsedItems, rawText };
}

function toNumOrNull(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/,/g, '').trim();
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function normalizeRecordToTokscriptItem(
  rec: Record<string, unknown>,
  fallbackUrl: string,
  fallbackPlatform: string,
  fallbackCreator: string,
  slotLabel: string,
  idx: number
): NormalizedTokscriptItem {
  const stats = (rec.stats || rec.statistics || rec.metrics || rec.engagement || rec) as Record<
    string,
    unknown
  >;
  const views = toNumOrNull(stats.views ?? stats.playCount ?? stats.view_count ?? rec.views);
  const likes = toNumOrNull(stats.likes ?? stats.diggCount ?? stats.like_count ?? rec.likes);
  const comments = toNumOrNull(
    stats.comments ?? stats.commentCount ?? stats.comment_count ?? rec.comments
  );
  const shares = toNumOrNull(stats.shares ?? stats.shareCount ?? stats.share_count ?? rec.shares);
  const bookmarks = toNumOrNull(
    stats.bookmarks ?? stats.collectCount ?? stats.saves ?? stats.bookmark_count ?? rec.bookmarks
  );

  let engagementRate: string | null = null;
  if (views && views > 0 && (likes !== null || comments !== null || shares !== null)) {
    const total = (likes || 0) + (comments || 0) + (shares || 0) + (bookmarks || 0);
    engagementRate = `${((total / views) * 100).toFixed(1)}%`;
  }

  const authorObj = rec.author as Record<string, unknown> | undefined;
  const creator =
    String(
      rec.creator ||
        rec.authorName ||
        rec.username ||
        authorObj?.uniqueId ||
        authorObj?.nickname ||
        fallbackCreator ||
        'Creator'
    );

  const transcript = String(
    rec.transcript || rec.text || rec.captions || rec.spokenText || ''
  ).trim();

  return {
    id: `tok_item_${Date.now()}_${idx}`,
    url: String(rec.url || rec.videoUrl || rec.shareUrl || fallbackUrl),
    platform: String(rec.platform || fallbackPlatform),
    creator,
    title: String(rec.title || rec.desc || rec.description || rec.caption || 'Video Transcript').slice(
      0,
      140
    ),
    caption: String(rec.description || rec.caption || rec.desc || ''),
    transcript,
    metrics: { views, likes, comments, shares, bookmarks, engagementRate },
    publishedAt: rec.publishedAt
      ? String(rec.publishedAt)
      : rec.createTime
        ? String(rec.createTime)
        : undefined,
    slotLabel,
  };
}

export async function inspectViaTokscriptMcp(params: {
  sessionId: string;
  queryOrUrls: string;
  platformHint?: 'auto' | 'tiktok' | 'instagram' | 'youtube';
}): Promise<{
  items: NormalizedTokscriptItem[];
  slotLabel: string;
  poolSize: number;
  rawSummary: string;
}> {
  const input = params.queryOrUrls.trim();
  const urls = input.match(/https?:\/\/[^\s]+/gi) || [];

  let toolName = 'get_tiktok_transcript';
  let args: Record<string, unknown> = {};
  let platformLabel = 'TikTok';

  if (urls.length > 1) {
    toolName = 'get_bulk_transcripts';
    args = { urls: urls.slice(0, 50) };
    platformLabel = 'Multi-Platform';
  } else if (urls.length === 1) {
    const u = urls[0];
    const lower = u.toLowerCase();
    if (lower.includes('tiktok.com') && (lower.includes('/collection/') || lower.includes('/playlist/'))) {
      toolName = 'get_tiktok_collection';
      args = { url: u };
      platformLabel = 'TikTok';
    } else if (lower.includes('instagram.com')) {
      toolName = 'get_instagram_transcript';
      args = { url: u };
      platformLabel = 'Instagram';
    } else if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
      toolName = 'get_youtube_transcript';
      args = { url: u };
      platformLabel = 'YouTube';
    } else {
      toolName = 'get_tiktok_transcript';
      args = { url: u };
      platformLabel = 'TikTok';
    }
  } else {
    const cleanHandle = input.replace(/^@/, '').trim();
    if (params.platformHint === 'instagram') {
      toolName = 'get_instagram_user_reels';
      args = { username: cleanHandle };
      platformLabel = 'Instagram';
    } else if (params.platformHint === 'youtube') {
      toolName = 'get_youtube_user_shorts';
      args = { channel: cleanHandle, username: cleanHandle };
      platformLabel = 'YouTube';
    } else {
      toolName = 'get_tiktok_user_videos';
      args = { username: cleanHandle };
      platformLabel = 'TikTok';
    }
  }

  const { result, slotLabel, poolSize } = await callTokscriptWithFailover(
    params.sessionId,
    'tools/call',
    { name: toolName, arguments: args }
  );

  const { parsedItems, rawText } = extractTextAndJsonFromMcpResult(result);
  const items: NormalizedTokscriptItem[] =
    parsedItems.length > 0
      ? parsedItems.slice(0, 20).map((rec, idx) =>
          normalizeRecordToTokscriptItem(
            rec,
            urls[idx] || urls[0] || '',
            platformLabel,
            urls.length === 0 ? input : 'Creator',
            slotLabel,
            idx
          )
        )
      : rawText
        ? [
            {
              id: `tok_item_${Date.now()}_0`,
              url: urls[0] || '',
              platform: platformLabel,
              creator: urls.length === 0 ? input : 'Creator',
              title: `${toolName} Result`,
              transcript: rawText,
              metrics: {},
              slotLabel,
            },
          ]
        : [];

  return { items, slotLabel, poolSize, rawSummary: rawText.slice(0, 1200) };
}

export function addInboundWebhookItem(item: Omit<InboundWebhookRecord, 'id' | 'receivedAt'>): InboundWebhookRecord {
  const full: InboundWebhookRecord = {
    id: `wh_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    receivedAt: new Date().toISOString(),
    ...item,
  };
  inboundWebhooks.unshift(full);
  if (inboundWebhooks.length > 40) inboundWebhooks.length = 40;
  return full;
}

export function listInboundWebhookItems(): InboundWebhookRecord[] {
  return [...inboundWebhooks];
}

export function deleteInboundWebhookItem(id: string): void {
  const idx = inboundWebhooks.findIndex((i) => i.id === id);
  if (idx !== -1) inboundWebhooks.splice(idx, 1);
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (!net.isIP(ip)) return true;
  if (ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) {
    return true;
  }
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (net.isIPv4(v4)) {
    const parts = v4.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export async function assertSafeOutboundWebhookUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Enter a valid https:// webhook URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Outgoing webhooks must use https://.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Private or local webhook hosts are blocked.');
  }
  if (net.isIP(host) && isPrivateOrBlockedIp(host)) {
    throw new Error('Private IP webhook destinations are blocked.');
  }
  const records = await dns.lookup(host, { all: true });
  if (records.length === 0 || records.some((r) => isPrivateOrBlockedIp(r.address))) {
    throw new Error('Webhook destination resolved to a blocked private address.');
  }
  return parsed;
}
