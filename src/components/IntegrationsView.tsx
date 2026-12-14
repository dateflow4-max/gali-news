import { useState } from 'react';
import {
  AlertTriangle,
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
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  Webhook,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  InboundWebhookItem,
  ProviderAvailability,
  SystemDiagnosticsReport,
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
  transcriptAccounts: TokscriptAccountSlot[];
  transcriptTools: TokscriptMcpTool[];
  isConnectingTranscript: boolean;
  isLoadingTranscriptTools: boolean;
  transcriptError: string | null;
  onConnectTranscriptOAuth: (label: string) => Promise<void>;
  onDisconnectTranscriptSlot: (slotId: string) => Promise<void>;
  onDiscoverTranscriptTools: () => Promise<void>;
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
  onCopySupabaseSql: () => Promise<void>;
  onExportWorkspaceJson: () => void;
  onImportWorkspaceJson: (file: File) => Promise<void>;
  onRunDiagnostics: () => Promise<void>;
  isRunningDiagnostics: boolean;
  diagnosticsReport: SystemDiagnosticsReport | null;
  workspaceCounts: {
    scripts: number;
    stories: number;
    memories: number;
    videos: number;
    tones: number;
  };
}

const ENV_TEMPLATE = `# Required Core AI Engine (comma-separated multiple keys rotate automatically!)
GEMINI_API_KEY="your_gemini_key_1,your_gemini_key_2"
APP_URL="http://localhost:3000"

# Multi-Provider Free & Paid Models (separate multiple keys with commas to auto-rotate!)
GROQ_API_KEY=""
CEREBRAS_API_KEY=""
OPENROUTER_API_KEY=""
MISTRAL_API_KEY=""
SAMBANOVA_API_KEY=""
HF_TOKEN=""
OPENAI_API_KEY=""
ANTHROPIC_API_KEY=""

# TokScript MCP Multi-Account Pool (optional comma-separated Bearer tokens)
TOKSCRIPT_TOKENS=""

# Incoming Webhook Secret (optional header x-webhook-secret)
WEBHOOK_SECRET=""

# Supabase Cloud DB + Daily Keep-Alive (run copied SQL in Supabase SQL Editor first)
SUPABASE_URL=""
SUPABASE_SERVICE_ROLE_KEY=""

# YouTube TranscriptAPI REST Key (optional — or use Browser OAuth MCP button above!)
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
  transcriptAccounts,
  transcriptTools,
  isConnectingTranscript,
  isLoadingTranscriptTools,
  transcriptError,
  onConnectTranscriptOAuth,
  onDisconnectTranscriptSlot,
  onDiscoverTranscriptTools,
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
  onCopySupabaseSql,
  onExportWorkspaceJson,
  onImportWorkspaceJson,
  onRunDiagnostics,
  isRunningDiagnostics,
  diagnosticsReport,
  workspaceCounts,
}: IntegrationsViewProps) {
  const [accountLabel, setAccountLabel] = useState('');
  const [transcriptLabel, setTranscriptLabel] = useState('');
  const [inspectInput, setInspectInput] = useState('');
  const [platformHint, setPlatformHint] = useState<'auto' | 'tiktok' | 'instagram' | 'youtube'>(
    'auto'
  );
  const [copiedEnv, setCopiedEnv] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const inboundEndpointUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/inbound`
      : '/api/webhooks/inbound';

  const readySlotsCount = tokscriptAccounts.filter((s) => s.status === 'ready').length;
  const readyTranscriptCount = transcriptAccounts.filter((s) => s.status === 'ready').length;

  const copyEnvTemplate = () => {
    navigator.clipboard.writeText(ENV_TEMPLATE).catch(() => {});
    setCopiedEnv(true);
    window.setTimeout(() => setCopiedEnv(false), 1800);
  };

  const handleCopySqlClick = async () => {
    await onCopySupabaseSql();
    setCopiedSql(true);
    window.setTimeout(() => setCopiedSql(false), 2000);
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

  const kc = providerAvailability.keyCounts || {};
  const providerCards = [
    {
      name: 'Google Gemini (Free Tier)',
      envVar: 'GEMINI_API_KEY (comma-separated pool)',
      active: providerAvailability.hasGemini,
      count: kc.gemini || (providerAvailability.hasGemini ? 1 : 0),
      note: 'Gemini Primary & Flash Lite + Google Search grounding & TTS',
    },
    {
      name: 'Groq Fast Inference (Free Tier)',
      envVar: 'GROQ_API_KEY (comma-separated pool)',
      active: providerAvailability.hasGroq,
      count: kc.groq || 0,
      note: 'Ultra-fast free Llama 3.3 70B & instant fallback',
    },
    {
      name: 'Cerebras Cloud (Free Tier)',
      envVar: 'CEREBRAS_API_KEY (comma-separated pool)',
      active: Boolean(providerAvailability.hasCerebras),
      count: kc.cerebras || 0,
      note: 'High-speed free Llama 3.3 70B (1M daily tokens free)',
    },
    {
      name: 'OpenRouter (:free Models)',
      envVar: 'OPENROUTER_API_KEY (comma-separated pool)',
      active: providerAvailability.hasOpenRouter,
      count: kc.openrouter || 0,
      note: 'Llama 3.3 70B (:free), DeepSeek R1 (:free) & custom slugs',
    },
    {
      name: 'Mistral AI (Free Tier)',
      envVar: 'MISTRAL_API_KEY (comma-separated pool)',
      active: Boolean(providerAvailability.hasMistral),
      count: kc.mistral || 0,
      note: 'Mistral Small free tier for fast story sorting & drafts',
    },
    {
      name: 'SambaNova Cloud (Free Tier)',
      envVar: 'SAMBANOVA_API_KEY (comma-separated pool)',
      active: Boolean(providerAvailability.hasSambaNova),
      count: kc.sambanova || 0,
      note: 'Fast free Meta-Llama 3.3 70B Instruct',
    },
    {
      name: 'Hugging Face Router (Free)',
      envVar: 'HF_TOKEN (comma-separated pool)',
      active: Boolean(providerAvailability.hasHuggingFace),
      count: kc.huggingface || 0,
      note: 'Free Hugging Face inference router for Llama 3.3 70B',
    },
    {
      name: 'OpenAI Direct',
      envVar: 'OPENAI_API_KEY',
      active: providerAvailability.hasOpenAI,
      count: kc.openai || 0,
      note: 'Enables GPT-4o Mini in Studio, Story Scout & Creator Brain',
    },
    {
      name: 'Anthropic Claude',
      envVar: 'ANTHROPIC_API_KEY',
      active: providerAvailability.hasAnthropic,
      count: kc.anthropic || 0,
      note: 'Enables Claude Sonnet directly in model selectors',
    },
    {
      name: 'YouTube TranscriptAPI MCP',
      envVar: 'Browser OAuth / TRANSCRIPT_API_KEY',
      active: Boolean(providerAvailability.hasTranscriptApi || transcriptAccounts.length > 0),
      count: transcriptAccounts.length,
      note: `${transcriptAccounts.length} slot(s) active — works via Browser OAuth everywhere`,
    },
    {
      name: 'TokScript MCP Pool',
      envVar: 'TOKSCRIPT_TOKENS / OAuth',
      active: tokscriptAccounts.length > 0,
      count: tokscriptAccounts.length,
      note: `${tokscriptAccounts.length} account slot(s) configured (${readySlotsCount} ready)`,
    },
    {
      name: 'Supabase Cloud DB',
      envVar: 'SUPABASE_URL + SERVICE_ROLE_KEY',
      active: Boolean(providerAvailability.hasSupabase),
      count: providerAvailability.hasSupabase ? 1 : 0,
      note: 'Syncs saved scripts, stories & Brain memories + daily keep-alive cron',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Summary + Run Every Test Pre-Flight */}
      <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-mono text-amber-400">
              <Plug className="w-4 h-4" />
              <span>MCP POOL · MULTI-KEY ROTATION · PRE-PUSH TESTS · SUPABASE SQL</span>
            </div>
            <h1 className="text-xl font-display font-semibold text-zinc-100">
              Connections, Free API Pools &amp; Deploy Checks
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Connect multiple Browser OAuth accounts, stack comma-separated free API keys in
              Secrets or Netlify for automatic failover, run every pre-push system test below, and
              copy your complete Supabase SQL in one tap.
            </p>
          </div>

          <button
            type="button"
            onClick={onRunDiagnostics}
            disabled={isRunningDiagnostics}
            className="w-full sm:w-auto justify-center inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isRunningDiagnostics ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            {isRunningDiagnostics ? 'Running All Tests...' : 'Run All Pre-Push & Deploy Tests'}
          </button>
        </div>

        {diagnosticsReport && (
          <div className="bg-[#0E0F12] border border-white/10 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-zinc-100">
                Pre-Push &amp; Deploy Diagnostics ({new Date(diagnosticsReport.checkedAt).toLocaleTimeString()})
              </span>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                  {diagnosticsReport.passedCount} PASS
                </span>
                {diagnosticsReport.warnCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35">
                    {diagnosticsReport.warnCount} INFO
                  </span>
                )}
                {diagnosticsReport.failCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/35">
                    {diagnosticsReport.failCount} FAIL
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {diagnosticsReport.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="bg-[#16181D] border border-white/8 rounded-lg p-3 flex items-start gap-2.5 text-xs"
                >
                  {chk.status === 'pass' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : chk.status === 'warn' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-zinc-100">{chk.name}</div>
                    <p className="text-zinc-300 leading-relaxed">{chk.summary}</p>
                    {chk.detail && (
                      <p className="text-[11px] text-zinc-500 break-words">{chk.detail}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Section 0.5: YouTube TranscriptAPI MCP (Browser OAuth — Works Everywhere!) */}
      <section className="bg-[#16181D] border border-emerald-500/25 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-display font-semibold text-zinc-100">
                YouTube TranscriptAPI MCP (Browser OAuth — Works on Preview &amp; Netlify!)
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                {readyTranscriptCount}/{transcriptAccounts.length} Ready
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              Endpoint: <span className="font-mono text-zinc-300">https://transcriptapi.com/mcp</span>{' '}
              — Supports standard Browser OAuth right inside this web app and Netlify (plus auto-rotates
              multiple signed-in YouTube accounts with zero API key copy-paste).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={transcriptLabel}
              onChange={(e) => setTranscriptLabel(e.target.value)}
              placeholder={`Slot label (e.g. YouTube #${transcriptAccounts.length + 1})`}
              className="flex-1 sm:flex-initial bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 min-h-[44px] text-sm sm:text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400/70 sm:w-44"
            />
            <button
              type="button"
              onClick={() =>
                onConnectTranscriptOAuth(
                  transcriptLabel.trim() || `YouTube #${transcriptAccounts.length + 1}`
                )
              }
              disabled={isConnectingTranscript}
              className="w-full sm:w-auto justify-center inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] rounded-lg bg-emerald-400 text-[#0E0F12] text-xs font-semibold hover:bg-emerald-300 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isConnectingTranscript ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : transcriptAccounts.length > 0 ? (
                <Plus className="w-3.5 h-3.5" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              {isConnectingTranscript
                ? 'Waiting for Browser Sign-In...'
                : transcriptAccounts.length > 0
                  ? '+ Add Another YouTube Account'
                  : 'Connect YouTube MCP (Browser OAuth)'}
            </button>
          </div>
        </div>

        {transcriptError && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3.5 py-2.5 text-xs text-red-300 leading-relaxed">
            {transcriptError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {transcriptAccounts.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 bg-[#0E0F12] border border-dashed border-white/10 rounded-lg p-4 text-xs text-zinc-400 space-y-1">
              <p className="font-medium text-zinc-200">No YouTube TranscriptAPI slots connected yet</p>
              <p>
                Click <span className="text-emerald-300">Connect YouTube MCP (Browser OAuth)</span>{' '}
                above to sign in directly in your browser popup — works immediately on this preview, on
                Netlify, and on localhost. You can add multiple accounts to rotate credits.
              </p>
            </div>
          ) : (
            transcriptAccounts.map((slot) => (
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
                  <span>{slot.source === 'oauth' ? 'Browser OAuth' : '.env Key'}</span>
                  <span>{slot.callCount} calls</span>
                </div>
                {slot.lastError && (
                  <p className="text-[11px] text-amber-300/90 line-clamp-2">{slot.lastError}</p>
                )}
                {slot.source === 'oauth' && (
                  <button
                    type="button"
                    onClick={() => onDisconnectTranscriptSlot(slot.id)}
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

        {transcriptAccounts.length > 0 && (
          <div className="pt-2 border-t border-white/8 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-300">
                Connected YouTube MCP Tools ({transcriptTools.length})
              </span>
              <button
                type="button"
                onClick={onDiscoverTranscriptTools}
                disabled={isLoadingTranscriptTools}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E0F12] border border-white/10 text-xs text-zinc-200 hover:border-emerald-400/50 disabled:opacity-50 cursor-pointer"
              >
                {isLoadingTranscriptTools ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wrench className="w-3.5 h-3.5 text-emerald-400" />
                )}
                Discover Live YouTube MCP Tools
              </button>
            </div>
            {transcriptTools.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                {transcriptTools.map((t) => (
                  <div
                    key={t.name}
                    className="bg-[#0E0F12] border border-white/6 rounded-md px-2.5 py-2 text-[11px]"
                  >
                    <div className="font-mono text-emerald-300 truncate">{t.name}</div>
                    <div className="text-zinc-500 line-clamp-1 mt-0.5">{t.description}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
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

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={accountLabel}
              onChange={(e) => setAccountLabel(e.target.value)}
              placeholder={`Slot label (e.g. Account #${tokscriptAccounts.length + 1})`}
              className="flex-1 sm:flex-initial bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 min-h-[44px] text-sm sm:text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70 sm:w-44"
            />
            <button
              type="button"
              onClick={() =>
                onConnectTokscriptOAuth(
                  accountLabel.trim() || `Account #${tokscriptAccounts.length + 1}`
                )
              }
              disabled={isConnectingTokscript}
              className="w-full sm:w-auto justify-center inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isConnectingTokscript ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : tokscriptAccounts.length > 0 ? (
                <Plus className="w-3.5 h-3.5" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              {isConnectingTokscript
                ? 'Waiting for Browser Sign-In...'
                : tokscriptAccounts.length > 0
                  ? '+ Add Another TokScript Account'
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
                (providerAvailability.hasTranscriptApi || transcriptAccounts.length > 0
                  ? 'YouTube TranscriptAPI MCP/API is active for YouTube URLs, channels & search (plus TokScript MCP for TikTok/IG when connected).'
                  : 'Uses rotating YouTube TranscriptAPI MCP or TokScript MCP slots when connected, or public preview otherwise.')}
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
                1. Why Claude Web Connected TokScript (and How Our App Connects MCPs)
              </p>
              <p className="text-zinc-400">
                Claude Web uses OAuth 2.0 Connectors — it worked there because TokScript&apos;s OAuth
                server explicitly allows <span className="font-mono text-zinc-300">claude.ai</span>,{' '}
                <span className="font-mono text-zinc-300">chatgpt.com</span>, and{' '}
                <span className="font-mono text-zinc-300">http://localhost:*</span>. Meanwhile,{' '}
                <span className="text-emerald-300">YouTube TranscriptAPI MCP</span> accepts OAuth from{' '}
                <span className="font-mono text-zinc-300">*.run.app</span> and{' '}
                <span className="font-mono text-zinc-300">*.netlify.app</span>, so you can sign in
                right inside this web app!
              </p>
            </div>

            <div className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 space-y-1.5">
              <p className="font-semibold text-zinc-100">
                2. Why Raw API Keys Stay in Secrets / Netlify Env Vars
              </p>
              <p className="text-zinc-400">
                To keep your keys safe from XSS or accidental browser leaks, this app never stores
                raw AI provider keys in browser forms. Set free keys once in{' '}
                <span className="text-zinc-200">Settings → Secrets</span> or{' '}
                <span className="text-zinc-200">Netlify Environment Variables</span> and every
                provider lights up automatically.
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
              onClick={handleCopySqlClick}
              className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-lg bg-emerald-400 text-[#0E0F12] text-xs font-semibold hover:bg-emerald-300 cursor-pointer"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedSql ? 'Copied Full Supabase SQL!' : 'Copy Full Supabase SQL (Paste Directly)'}
            </button>
            <button
              type="button"
              onClick={onDownloadSupabaseSql}
              className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-[#16181D] border border-amber-400/40 text-amber-200 text-xs font-medium hover:bg-amber-400/10 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Seed SQL (.sql)
            </button>
            <button
              type="button"
              onClick={onSyncWorkspaceToSupabase}
              disabled={isPingingSupabase}
              className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              Push Learned Data to Supabase
            </button>
            <button
              type="button"
              onClick={onExportWorkspaceJson}
              className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-[#16181D] border border-white/10 text-zinc-200 text-xs hover:border-white/25 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export (.json)
            </button>
            <label className="flex-1 sm:flex-initial justify-center inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-[#16181D] border border-white/10 text-zinc-200 text-xs hover:border-white/25 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Import (.json)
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
                  {card.active
                    ? card.count > 1
                      ? `${card.count} KEYS`
                      : 'ACTIVE'
                    : 'NOT SET'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-amber-300/90 break-all">{card.envVar}</div>
              <p className="text-[11px] text-zinc-500 leading-relaxed">{card.note}</p>
            </div>
          ))}
        </div>

        <pre className="bg-[#0E0F12] border border-white/8 rounded-lg p-3.5 text-[11px] font-mono text-zinc-300 overflow-x-auto leading-relaxed">
          {ENV_TEMPLATE}
        </pre>
      </section>

      {/* Section 4: Verified GitHub Free AI API Directories */}
      <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-display font-semibold text-zinc-100">
            Free AI API Tiers &amp; GitHub Resource Lists
          </h2>
          <p className="text-xs text-zinc-400">
            Get legitimate permanent free-tier API keys directly from these providers (add 1 key or
            comma-separated multiple keys in Settings → Secrets or Netlify Environment Variables):
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {[
            {
              title: 'Google AI Studio (Gemini)',
              env: 'GEMINI_API_KEY',
              desc: 'Free Gemini Flash & Flash Lite + Search grounding.',
              href: 'https://aistudio.google.com/apikey',
            },
            {
              title: 'Groq Cloud (Free Tier)',
              env: 'GROQ_API_KEY',
              desc: 'Ultra-fast free Llama 3.3 70B inference.',
              href: 'https://console.groq.com/keys',
            },
            {
              title: 'Cerebras Cloud (Free Tier)',
              env: 'CEREBRAS_API_KEY',
              desc: '1M free daily tokens on Llama 3.3 70B.',
              href: 'https://cloud.cerebras.ai/',
            },
            {
              title: 'OpenRouter (:free Models)',
              env: 'OPENROUTER_API_KEY',
              desc: 'Free `:free` Llama & DeepSeek community endpoints.',
              href: 'https://openrouter.ai/keys',
            },
            {
              title: 'Mistral La Plateforme (Free)',
              env: 'MISTRAL_API_KEY',
              desc: 'Free Experiment tier with Mistral Small models.',
              href: 'https://console.mistral.ai/api-keys/',
            },
            {
              title: 'SambaNova Cloud (Free Tier)',
              env: 'SAMBANOVA_API_KEY',
              desc: 'Fast free tier on Meta Llama 3.3 70B Instruct.',
              href: 'https://cloud.sambanova.ai/apis',
            },
            {
              title: 'Hugging Face Router (Free)',
              env: 'HF_TOKEN',
              desc: 'Free Hugging Face serverless inference token.',
              href: 'https://huggingface.co/settings/tokens',
            },
            {
              title: 'GitHub Free LLM API Lists',
              env: 'awesome-free-llm-apis',
              desc: 'Curated open-source GitHub trackers of official free AI tiers.',
              href: 'https://github.com/mnfst/awesome-free-llm-apis',
            },
          ].map((resItem) => (
            <a
              key={resItem.title}
              href={resItem.href}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-[#0E0F12] border border-white/8 hover:border-amber-400/45 rounded-lg p-3.5 min-h-[72px] space-y-1.5 transition-colors block"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-zinc-100">{resItem.title}</span>
                <ExternalLink className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              </div>
              <div className="font-mono text-[11px] text-emerald-300">{resItem.env}</div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">{resItem.desc}</p>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
