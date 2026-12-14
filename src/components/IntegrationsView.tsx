import { useState } from 'react';
import {
  ArrowUpRight,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  Heart,
  Link2,
  Loader2,
  MessageCircle,
  Plug,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  Webhook,
  Wrench,
} from 'lucide-react';
import type {
  InboundWebhookItem,
  ProviderAvailability,
  TokscriptAccountSlot,
  TokscriptInspectItem,
  TokscriptMcpTool,
} from '../types/studio';

interface IntegrationsViewProps {
  providerAvailability: ProviderAvailability;
  tokscriptAccounts: TokscriptAccountSlot[];
  tokscriptTools: TokscriptMcpTool[];
  tokscriptItems: TokscriptInspectItem[];
  tokscriptMetaNote: string | null;
  isConnectingTokscript: boolean;
  isLoadingTools: boolean;
  isInspectingTokscript: boolean;
  tokscriptError: string | null;
  onConnectTokscriptOAuth: (label: string) => Promise<void>;
  onDisconnectTokscriptSlot: (slotId: string) => Promise<void>;
  onDiscoverTokscriptTools: () => Promise<void>;
  onInspectTokscript: (params: {
    queryOrUrls: string;
    platformHint: 'auto' | 'tiktok' | 'instagram' | 'youtube';
  }) => Promise<void>;
  onSendTokscriptToStudio: (item: TokscriptInspectItem) => void;
  onSendTokscriptToBrain: (item: TokscriptInspectItem) => void;
  inboundWebhooks: InboundWebhookItem[];
  outboundWebhookUrl: string;
  onChangeOutboundWebhookUrl: (url: string) => void;
  onRefreshWebhooks: () => Promise<void>;
  onSendTestInboundWebhook: () => Promise<void>;
  onDeleteInboundWebhook: (id: string) => Promise<void>;
  onTestOutboundWebhook: () => Promise<void>;
  onLoadWebhookIntoStudio: (item: InboundWebhookItem) => void;
  webhookStatusMsg: string | null;
  webhookError: string | null;
  onPingSupabase: () => Promise<void>;
  isPingingSupabase: boolean;
  supabaseStatusMsg: string | null;
  supabaseError: string | null;
  onSyncWorkspaceToSupabase: () => Promise<void>;
  onDownloadSupabaseSql: () => void;
  onExportWorkspaceJson: () => void;
  onImportWorkspaceJson: (file: File) => Promise<void>;
  workspaceCounts: {
    scripts: number;
    stories: number;
    memories: number;
    videos: number;
    tones: number;
  };
}

const ENV_TEMPLATE = `# Required Core AI Engine
GEMINI_API_KEY="your_gemini_api_key"
APP_URL="http://localhost:3000"

# Multi-Provider Models (add whichever keys you want active)
OPENROUTER_API_KEY=""
OPENAI_API_KEY=""
ANTHROPIC_API_KEY=""
GROQ_API_KEY=""

# TokScript MCP Multi-Account Pool (optional comma-separated Bearer tokens)
TOKSCRIPT_TOKENS=""

# Incoming Webhook Secret (optional header x-webhook-secret)
WEBHOOK_SECRET=""

# Supabase Cloud DB + Daily Keep-Alive (optional — run supabase/schema.sql first)
SUPABASE_URL=""
SUPABASE_SERVICE_ROLE_KEY=""

# YouTube TranscriptAPI (youtubetotranscript.com / transcriptapi.com)
TRANSCRIPT_API_KEY=""`;

function formatCompactCount(val?: number | null): string {
  if (val === undefined || val === null) return '—';
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return String(val);
}

function safeExternalHref(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function IntegrationsView({
  providerAvailability,
  tokscriptAccounts,
  tokscriptTools,
  tokscriptItems,
  tokscriptMetaNote,
  isConnectingTokscript,
  isLoadingTools,
  isInspectingTokscript,
  tokscriptError,
  onConnectTokscriptOAuth,
  onDisconnectTokscriptSlot,
  onDiscoverTokscriptTools,
  onInspectTokscript,
  onSendTokscriptToStudio,
  onSendTokscriptToBrain,
  inboundWebhooks,
  outboundWebhookUrl,
  onChangeOutboundWebhookUrl,
  onRefreshWebhooks,
  onSendTestInboundWebhook,
  onDeleteInboundWebhook,
  onTestOutboundWebhook,
  onLoadWebhookIntoStudio,
  webhookStatusMsg,
  webhookError,
  onPingSupabase,
  isPingingSupabase,
  supabaseStatusMsg,
  supabaseError,
  onSyncWorkspaceToSupabase,
  onDownloadSupabaseSql,
  onExportWorkspaceJson,
  onImportWorkspaceJson,
  workspaceCounts,
}: IntegrationsViewProps) {
  const [accountLabel, setAccountLabel] = useState('');
  const [inspectInput, setInspectInput] = useState('');
  const [platformHint, setPlatformHint] = useState<'auto' | 'tiktok' | 'instagram' | 'youtube'>(
    'auto'
  );
  const [copiedEnv, setCopiedEnv] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);

  const inboundEndpointUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/inbound`
      : '/api/webhooks/inbound';

  const readySlotsCount = tokscriptAccounts.filter((s) => s.status === 'ready').length;

  const copyEnvTemplate = () => {
    navigator.clipboard.writeText(ENV_TEMPLATE).catch(() => {});
    setCopiedEnv(true);
    window.setTimeout(() => setCopiedEnv(false), 1800);
  };

  const copyInboundUrl = () => {
    navigator.clipboard.writeText(inboundEndpointUrl).catch(() => {});
    setCopiedWebhookUrl(true);
    window.setTimeout(() => setCopiedWebhookUrl(false), 1800);
  };

  const handleInspectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectInput.trim()) return;
    await onInspectTokscript({
      queryOrUrls: inspectInput.trim(),
      platformHint,
    });
  };

  const providerCards = [
    {
      name: 'Google Gemini',
      envVar: 'GEMINI_API_KEY',
      active: providerAvailability.hasGemini,
      note: 'Gemini Primary & Flash Lite + Google Search grounding & TTS',
    },
    {
      name: 'OpenRouter Multi-Model',
      envVar: 'OPENROUTER_API_KEY',
      active: providerAvailability.hasOpenRouter,
      note: 'DeepSeek, Llama 3.3, Perplexity Sonar, Claude & custom slugs',
    },
    {
      name: 'OpenAI Direct',
      envVar: 'OPENAI_API_KEY',
      active: providerAvailability.hasOpenAI,
      note: 'Enables GPT-4o Mini in Studio, Story Scout & Creator Brain',
    },
    {
      name: 'Anthropic Claude',
      envVar: 'ANTHROPIC_API_KEY',
      active: providerAvailability.hasAnthropic,
      note: 'Enables Claude Sonnet directly in model selectors',
    },
    {
      name: 'Groq Fast Inference',
      envVar: 'GROQ_API_KEY',
      active: providerAvailability.hasGroq,
      note: 'Enables ultra-fast Llama 3.3 70B on Groq',
    },
    {
      name: 'TokScript MCP Pool',
      envVar: 'TOKSCRIPT_TOKENS / OAuth',
      active: tokscriptAccounts.length > 0,
      note: `${tokscriptAccounts.length} account slot(s) configured (${readySlotsCount} ready)`,
    },
    {
      name: 'Supabase Cloud DB',
      envVar: 'SUPABASE_URL + SERVICE_ROLE_KEY',
      active: Boolean(providerAvailability.hasSupabase),
      note: 'Syncs saved scripts, stories & Brain memories + daily keep-alive cron',
    },
    {
      name: 'YouTube TranscriptAPI',
      envVar: 'TRANSCRIPT_API_KEY',
      active: Boolean(providerAvailability.hasTranscriptApi),
      note: 'Live YouTube transcripts, channel uploads & views via youtubetotranscript.com',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-2">
        <div className="flex items-center gap-2 text-xs font-mono text-amber-400">
          <Plug className="w-4 h-4" />
          <span>MCP POOL · BROWSER OAUTH · WEBHOOKS · GITHUB .ENV SETUP</span>
        </div>
        <h1 className="text-xl font-display font-semibold text-zinc-100">
          Connections, TokScript MCP &amp; Webhooks
        </h1>
        <p className="text-sm text-zinc-400 max-w-3xl leading-relaxed">
          Connect multiple TokScript MCP accounts to rotate around per-account rate limits when
          pulling transcripts, views, likes, comments, and shares, wire incoming/outgoing webhooks,
          and manage your server-side AI provider keys safely before pushing to GitHub.
        </p>
      </section>

      {/* Section 1: TokScript MCP Multi-Account Pool & Engagement Search */}
      <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-display font-semibold text-zinc-100">
                TokScript MCP Multi-Account Pool
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/35">
                {readySlotsCount}/{tokscriptAccounts.length} Ready
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              Endpoint: <span className="font-mono text-zinc-300">https://api.tokscript.com/mcp</span>{' '}
              — Auto-rotates across all connected accounts and fails over automatically if any slot
              hits a rate limit.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={accountLabel}
              onChange={(e) => setAccountLabel(e.target.value)}
              placeholder="Slot label (e.g. Account #1)"
              className="bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70 w-44"
            />
            <button
              type="button"
              onClick={() => onConnectTokscriptOAuth(accountLabel)}
              disabled={isConnectingTokscript}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isConnectingTokscript ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              {isConnectingTokscript
                ? 'Waiting for Browser Sign-In...'
                : 'Connect TokScript Account (Browser OAuth)'}
            </button>
          </div>
        </div>

        {tokscriptError && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3.5 py-2.5 text-xs text-red-300 leading-relaxed">
            {tokscriptError}
          </div>
        )}

        {/* Account Slots Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {tokscriptAccounts.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 bg-[#0E0F12] border border-dashed border-white/10 rounded-lg p-5 text-xs text-zinc-400 space-y-1.5">
              <p className="font-medium text-zinc-200">No TokScript MCP slots connected yet</p>
              <p>
                Click &ldquo;Connect TokScript Account (Browser OAuth)&rdquo; when running on{' '}
                <span className="font-mono text-zinc-300">http://localhost:3000</span> (after
                cloning from GitHub), or add one or more comma-separated TokScript MCP tokens to{' '}
                <span className="font-mono text-zinc-300">TOKSCRIPT_TOKENS</span> in Settings →
                Secrets. You can still run public web previews below right now.
              </p>
            </div>
          ) : (
            tokscriptAccounts.map((slot) => (
              <div
                key={slot.id}
                className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-100 truncate">{slot.label}</span>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      slot.status === 'ready'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                        : slot.status === 'cooldown'
                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                          : 'bg-red-500/15 text-red-300 border border-red-500/35'
                    }`}
                  >
                    {slot.status.toUpperCase()}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono">
                  <span>{slot.source === 'oauth' ? 'Browser OAuth' : '.env Token'}</span>
                  <span>{slot.callCount} calls</span>
                </div>
                {slot.lastError && (
                  <p className="text-[11px] text-amber-300/90 line-clamp-2">{slot.lastError}</p>
                )}
                {slot.source === 'oauth' && (
                  <button
                    type="button"
                    onClick={() => onDisconnectTokscriptSlot(slot.id)}
                    className="inline-flex items-center gap-1 text-[11px] text-red-300 hover:text-red-200 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove Slot
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {/* Live MCP Tool Discovery */}
        {tokscriptAccounts.length > 0 && (
          <div className="pt-2 border-t border-white/8 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-300">
                Connected MCP Tools ({tokscriptTools.length})
              </span>
              <button
                type="button"
                onClick={onDiscoverTokscriptTools}
                disabled={isLoadingTools}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E0F12] border border-white/10 text-xs text-zinc-200 hover:border-amber-400/50 disabled:opacity-50 cursor-pointer"
              >
                {isLoadingTools ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wrench className="w-3.5 h-3.5 text-amber-400" />
                )}
                Discover Live MCP Tools
              </button>
            </div>
            {tokscriptTools.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                {tokscriptTools.map((t) => (
                  <div
                    key={t.name}
                    className="bg-[#0E0F12] border border-white/6 rounded-md px-2.5 py-2 text-[11px]"
                  >
                    <div className="font-mono text-amber-300 truncate">{t.name}</div>
                    <div className="text-zinc-500 line-clamp-1 mt-0.5">{t.description}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Viral Video & Creator Engagement Inspector */}
        <form onSubmit={handleInspectSubmit} className="pt-4 border-t border-white/8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="tokscript-inspect" className="text-xs font-semibold text-zinc-200">
              Search Creator Scripts &amp; Viral Engagement (Views, Likes, Comments, Shares)
            </label>
            <div className="flex items-center gap-1.5 text-xs">
              {(['auto', 'tiktok', 'instagram', 'youtube'] as const).map((plat) => (
                <button
                  key={plat}
                  type="button"
                  onClick={() => setPlatformHint(plat)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-medium capitalize cursor-pointer ${
                    platformHint === plat
                      ? 'bg-[#1E2128] border-amber-400/50 text-amber-300'
                      : 'bg-[#0E0F12] border-white/8 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {plat === 'auto' ? 'Auto Detect' : plat}
                </button>
              ))}
            </div>
          </div>

          <textarea
            id="tokscript-inspect"
            rows={3}
            value={inspectInput}
            onChange={(e) => setInspectInput(e.target.value)}
            placeholder="Paste 1 or up to 50 TikTok / Instagram Reels / YouTube Shorts URLs, or type a creator handle like @dylanpage..."
            className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-zinc-500">
              {tokscriptMetaNote ||
                (providerAvailability.hasTranscriptApi
                  ? 'YouTube TranscriptAPI is active for YouTube URLs, channels & keyword search (plus TokScript MCP for TikTok/IG when connected).'
                  : 'Uses rotating TokScript MCP slots when connected, TranscriptAPI for YouTube when configured, or public preview otherwise.')}
            </span>
            <button
              type="submit"
              disabled={isInspectingTokscript || !inspectInput.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1E2128] border border-amber-400/45 text-amber-200 text-xs font-semibold hover:bg-amber-400/15 disabled:opacity-45 cursor-pointer"
            >
              {isInspectingTokscript ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              {isInspectingTokscript ? 'Fetching Transcripts & Engagement...' : 'Pull Scripts & Engagement'}
            </button>
          </div>
        </form>

        {/* Extracted Transcripts + Engagement Results */}
        {tokscriptItems.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            {tokscriptItems.map((item) => (
              <article
                key={item.id}
                className="bg-[#0E0F12] border border-white/10 rounded-xl p-4 space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="text-amber-400">
                      {item.platform} · {item.creator}
                    </span>
                    {item.slotLabel && <span className="text-zinc-500">{item.slotLabel}</span>}
                  </div>
                  <h3 className="text-sm font-semibold text-zinc-100 leading-snug">{item.title}</h3>

                  {/* Engagement Bar */}
                  <div className="grid grid-cols-4 gap-1.5 bg-[#16181D] border border-white/6 rounded-lg p-2 text-center text-[11px] font-mono">
                    <div>
                      <div className="text-zinc-500 inline-flex items-center gap-1">
                        <Eye className="w-3 h-3" /> Views
                      </div>
                      <div className="text-zinc-100 font-semibold">
                        {formatCompactCount(item.metrics.views)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500 inline-flex items-center gap-1">
                        <Heart className="w-3 h-3" /> Likes
                      </div>
                      <div className="text-zinc-100 font-semibold">
                        {formatCompactCount(item.metrics.likes)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500 inline-flex items-center gap-1">
                        <MessageCircle className="w-3 h-3" /> Cmts
                      </div>
                      <div className="text-zinc-100 font-semibold">
                        {formatCompactCount(item.metrics.comments)}
                      </div>
                    </div>
                    <div>
                      <div className="text-zinc-500 inline-flex items-center gap-1">
                        <Share2 className="w-3 h-3" /> Shares
                      </div>
                      <div className="text-zinc-100 font-semibold">
                        {formatCompactCount(item.metrics.shares)}
                      </div>
                    </div>
                  </div>

                  {item.metrics.engagementRate && (
                    <div className="text-[11px] font-mono text-emerald-300">
                      Engagement Rate: {item.metrics.engagementRate}
                    </div>
                  )}

                  {item.transcript && (
                    <p className="text-xs text-zinc-300 leading-relaxed bg-[#16181D] border border-white/6 rounded-lg p-2.5 max-h-28 overflow-y-auto">
                      {item.transcript}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/6">
                  {safeExternalHref(item.url) ? (
                    <a
                      href={safeExternalHref(item.url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      Source <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSendTokscriptToBrain(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16181D] border border-white/10 text-zinc-200 text-xs hover:border-amber-400/50 cursor-pointer"
                    >
                      <Brain className="w-3.5 h-3.5 text-amber-400" />
                      Save to Brain
                    </button>
                    <button
                      type="button"
                      onClick={() => onSendTokscriptToStudio(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 cursor-pointer"
                    >
                      Script This
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Incoming & Outgoing Webhooks + Browser Session Connectors */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Webhook className="w-4 h-4 text-amber-400" />
              <h2 className="text-base font-display font-semibold text-zinc-100">
                Webhooks (Automation &amp; Story Triggers)
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRefreshWebhooks}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E0F12] border border-white/10 text-xs text-zinc-300 hover:border-white/25 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh
              </button>
              <button
                type="button"
                onClick={onSendTestInboundWebhook}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E0F12] border border-amber-400/40 text-xs text-amber-200 hover:bg-amber-400/10 cursor-pointer"
              >
                Test Incoming Trigger
              </button>
            </div>
          </div>

          <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-zinc-400 font-medium">Incoming Webhook URL (POST JSON)</span>
              <button
                type="button"
                onClick={copyInboundUrl}
                className="inline-flex items-center gap-1 text-amber-300 hover:underline cursor-pointer"
              >
                {copiedWebhookUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copiedWebhookUrl ? 'Copied' : 'Copy URL'}
              </button>
            </div>
            <div className="font-mono text-[11px] text-zinc-200 break-all">
              {inboundEndpointUrl}
            </div>
            <p className="text-[11px] text-zinc-500">
              Send <span className="font-mono text-zinc-400">{'{ "headline", "url", "notes", "source" }'}</span>{' '}
              from TokScript, Zapier, Make, or n8n.{' '}
              {providerAvailability.hasWebhookSecret
                ? 'WEBHOOK_SECRET header validation is active.'
                : 'Add WEBHOOK_SECRET in Secrets / .env to accept external triggers.'}
            </p>
          </div>

          {/* Outgoing Webhook URL */}
          <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3 space-y-2">
            <span className="block text-xs text-zinc-300 font-medium">
              Outgoing Script Export Webhook (Zapier / n8n / Make / Discord)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="url"
                value={outboundWebhookUrl}
                onChange={(e) => onChangeOutboundWebhookUrl(e.target.value)}
                placeholder="https://hooks.zapier.com/... or https://your-n8n-webhook..."
                className="flex-1 min-w-[220px] font-mono bg-[#16181D] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
              />
              <button
                type="button"
                onClick={onTestOutboundWebhook}
                disabled={!outboundWebhookUrl.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1E2128] border border-white/10 text-xs text-zinc-200 hover:border-amber-400/50 disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 text-amber-400" />
                Send Test Event
              </button>
            </div>
          </div>

          {webhookStatusMsg && (
            <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2 text-xs text-emerald-300">
              {webhookStatusMsg}
            </div>
          )}
          {webhookError && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-xs text-red-300">
              {webhookError}
            </div>
          )}

          {/* Inbound Webhook Queue */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-400">
              Incoming Webhook Inbox ({inboundWebhooks.length})
            </span>
            {inboundWebhooks.length === 0 ? (
              <p className="text-xs text-zinc-500 bg-[#0E0F12] border border-dashed border-white/8 rounded-lg p-4">
                No incoming webhook stories received yet. Click &ldquo;Test Incoming Trigger&rdquo;
                above or point your automation workflow here.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {inboundWebhooks.map((item) => (
                  <div
                    key={item.id}
                    className="bg-[#0E0F12] border border-white/8 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-xs font-semibold text-zinc-100 truncate">
                        {item.headline}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono truncate">
                        {item.source} · {new Date(item.receivedAt).toLocaleTimeString()}
                        {item.url ? ` · ${item.url}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLoadWebhookIntoStudio(item)}
                        className="px-2.5 py-1 rounded bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 cursor-pointer"
                      >
                        Load into Studio
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteInboundWebhook(item.id)}
                        className="p-1.5 rounded bg-white/5 text-zinc-400 hover:text-red-300 cursor-pointer"
                        aria-label="Delete webhook item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Browser Session OAuth vs ChatGPT Login Explainer + Safeguards */}
        <div className="lg:col-span-5 bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-display font-semibold text-zinc-100">
              Browser Sign-In &amp; Security Architecture
            </h2>
          </div>

          <div className="space-y-3 text-xs text-zinc-300 leading-relaxed">
            <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-1.5">
              <p className="font-semibold text-zinc-100">
                1. Browser OAuth Sign-In (No API Key Needed for Supported Apps)
              </p>
              <p className="text-zinc-400">
                Services that support standard OAuth 2.0 / MCP Connectors—like{' '}
                <span className="text-amber-300">TokScript MCP</span>—let you click Sign In in a
                browser popup and keep access tokens safely on the server without pasting secrets.
              </p>
            </div>

            <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-1.5">
              <p className="font-semibold text-zinc-100">
                2. Why ChatGPT Login Sessions Can&apos;t Replace API Keys
              </p>
              <p className="text-zinc-400">
                Web browsers isolate cookies per site, so your app on Netlify or AI Studio cannot
                read or reuse a <span className="font-mono text-zinc-300">chatgpt.com</span>{' '}
                login session. For free/low-cost AI inside your own app without paying OpenAI, set{' '}
                <span className="font-mono text-zinc-300">GEMINI_API_KEY</span>,{' '}
                <span className="font-mono text-zinc-300">GROQ_API_KEY</span>, or{' '}
                <span className="font-mono text-zinc-300">OPENROUTER_API_KEY</span> (`:free`
                models) in Netlify Environment Variables.
              </p>
            </div>

            <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-1.5">
              <p className="font-semibold text-zinc-100">3. Netlify &amp; Supabase Ready</p>
              <p className="text-zinc-400">
                Includes <span className="font-mono text-zinc-300">netlify.toml</span>, serverless
                API routing (<span className="font-mono text-zinc-300">netlify/functions/api.ts</span>),{' '}
                <span className="font-mono text-zinc-300">supabase/schema.sql</span>, and a daily{' '}
                <span className="font-mono text-zinc-300">08:00 UTC</span> Supabase keep-alive job.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2.5: Netlify & Supabase Cloud Sync + Daily Keep-Alive */}
      <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-amber-400" />
              <h2 className="text-base font-display font-semibold text-zinc-100">
                Netlify + Supabase Cloud Storage &amp; Daily Keep-Alive
              </h2>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                  providerAvailability.hasSupabase
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                    : 'bg-white/5 text-zinc-400 border border-white/10'
                }`}
              >
                {providerAvailability.hasSupabase ? 'CONNECTED' : 'NOT SET'}
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              AI Studio Secrets stay private here and do not copy to GitHub/Netlify. Add your keys
              in <span className="text-zinc-200">Netlify → Site configuration → Environment variables</span>{' '}
              when deploying.
            </p>
          </div>
          <button
            type="button"
            onClick={onPingSupabase}
            disabled={isPingingSupabase}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E0F12] border border-amber-400/45 text-xs font-medium text-amber-200 hover:bg-amber-400/10 disabled:opacity-50 cursor-pointer"
          >
            {isPingingSupabase ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Test Supabase Keep-Alive Now
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-1">
            <div className="font-semibold text-zinc-200">Step 1 · Run SQL in Supabase</div>
            <p className="text-zinc-400 leading-relaxed">
              Paste <span className="font-mono text-zinc-300">supabase/schema.sql</span> into your
              Supabase SQL Editor and run it once to create{' '}
              <span className="font-mono text-zinc-300">studio_state</span> and{' '}
              <span className="font-mono text-zinc-300">studio_keepalive</span>.
            </p>
          </div>
          <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-1">
            <div className="font-semibold text-zinc-200">Step 2 · Add Netlify Env Vars</div>
            <p className="text-zinc-400 leading-relaxed">
              In Netlify, add <span className="font-mono text-zinc-300">GEMINI_API_KEY</span>,{' '}
              <span className="font-mono text-zinc-300">SUPABASE_URL</span>, and{' '}
              <span className="font-mono text-zinc-300">SUPABASE_SERVICE_ROLE_KEY</span> (plus
              optional Groq/OpenRouter keys).
            </p>
          </div>
          <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-1">
            <div className="font-semibold text-zinc-200">Step 3 · Auto Daily Wake-Up</div>
            <p className="text-zinc-400 leading-relaxed">
              Netlify runs <span className="font-mono text-zinc-300">supabase-keepalive</span>{' '}
              every day at <span className="font-mono text-zinc-300">08:00 UTC</span> automatically
              so Supabase&apos;s free plan never pauses.
            </p>
          </div>
        </div>

        {/* Live Learned Data Migration & Backup Controls */}
        <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-200">
              Preserve Everything Learned &amp; Saved Here
            </span>
            <span className="text-[11px] font-mono text-amber-300">
              {workspaceCounts.memories} Brain rules · {workspaceCounts.videos} videos ·{' '}
              {workspaceCounts.tones} tone profiles · {workspaceCounts.scripts} scripts ·{' '}
              {workspaceCounts.stories} saved stories
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSyncWorkspaceToSupabase}
              disabled={isPingingSupabase}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              Push All Learned Data to Supabase
            </button>
            <button
              type="button"
              onClick={onDownloadSupabaseSql}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16181D] border border-amber-400/40 text-amber-200 text-xs font-medium hover:bg-amber-400/10 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Full Seed SQL (.sql)
            </button>
            <button
              type="button"
              onClick={onExportWorkspaceJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16181D] border border-white/10 text-zinc-200 text-xs hover:border-white/25 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Backup (.json)
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#16181D] border border-white/10 text-zinc-200 text-xs hover:border-white/25 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Import Backup (.json)
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void onImportWorkspaceJson(file);
                    e.target.value = '';
                  }
                }}
              />
            </label>
          </div>
        </div>

        {supabaseStatusMsg && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2 text-xs text-emerald-300">
            {supabaseStatusMsg}
          </div>
        )}
        {supabaseError && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-xs text-red-300">
            {supabaseError}
          </div>
        )}
      </section>

      {/* Section 3: AI Providers & GitHub .env Blueprint */}
      <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-semibold text-zinc-100">
              AI Engines &amp; GitHub Environment Blueprint
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Any provider key you add to your server <span className="font-mono">.env</span> (or
              AI Studio Settings → Secrets) automatically lights up in Script Studio, Story Scout,
              and Creator Brain.
            </p>
          </div>
          <button
            type="button"
            onClick={copyEnvTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E0F12] border border-white/10 text-xs text-zinc-200 hover:border-amber-400/50 cursor-pointer"
          >
            {copiedEnv ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-amber-400" />
            )}
            {copiedEnv ? 'Copied .env Template' : 'Copy .env Template for GitHub'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {providerCards.map((card) => (
            <div
              key={card.name}
              className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-100">{card.name}</span>
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded ${
                    card.active
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                      : 'bg-white/5 text-zinc-400 border border-white/10'
                  }`}
                >
                  {card.active && <CheckCircle2 className="w-3 h-3" />}
                  {card.active ? 'ACTIVE' : 'NOT SET'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-amber-300/90">{card.envVar}</div>
              <p className="text-[11px] text-zinc-500 leading-relaxed">{card.note}</p>
            </div>
          ))}
        </div>

        <pre className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 text-[11px] font-mono text-zinc-300 overflow-x-auto leading-relaxed">
          {ENV_TEMPLATE}
        </pre>
      </section>
    </div>
  );
}
