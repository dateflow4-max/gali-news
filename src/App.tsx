import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfiguratorColumn } from './components/ConfiguratorColumn';
import { CreatorBrainView } from './components/CreatorBrainView';
import { GuidedWorkflow } from './components/GuidedWorkflow';
import { IntegrationsView } from './components/IntegrationsView';
import { OutputDeck } from './components/OutputDeck';
import { SavedScriptsDrawer } from './components/SavedScriptsDrawer';
import { StoryScoutView } from './components/StoryScoutView';
import { TeleprompterModal } from './components/TeleprompterModal';
import { TopBar } from './components/TopBar';
import {
  DEFAULT_BRAIN_JOURNAL,
  DEFAULT_BRAIN_MEMORIES,
  DEFAULT_TONE_PROFILES,
} from './data/brainDefaults';
import { SCRIPT_MODES } from './data/studioConfig';
import { useToneCoach } from './hooks/useToneCoach';
import { useVoiceInput } from './hooks/useVoiceInput';
import type {
  AiModelChoice,
  AudienceTarget,
  BrainAiProvider,
  BrainIngestJob,
  BrainIngestMode,
  BrainJournalEntry,
  BrainMemoryNode,
  DurationMode,
  EditMessage,
  FormatStyle,
  HookOption,
  InboundWebhookItem,
  IngestedVideoItem,
  LearnedToneProfile,
  ProductionDeck,
  ProviderAvailability,
  ResearchBriefing,
  SavedScript,
  SavedScoutStory,
  ScoutBatchMeta,
  ScoutStory,
  ScriptModeId,
  ScriptVibeId,
  SystemDiagnosticsReport,
  TokscriptAccountSlot,
  TokscriptInspectItem,
  TokscriptMcpTool,
  VerificationReport,
  WorkflowMode,
  WorkspaceSection,
} from './types/studio';

function buildBrainJobLabel(
  mode: BrainIngestMode,
  rawInput: string
): string {
  const clean = rawInput.trim();
  if (mode === 'batch-links') {
    const urls = clean.match(/https?:\/\/[^\s]+/gi) || [];
    if (urls.length > 1) {
      return `${urls.length} video links`;
    }
    if (urls.length === 1) {
      try {
        const u = new URL(urls[0]);
        return `${u.hostname.replace(/^www\./, '')}${u.pathname.slice(0, 18)}`;
      } catch {
        return urls[0].slice(0, 32);
      }
    }
  }
  return clean.length > 34 ? `${clean.slice(0, 34)}…` : clean;
}

const STORAGE_KEYS = {
  SAVED_SCRIPTS: 'gali_saved_scripts_v1',
  SAVED_SCOUT_STORIES: 'gali_saved_scout_stories_v1',
  MODE_VIBES: 'gali_mode_vibes_v1',
  BRAIN_MEMORIES: 'gali_brain_memories_v1',
  BRAIN_JOURNAL: 'gali_brain_journal_v1',
  BRAIN_VIDEOS: 'gali_brain_videos_v1',
  BRAIN_AUTO_LEARN: 'gali_brain_auto_learn_v1',
  BRAIN_AI_PROVIDER: 'gali_brain_ai_provider_v1',
  BRAIN_CUSTOM_MODEL: 'gali_brain_custom_model_v1',
  STUDIO_AI_PROVIDER: 'gali_studio_ai_provider_v1',
  STUDIO_CUSTOM_MODEL: 'gali_studio_custom_model_v1',
  SCOUT_AI_PROVIDER: 'gali_scout_ai_provider_v1',
  SCOUT_CUSTOM_MODEL: 'gali_scout_custom_model_v1',
  BRAIN_LAST_CYCLE: 'gali_brain_last_cycle_v1',
  BRAIN_LAST_ATTEMPT: 'gali_brain_last_attempt_v1',
  TONE_PROFILES: 'gali_tone_profiles_v1',
  OUTBOUND_WEBHOOK_URL: 'gali_outbound_webhook_url_v1',
};

const AUTO_LEARN_COOLDOWN_MS = 30 * 60 * 1000; // 30 mins max frequency to protect API quota

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function mergeById<T extends { id: string }>(cloud: T[], local: T[]): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of [...local, ...cloud]) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}

function makePgDollarLiteral(value: unknown, prefix: string): string {
  const jsonText = JSON.stringify(value, null, 2);
  let tag = `$${prefix}$`;
  let counter = 1;
  while (jsonText.includes(tag)) {
    tag = `$${prefix}_${counter++}$`;
  }
  return `${tag}${jsonText}${tag}::jsonb`;
}

export default function App() {
  const [activeSection, setActiveSection] = useState<WorkspaceSection>('studio');
  const [mobileTab, setMobileTab] = useState<'editor' | 'output'>('editor');
  const [hasUnreadOutput, setHasUnreadOutput] = useState(false);

  // Configurator state
  const [storyInput, setStoryInput] = useState('');
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>('guided');
  const [durationMode, setDurationMode] = useState<DurationMode>('auto');
  const [durationSeconds, setDurationSeconds] = useState(60);
  const [selectedMode, setSelectedMode] = useState<ScriptModeId[]>(['smart-mode']);
  const [modeVibes, setModeVibes] = useState<Record<string, ScriptVibeId[]>>(() => {
    const raw = readStorage<Record<string, unknown>>(STORAGE_KEYS.MODE_VIBES, {});
    const converted: Record<string, ScriptVibeId[]> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (Array.isArray(v)) {
        converted[k] = v as ScriptVibeId[];
      } else if (typeof v === 'string') {
        converted[k] = [v as ScriptVibeId];
      }
    }
    return converted;
  });
  const [selectedVibe, setSelectedVibe] = useState<ScriptVibeId[]>(() => {
    const stored = readStorage<Record<string, unknown>>(STORAGE_KEYS.MODE_VIBES, {});
    const v = stored['smart-mode'];
    if (Array.isArray(v)) return v as ScriptVibeId[];
    if (typeof v === 'string') return [v as ScriptVibeId];
    return ['Investigative'];
  });
  const [audience, setAudience] = useState<AudienceTarget>('Global');
  const [formatStyle, setFormatStyle] = useState<FormatStyle>('caption-breaks');

  // Guided workflow state
  const [briefing, setBriefing] = useState<ResearchBriefing | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [selectedAngle, setSelectedAngle] = useState('');
  const [hooks, setHooks] = useState<HookOption[]>([]);
  const [selectedHookId, setSelectedHookId] = useState('');
  const [customHook, setCustomHook] = useState('');

  // Output deck + edit chat state
  const [deck, setDeck] = useState<ProductionDeck | null>(null);
  const [deckHistory, setDeckHistory] = useState<ProductionDeck[]>([]);
  const [editMessages, setEditMessages] = useState<EditMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('Researching live sources...');
  const [isLoadingHooks, setIsLoadingHooks] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [quickVerification, setQuickVerification] = useState<VerificationReport | null>(null);
  const [isVerifyingStory, setIsVerifyingStory] = useState(false);

  // Saved library + Scout state
  const [savedScripts, setSavedScripts] = useState<SavedScript[]>(() =>
    readStorage<SavedScript[]>(STORAGE_KEYS.SAVED_SCRIPTS, [])
  );
  const [savedScoutStories, setSavedScoutStories] = useState<SavedScoutStory[]>(() =>
    readStorage<SavedScoutStory[]>(STORAGE_KEYS.SAVED_SCOUT_STORIES, [])
  );
  const [isSavedDrawerOpen, setIsSavedDrawerOpen] = useState(false);
  const [isTeleprompterOpen, setIsTeleprompterOpen] = useState(false);

  const [scoutStories, setScoutStories] = useState<ScoutStory[]>([]);
  const [scoutMeta, setScoutMeta] = useState<ScoutBatchMeta | null>(null);
  const [isScouting, setIsScouting] = useState(false);
  const [verifyingScoutId, setVerifyingScoutId] = useState<string | null>(null);
  const [scoutError, setScoutError] = useState<string | null>(null);

  // Creator Brain state
  const [brainMemories, setBrainMemories] = useState<BrainMemoryNode[]>(() =>
    readStorage<BrainMemoryNode[]>(STORAGE_KEYS.BRAIN_MEMORIES, DEFAULT_BRAIN_MEMORIES)
  );
  const [brainJournal, setBrainJournal] = useState<BrainJournalEntry[]>(() =>
    readStorage<BrainJournalEntry[]>(STORAGE_KEYS.BRAIN_JOURNAL, DEFAULT_BRAIN_JOURNAL)
  );
  const [ingestedVideos, setIngestedVideos] = useState<IngestedVideoItem[]>(() =>
    readStorage<IngestedVideoItem[]>(STORAGE_KEYS.BRAIN_VIDEOS, [])
  );
  const [autoLearnEnabled, setAutoLearnEnabled] = useState<boolean>(() =>
    readStorage<boolean>(STORAGE_KEYS.BRAIN_AUTO_LEARN, false)
  );
  const [lastLearnedAt, setLastLearnedAt] = useState<string | null>(() =>
    readStorage<string | null>(STORAGE_KEYS.BRAIN_LAST_CYCLE, null)
  );
  const [isLearningCycle, setIsLearningCycle] = useState(false);
  const learningInFlightRef = useRef(false);
  const lastAutoAttemptRef = useRef<number>(
    readStorage<number>(STORAGE_KEYS.BRAIN_LAST_ATTEMPT, 0)
  );
  const brainMemoriesRef = useRef<BrainMemoryNode[]>(brainMemories);
  brainMemoriesRef.current = brainMemories;
  const savedScriptsRef = useRef<SavedScript[]>(savedScripts);
  savedScriptsRef.current = savedScripts;
  const [brainJobs, setBrainJobs] = useState<BrainIngestJob[]>([]);
  const jobSeqRef = useRef(0);
  const jobCancelMapRef = useRef<Map<string, () => void>>(new Map());
  const [brainError, setBrainError] = useState<string | null>(null);
  const [learnedToneProfiles, setLearnedToneProfiles] = useState<LearnedToneProfile[]>(() =>
    readStorage<LearnedToneProfile[]>(STORAGE_KEYS.TONE_PROFILES, DEFAULT_TONE_PROFILES)
  );

  const [brainAiProvider, setBrainAiProvider] = useState<BrainAiProvider>(() =>
    readStorage<BrainAiProvider>(STORAGE_KEYS.BRAIN_AI_PROVIDER, 'gemini-lite')
  );
  const [brainCustomModel, setBrainCustomModel] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.BRAIN_CUSTOM_MODEL, 'meta-llama/llama-3.3-70b-instruct:free')
  );
  const [studioAiProvider, setStudioAiProvider] = useState<AiModelChoice>(() =>
    readStorage<AiModelChoice>(STORAGE_KEYS.STUDIO_AI_PROVIDER, 'gemini-primary')
  );
  const [studioCustomModel, setStudioCustomModel] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.STUDIO_CUSTOM_MODEL, 'meta-llama/llama-3.3-70b-instruct:free')
  );
  const [scoutAiProvider, setScoutAiProvider] = useState<AiModelChoice>(() =>
    readStorage<AiModelChoice>(STORAGE_KEYS.SCOUT_AI_PROVIDER, 'gemini-lite')
  );
  const [scoutCustomModel, setScoutCustomModel] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.SCOUT_CUSTOM_MODEL, 'meta-llama/llama-3.3-70b-instruct:free')
  );
  const [providerAvailability, setProviderAvailability] = useState<ProviderAvailability>({
    hasGemini: true,
    hasOpenRouter: false,
    hasOpenAI: false,
    hasAnthropic: false,
    hasGroq: false,
    hasCerebras: false,
    hasMistral: false,
    hasSambaNova: false,
    hasHuggingFace: false,
    tokscriptEnvSlots: 0,
    hasWebhookSecret: false,
    keyCounts: {},
  });

  // TokScript MCP Pool & Engagement Inspector state
  const [tokscriptAccounts, setTokscriptAccounts] = useState<TokscriptAccountSlot[]>([]);
  const [tokscriptTools, setTokscriptTools] = useState<TokscriptMcpTool[]>([]);
  const [tokscriptItems, setTokscriptItems] = useState<TokscriptInspectItem[]>([]);
  const [tokscriptMetaNote, setTokscriptMetaNote] = useState<string | null>(null);
  const [isConnectingTokscript, setIsConnectingTokscript] = useState(false);
  const [isLoadingTokscriptTools, setIsLoadingTokscriptTools] = useState(false);
  const [isInspectingTokscript, setIsInspectingTokscript] = useState(false);
  const [tokscriptError, setTokscriptError] = useState<string | null>(null);
  const tokscriptPopupRef = useRef<Window | null>(null);

  // TranscriptAPI (YouTube) Browser OAuth MCP Pool state
  const [transcriptAccounts, setTranscriptAccounts] = useState<TokscriptAccountSlot[]>([]);
  const [transcriptTools, setTranscriptTools] = useState<TokscriptMcpTool[]>([]);
  const [isConnectingTranscript, setIsConnectingTranscript] = useState(false);
  const [isLoadingTranscriptTools, setIsLoadingTranscriptTools] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const transcriptPopupRef = useRef<Window | null>(null);

  // Webhooks state
  const [inboundWebhooks, setInboundWebhooks] = useState<InboundWebhookItem[]>([]);
  const [outboundWebhookUrl, setOutboundWebhookUrl] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.OUTBOUND_WEBHOOK_URL, '')
  );
  const [webhookStatusMsg, setWebhookStatusMsg] = useState<string | null>(null);
  const [webhookError, setWebhookError] = useState<string | null>(null);
  const [isPushingWebhook, setIsPushingWebhook] = useState(false);

  // Supabase cloud sync + keep-alive state
  const [isPingingSupabase, setIsPingingSupabase] = useState(false);
  const [supabaseStatusMsg, setSupabaseStatusMsg] = useState<string | null>(null);
  const [supabaseError, setSupabaseError] = useState<string | null>(null);
  const supabaseHydratedRef = useRef(false);

  // System Pre-Push / Deploy Diagnostics
  const [isRunningDiagnostics, setIsRunningDiagnostics] = useState(false);
  const [diagnosticsReport, setDiagnosticsReport] = useState<SystemDiagnosticsReport | null>(null);

  const refreshTokscriptAccounts = useCallback(async () => {
    try {
      const r = await fetch('/api/tokscript/accounts', { credentials: 'include' });
      if (!r.ok) return;
      const data = await r.json();
      if (Array.isArray(data.accounts)) {
        setTokscriptAccounts(data.accounts as TokscriptAccountSlot[]);
      }
    } catch {
      // ignore initial fetch error
    }
  }, []);

  const refreshTranscriptAccounts = useCallback(async () => {
    try {
      const r = await fetch('/api/transcriptapi/accounts', { credentials: 'include' });
      if (!r.ok) return;
      const data = await r.json();
      if (Array.isArray(data.accounts)) {
        setTranscriptAccounts(data.accounts as TokscriptAccountSlot[]);
      }
    } catch {
      // ignore initial fetch error
    }
  }, []);

  const refreshWebhooks = useCallback(async () => {
    try {
      const r = await fetch('/api/webhooks/inbound');
      if (!r.ok) return;
      const data = await r.json();
      if (Array.isArray(data.items)) {
        setInboundWebhooks(data.items as InboundWebhookItem[]);
      }
    } catch {
      // ignore initial fetch error
    }
  }, []);

  useEffect(() => {
    fetch('/api/integrations/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setProviderAvailability({
            hasGemini: Boolean(data.hasGemini),
            hasOpenRouter: Boolean(data.hasOpenRouter),
            hasOpenAI: Boolean(data.hasOpenAI),
            hasAnthropic: Boolean(data.hasAnthropic),
            hasGroq: Boolean(data.hasGroq),
            hasCerebras: Boolean(data.hasCerebras),
            hasMistral: Boolean(data.hasMistral),
            hasSambaNova: Boolean(data.hasSambaNova),
            hasHuggingFace: Boolean(data.hasHuggingFace),
            tokscriptEnvSlots: Number(data.tokscriptEnvSlots || 0),
            hasWebhookSecret: Boolean(data.hasWebhookSecret),
            hasSupabase: Boolean(data.hasSupabase),
            hasTranscriptApi: Boolean(data.hasTranscriptApi),
            keyCounts: (data.keyCounts as Record<string, number>) || {},
          });
          if (data.hasSupabase) {
            fetch('/api/supabase/state')
              .then((sr) => (sr.ok ? sr.json() : null))
              .then((cloud) => {
                const st = cloud?.state;
                if (st) {
                  if (Array.isArray(st.savedScripts) && st.savedScripts.length > 0) {
                    setSavedScripts((prev) => mergeById(st.savedScripts as SavedScript[], prev));
                  }
                  if (Array.isArray(st.savedScoutStories) && st.savedScoutStories.length > 0) {
                    setSavedScoutStories((prev) =>
                      mergeById(st.savedScoutStories as SavedScoutStory[], prev)
                    );
                  }
                  if (Array.isArray(st.brainMemories) && st.brainMemories.length > 0) {
                    setBrainMemories((prev) => mergeById(st.brainMemories as BrainMemoryNode[], prev));
                  }
                  if (Array.isArray(st.brainJournal) && st.brainJournal.length > 0) {
                    setBrainJournal((prev) => mergeById(st.brainJournal as BrainJournalEntry[], prev));
                  }
                  if (Array.isArray(st.ingestedVideos) && st.ingestedVideos.length > 0) {
                    setIngestedVideos((prev) => mergeById(st.ingestedVideos as IngestedVideoItem[], prev));
                  }
                  if (Array.isArray(st.learnedToneProfiles) && st.learnedToneProfiles.length > 0) {
                    setLearnedToneProfiles((prev) =>
                      mergeById(st.learnedToneProfiles as LearnedToneProfile[], prev)
                    );
                  }
                }
              })
              .catch(() => {})
              .finally(() => {
                window.setTimeout(() => {
                  supabaseHydratedRef.current = true;
                }, 400);
              });
          }
        }
      })
      .catch(() => {});
    void refreshTokscriptAccounts();
    void refreshTranscriptAccounts();
    void refreshWebhooks();
  }, [refreshTokscriptAccounts, refreshTranscriptAccounts, refreshWebhooks]);

  // Debounced cloud sync to Supabase whenever persistent workspace data changes
  useEffect(() => {
    if (!providerAvailability.hasSupabase || !supabaseHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      fetch('/api/supabase/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          savedScripts,
          savedScoutStories,
          brainMemories,
          brainJournal,
          ingestedVideos,
          learnedToneProfiles,
        }),
      }).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    providerAvailability.hasSupabase,
    savedScripts,
    savedScoutStories,
    brainMemories,
    brainJournal,
    ingestedVideos,
    learnedToneProfiles,
  ]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.OUTBOUND_WEBHOOK_URL,
        JSON.stringify(outboundWebhookUrl)
      );
    } catch {
      // ignore storage errors
    }
  }, [outboundWebhookUrl]);

  useEffect(() => {
    const handleOAuthMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as { type?: string; error?: string } | null;
      if (!payload) return;

      if (payload.type === 'TOKSCRIPT_OAUTH_SUCCESS') {
        if (tokscriptPopupRef.current && event.source !== tokscriptPopupRef.current) return;
        setIsConnectingTokscript(false);
        setTokscriptError(null);
        void refreshTokscriptAccounts();
      } else if (payload.type === 'TOKSCRIPT_OAUTH_ERROR') {
        if (tokscriptPopupRef.current && event.source !== tokscriptPopupRef.current) return;
        setIsConnectingTokscript(false);
        setTokscriptError(payload.error || 'TokScript browser login did not complete.');
      } else if (payload.type === 'TRANSCRIPTAPI_OAUTH_SUCCESS') {
        if (transcriptPopupRef.current && event.source !== transcriptPopupRef.current) return;
        setIsConnectingTranscript(false);
        setTranscriptError(null);
        void refreshTranscriptAccounts();
      } else if (payload.type === 'TRANSCRIPTAPI_OAUTH_ERROR') {
        if (transcriptPopupRef.current && event.source !== transcriptPopupRef.current) return;
        setIsConnectingTranscript(false);
        setTranscriptError(payload.error || 'YouTube TranscriptAPI browser login did not complete.');
      }
    };
    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [refreshTokscriptAccounts, refreshTranscriptAccounts]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.BRAIN_AI_PROVIDER, JSON.stringify(brainAiProvider));
    } catch {
      // Ignore storage errors
    }
  }, [brainAiProvider]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.BRAIN_CUSTOM_MODEL, JSON.stringify(brainCustomModel));
    } catch {
      // Ignore storage errors
    }
  }, [brainCustomModel]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.STUDIO_AI_PROVIDER, JSON.stringify(studioAiProvider));
    } catch {
      // Ignore storage errors
    }
  }, [studioAiProvider]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.STUDIO_CUSTOM_MODEL, JSON.stringify(studioCustomModel));
    } catch {
      // Ignore storage errors
    }
  }, [studioCustomModel]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.SCOUT_AI_PROVIDER, JSON.stringify(scoutAiProvider));
    } catch {
      // Ignore storage errors
    }
  }, [scoutAiProvider]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.SCOUT_CUSTOM_MODEL, JSON.stringify(scoutCustomModel));
    } catch {
      // Ignore storage errors
    }
  }, [scoutCustomModel]);

  const getModesLabel = (ids: ScriptModeId[]) =>
    ids
      .map((id) => SCRIPT_MODES.find((m) => m.id === id)?.label || id)
      .join(' + ');

  const voice = useVoiceInput();
  const toneCoach = useToneCoach({
    deckId: deck?.id,
    vibe: deck?.resolvedVibe || (Array.isArray(selectedVibe) ? selectedVibe.join(' + ') : selectedVibe),
    mode: deck?.resolvedMode || getModesLabel(selectedMode),
    hookText: deck?.hook,
    beats: deck?.scriptBeats,
    fullScript: deck?.fullScript,
    learnedProfiles: learnedToneProfiles,
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.SAVED_SCRIPTS, JSON.stringify(savedScripts));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedScripts]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.SAVED_SCOUT_STORIES,
        JSON.stringify(savedScoutStories)
      );
    } catch {
      // Ignore storage errors
    }
  }, [savedScoutStories]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.MODE_VIBES, JSON.stringify(modeVibes));
    } catch {
      // Ignore storage quota errors
    }
  }, [modeVibes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.BRAIN_MEMORIES, JSON.stringify(brainMemories));
    } catch {
      // Ignore storage quota errors
    }
  }, [brainMemories]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.BRAIN_JOURNAL, JSON.stringify(brainJournal));
    } catch {
      // Ignore storage quota errors
    }
  }, [brainJournal]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.BRAIN_VIDEOS, JSON.stringify(ingestedVideos));
    } catch {
      // Ignore storage quota errors
    }
  }, [ingestedVideos]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.BRAIN_AUTO_LEARN, JSON.stringify(autoLearnEnabled));
    } catch {
      // Ignore storage quota errors
    }
  }, [autoLearnEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.BRAIN_LAST_CYCLE, JSON.stringify(lastLearnedAt));
    } catch {
      // Ignore storage quota errors
    }
  }, [lastLearnedAt]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.TONE_PROFILES,
        JSON.stringify(learnedToneProfiles)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [learnedToneProfiles]);

  const getActiveBrainPayload = () => {
    const valid = brainMemories.filter((m): m is BrainMemoryNode => Boolean(m && typeof m === 'object' && m.title));
    const pinned = valid.filter((m) => m.pinned);
    const others = valid.filter((m) => !m.pinned);
    return [...pinned, ...others].slice(0, 10).map((m) => ({
      category: m.category || 'Creator Voice',
      title: m.title,
      insight: m.insight || '',
      exampleSnippet: m.exampleSnippet || '',
    }));
  };

  const handleRunLearnCycle = useCallback(async () => {
    if (learningInFlightRef.current) return;
    learningInFlightRef.current = true;
    const attemptNow = Date.now();
    lastAutoAttemptRef.current = attemptNow;
    try {
      window.localStorage.setItem(STORAGE_KEYS.BRAIN_LAST_ATTEMPT, JSON.stringify(attemptNow));
    } catch {
      // Ignore storage quota errors
    }

    setBrainError(null);
    setIsLearningCycle(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 35000);

    try {
      const res = await fetch('/api/brain/learn-cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          existingTitles: (brainMemoriesRef.current || [])
            .filter((m): m is BrainMemoryNode => Boolean(m && typeof m === 'object' && m.title))
            .map((m) => m.title),
          recentStoryTopics: (savedScriptsRef.current || [])
            .filter((s) => Boolean(s && s.deck && s.deck.title))
            .slice(0, 5)
            .map((s) => s.deck.title),
          aiProvider: brainAiProvider,
          customModel: brainCustomModel,
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Learning cycle failed.');
      if (data.newMemory && typeof data.newMemory === 'object') {
        const mem: BrainMemoryNode = {
          id: String(data.newMemory.id || `mem_${Date.now()}`),
          category: String(data.newMemory.category || 'Creator Voice') as BrainMemoryNode['category'],
          title: String(data.newMemory.title || 'Creator Storytelling Instinct'),
          insight: String(data.newMemory.insight || ''),
          exampleSnippet: String(data.newMemory.exampleSnippet || ''),
          sourceName: String(data.newMemory.sourceName || 'Creator Brain'),
          pinned: Boolean(data.newMemory.pinned),
          createdAt: String(data.newMemory.createdAt || new Date().toISOString()),
        };
        setBrainMemories((prev) => [mem, ...prev]);
      }
      if (data.journalEntry && typeof data.journalEntry === 'object') {
        setBrainJournal((prev) => [data.journalEntry as BrainJournalEntry, ...prev].slice(0, 30));
      }
      setLastLearnedAt(new Date().toISOString());
    } catch (err) {
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      setBrainError(
        isTimeout
          ? 'Learning cycle timed out after 35s. Please try again in a moment.'
          : err instanceof Error
            ? err.message
            : 'Learning cycle failed.'
      );
    } finally {
      window.clearTimeout(timeoutId);
      learningInFlightRef.current = false;
      setIsLearningCycle(false);
    }
  }, [brainAiProvider, brainCustomModel]);

  // Token-safe auto-learn trigger when opening Creator Brain (max 1 attempt per 30 minutes, even on error)
  useEffect(() => {
    if (activeSection !== 'brain' || !autoLearnEnabled || learningInFlightRef.current) return;
    const lastSuccessTs = lastLearnedAt ? new Date(lastLearnedAt).getTime() : 0;
    const lastTs = Math.max(lastSuccessTs, lastAutoAttemptRef.current);
    const elapsed = Date.now() - lastTs;
    if (elapsed >= AUTO_LEARN_COOLDOWN_MS) {
      void handleRunLearnCycle();
    }
  }, [activeSection, autoLearnEnabled, handleRunLearnCycle, lastLearnedAt]);

  const createBrainJobId = useCallback((mode: BrainIngestMode) => {
    jobSeqRef.current += 1;
    const suffix =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().slice(0, 8)
        : `${Date.now()}_${jobSeqRef.current}`;
    return `job_${mode}_${suffix}`;
  }, []);

  const updateBrainJob = useCallback(
    (
      jobId: string,
      updater: Partial<BrainIngestJob> | ((curr: BrainIngestJob) => BrainIngestJob)
    ) => {
      setBrainJobs((prev) =>
        prev.map((job) => {
          if (job.id !== jobId) return job;
          return typeof updater === 'function' ? updater(job) : { ...job, ...updater };
        })
      );
    },
    []
  );

  const dismissBrainJob = useCallback((jobId: string) => {
    const cancelFn = jobCancelMapRef.current.get(jobId);
    if (cancelFn) {
      cancelFn();
      jobCancelMapRef.current.delete(jobId);
    }
    setBrainJobs((prev) => prev.filter((job) => job.id !== jobId));
  }, []);

  const clearFinishedBrainJobs = useCallback(() => {
    setBrainJobs((prev) => prev.filter((job) => job.status === 'running'));
  }, []);

  const applyBrainIngestPayload = useCallback(
    (
      jobId: string,
      data: {
        ingestedVideos?: IngestedVideoItem[];
        newMemories?: BrainMemoryNode[];
        journalEntry?: BrainJournalEntry;
      }
    ) => {
      const idTag = jobId.slice(-8);
      if (Array.isArray(data.ingestedVideos) && data.ingestedVideos.length > 0) {
        const stampedVideos = data.ingestedVideos
          .filter((v): v is IngestedVideoItem => Boolean(v && typeof v === 'object'))
          .map((v, idx) => ({
            ...v,
            id: `${v.id || 'vid'}_${idTag}_${idx}`,
            title: v.title || 'Creator Video',
            creator: v.creator || 'Creator Source',
          }));
        if (stampedVideos.length > 0) {
          setIngestedVideos((prev) => [...stampedVideos, ...prev].slice(0, 60));
        }
      }
      if (Array.isArray(data.newMemories) && data.newMemories.length > 0) {
        const stampedMemories = data.newMemories
          .filter((m): m is BrainMemoryNode => Boolean(m && typeof m === 'object'))
          .map((m, idx) => ({
            ...m,
            id: `${m.id || 'mem'}_${idTag}_${idx}`,
            title: m.title || 'Creator Style Pattern',
            category: m.category || 'Creator Voice',
          }));
        if (stampedMemories.length > 0) {
          setBrainMemories((prev) => [...stampedMemories, ...prev]);
        }
      }
      if (data.journalEntry && typeof data.journalEntry === 'object') {
        const stampedJournal: BrainJournalEntry = {
          ...data.journalEntry,
          id: `${data.journalEntry.id || 'journal'}_${idTag}`,
        };
        setBrainJournal((prev) => [stampedJournal, ...prev].slice(0, 40));
      }
    },
    []
  );

  const handleBrainIngest = useCallback(
    (
      mode: 'creator-search' | 'batch-links' | 'transcripts',
      queryOrInput: string
    ): string => {
      const jobId = createBrainJobId(mode);
      const stageMessages =
        mode === 'creator-search'
          ? [
              'Searching creator profile & clips...',
              'Reading hooks & story structure...',
              'Distilling creator instincts...',
            ]
          : mode === 'batch-links'
            ? [
                'Fetching video metadata...',
                'Inspecting links & captions...',
                'Saving patterns to Brain...',
              ]
            : [
                'Reading transcript cadence...',
                'Extracting tone & hooks...',
                'Saving patterns to Brain...',
              ];

      const newJob: BrainIngestJob = {
        id: jobId,
        mode,
        label: buildBrainJobLabel(mode, queryOrInput),
        status: 'running',
        progress: 14,
        stageLabel: stageMessages[0],
        error: null,
        startedAt: new Date().toISOString(),
      };

      setBrainJobs((prev) => [newJob, ...prev].slice(0, 24));

      const controller = new AbortController();
      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 45000);

      const progressTimer = window.setInterval(() => {
        updateBrainJob(jobId, (curr) => {
          if (curr.status !== 'running') return curr;
          const nextProgress = Math.min(90, curr.progress + (curr.progress < 50 ? 11 : 6));
          const stageIdx = nextProgress < 42 ? 0 : nextProgress < 72 ? 1 : 2;
          return {
            ...curr,
            progress: nextProgress,
            stageLabel: stageMessages[stageIdx] || curr.stageLabel,
          };
        });
      }, 900);

      jobCancelMapRef.current.set(jobId, () => {
        window.clearTimeout(timeoutId);
        window.clearInterval(progressTimer);
        controller.abort();
      });

      void (async () => {
        try {
          const res = await fetch('/api/brain/ingest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode,
              queryOrInput,
              aiProvider: brainAiProvider,
              customModel: brainCustomModel,
            }),
            signal: controller.signal,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Failed to absorb content.');

          applyBrainIngestPayload(jobId, data);
          updateBrainJob(jobId, {
            status: 'done',
            progress: 100,
            stageLabel: `Added ${data.newMemories?.length || 1} instincts to Brain`,
            error: null,
            completedAt: new Date().toISOString(),
          });
        } catch (err) {
          const isAbort = err instanceof DOMException && err.name === 'AbortError';
          if (isAbort && !timedOut) {
            return;
          }
          const msg = timedOut
            ? 'Request timed out after 45s. Try one creator/fewer links or retry in a moment.'
            : err instanceof Error
              ? err.message
              : 'Failed to absorb content.';
          updateBrainJob(jobId, {
            status: 'error',
            progress: 0,
            stageLabel: '',
            error: msg,
            completedAt: new Date().toISOString(),
          });
        } finally {
          window.clearTimeout(timeoutId);
          window.clearInterval(progressTimer);
          jobCancelMapRef.current.delete(jobId);
        }
      })();

      return jobId;
    },
    [applyBrainIngestPayload, brainAiProvider, brainCustomModel, createBrainJobId, updateBrainJob]
  );

  const handleBrainVideoUpload = useCallback(
    (params: { file: File; creatorName: string; platform: string }): string => {
      const mode: BrainIngestMode = 'video-upload';
      const jobId = createBrainJobId(mode);
      const label = params.creatorName
        ? `${params.creatorName} (${params.file.name.slice(0, 18)})`
        : params.file.name;

      const newJob: BrainIngestJob = {
        id: jobId,
        mode,
        label: label.length > 36 ? `${label.slice(0, 36)}…` : label,
        status: 'running',
        progress: 5,
        stageLabel: 'Uploading video...',
        error: null,
        startedAt: new Date().toISOString(),
      };

      setBrainJobs((prev) => [newJob, ...prev].slice(0, 24));

      const xhr = new XMLHttpRequest();
      let analysisTimer: number | null = null;

      const clearTimer = () => {
        if (analysisTimer !== null) {
          window.clearInterval(analysisTimer);
          analysisTimer = null;
        }
      };

      jobCancelMapRef.current.set(jobId, () => {
        clearTimer();
        xhr.abort();
      });

      xhr.open('POST', '/api/brain/ingest-video');
      xhr.timeout = 120000;
      xhr.setRequestHeader('Content-Type', params.file.type || 'video/mp4');
      xhr.setRequestHeader('x-file-name', encodeURIComponent(params.file.name));
      xhr.setRequestHeader('x-creator-name', params.creatorName || 'Uploaded Creator');
      xhr.setRequestHeader('x-platform', params.platform || 'TikTok / YouTube');

      xhr.upload.onprogress = (ev) => {
        if (!ev.lengthComputable) return;
        const uploadPct = Math.round((ev.loaded / ev.total) * 50);
        updateBrainJob(jobId, {
          status: 'running',
          progress: Math.max(8, uploadPct),
          stageLabel:
            uploadPct >= 50
              ? 'AI watching video & listening to delivery...'
              : `Uploading video (${Math.round((ev.loaded / ev.total) * 100)}%)...`,
        });

        if (ev.loaded >= ev.total && analysisTimer === null) {
          analysisTimer = window.setInterval(() => {
            updateBrainJob(jobId, (curr) => {
              if (curr.status !== 'running') return curr;
              const nextP = Math.min(94, curr.progress + (curr.progress < 75 ? 5 : 2));
              return {
                ...curr,
                progress: nextP,
                stageLabel:
                  nextP < 75
                    ? 'Listening to vocal cadence & pauses...'
                    : 'Extracting speaking style into Brain...',
              };
            });
          }, 1100);
        }
      };

      xhr.onload = () => {
        clearTimer();
        jobCancelMapRef.current.delete(jobId);
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status < 200 || xhr.status >= 300) {
            throw new Error(data.error || `Video analysis failed (${xhr.status}).`);
          }
          applyBrainIngestPayload(jobId, data);
          const vid = data.ingestedVideos?.[0] as IngestedVideoItem | undefined;
          if (vid?.learnedTakeaway) {
            const newProfile: LearnedToneProfile = {
              id: `tone_${Date.now()}_${jobId.slice(-6)}`,
              name: vid.creator || params.creatorName || 'Uploaded Creator',
              platform: params.platform || 'Video',
              baseVoice: 'DylanStyle',
              styleNotes: vid.learnedTakeaway,
              createdAt: new Date().toISOString(),
            };
            setLearnedToneProfiles((prev) => [newProfile, ...prev].slice(0, 12));
          }
          updateBrainJob(jobId, {
            status: 'done',
            progress: 100,
            stageLabel: `Learned ${data.newMemories?.length || 1} instincts from video`,
            error: null,
            completedAt: new Date().toISOString(),
          });
        } catch (err) {
          updateBrainJob(jobId, {
            status: 'error',
            progress: 0,
            stageLabel: '',
            error: err instanceof Error ? err.message : 'Could not analyze video.',
            completedAt: new Date().toISOString(),
          });
        }
      };

      xhr.onerror = () => {
        clearTimer();
        jobCancelMapRef.current.delete(jobId);
        updateBrainJob(jobId, {
          status: 'error',
          progress: 0,
          stageLabel: '',
          error: 'Network error uploading video. Check connection and try again.',
          completedAt: new Date().toISOString(),
        });
      };

      xhr.ontimeout = () => {
        clearTimer();
        jobCancelMapRef.current.delete(jobId);
        updateBrainJob(jobId, {
          status: 'error',
          progress: 0,
          stageLabel: '',
          error: 'Video analysis timed out after 120s. Try a shorter clip under 80 MB.',
          completedAt: new Date().toISOString(),
        });
      };

      xhr.send(params.file);
      return jobId;
    },
    [applyBrainIngestPayload, createBrainJobId, updateBrainJob]
  );

  const handleSelectMode = (modeId: ScriptModeId) => {
    setSelectedMode((prev) => {
      const exists = prev.includes(modeId);
      let next: ScriptModeId[];
      if (exists) {
        if (prev.length === 1) return prev;
        next = prev.filter((id) => id !== modeId);
      } else {
        next = [...prev, modeId];
      }
      if (next.length === 1) {
        const meta = SCRIPT_MODES.find((m) => m.id === next[0]);
        const remembered = modeVibes[next[0]];
        setSelectedVibe(remembered || (meta?.defaultVibe ? [meta.defaultVibe] : ['Investigative']));
      }
      return next;
    });
  };

  const handleSelectSingleMode = (modeId: ScriptModeId) => {
    setSelectedMode([modeId]);
    const meta = SCRIPT_MODES.find((m) => m.id === modeId);
    const remembered = modeVibes[modeId];
    setSelectedVibe(remembered || (meta?.defaultVibe ? [meta.defaultVibe] : ['Investigative']));
  };

  const handleSelectVibe = (vibe: ScriptVibeId) => {
    setSelectedVibe((prev) => {
      const exists = prev.includes(vibe);
      let next: ScriptVibeId[];
      if (exists) {
        if (prev.length === 1) return prev;
        next = prev.filter((v) => v !== vibe);
      } else {
        next = [...prev, vibe];
      }
      setModeVibes((vm) => ({ ...vm, [selectedMode[0] || 'smart-mode']: next }));
      return next;
    });
  };

  const switchMobileTab = (tab: 'editor' | 'output') => {
    setMobileTab(tab);
    if (tab === 'output') {
      setHasUnreadOutput(false);
    }
  };

  const handleNewStory = () => {
    voice.stopListening();
    setStoryInput('');
    setQuickVerification(null);
    setBriefing(null);
    setAnswers({});
    setSelectedAngle('');
    setHooks([]);
    setSelectedHookId('');
    setCustomHook('');
    setDeck(null);
    setDeckHistory([]);
    setEditMessages([]);
    setStudioError(null);
    setActiveSection('studio');
    setMobileTab('editor');
  };

  const handleVerifyStudioStory = async () => {
    if (!storyInput.trim() || isVerifyingStory) return;
    setStudioError(null);
    setIsVerifyingStory(true);
    const allowNonNews =
      selectedMode.includes('story-discovery') || selectedMode.includes('world-gone-wild');
    try {
      const res = await fetch('/api/verify-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyInput,
          allowNonNews,
          aiProvider: studioAiProvider,
          customModel: studioCustomModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Fact-check request failed.');
      setQuickVerification(data as VerificationReport);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Fact-check request failed.');
    } finally {
      setIsVerifyingStory(false);
    }
  };

  // Mode label helper defined above toneCoach

  const formatInterviewAnswers = () => {
    if (!briefing) return [];
    return briefing.interviewQuestions
      .map((q) => ({
        question: q.question,
        answer: (answers[q.id] || '').trim(),
      }))
      .filter((item) => item.answer.length > 0);
  };

  // Step 1 (Guided) or Quick Generate
  const handlePrimaryGenerate = async () => {
    if (!storyInput.trim()) return;
    voice.stopListening();
    setStudioError(null);
    setIsLoading(true);
    setMobileTab('output');
    setHasUnreadOutput(false);

    if (workflowMode === 'guided') {
      setLoadingLabel('Searching live web sources & preparing 5 creator questions...');
      setBriefing(null);
      setHooks([]);
      setSelectedHookId('');
      setDeck(null);
      try {
        const res = await fetch('/api/research-briefing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            storyInput,
            mode: getModesLabel(selectedMode),
            audience,
            existingVerification: quickVerification,
            aiProvider: studioAiProvider,
            customModel: studioCustomModel,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to research story.');
        setBriefing(data as ResearchBriefing);
        setAnswers({});
        setSelectedAngle((data as ResearchBriefing).suggestedAngles?.[0] || '');
      } catch (err) {
        setStudioError(err instanceof Error ? err.message : 'Research request failed.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    setLoadingLabel('Researching story & building full production deck...');
    setBriefing(null);
    setHooks([]);
    try {
      const res = await fetch('/api/generate-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyInput,
          mode: getModesLabel(selectedMode),
          vibe: selectedVibe,
          durationSeconds,
          autoDuration: durationMode === 'auto',
          audience,
          formatStyle,
          existingVerification: quickVerification,
          brainMemories: getActiveBrainPayload(),
          aiProvider: studioAiProvider,
          customModel: studioCustomModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate script.');
      setDeck(data as ProductionDeck);
      setDeckHistory([]);
      setEditMessages([]);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Script generation failed.');
    } finally {
      setIsLoading(false);
    }
  };

  // Step 2 (Guided): Generate 5 Hooks
  const handleGenerateHooks = async () => {
    voice.stopListening();
    setStudioError(null);
    setIsLoadingHooks(true);
    const activeBriefing = briefing || {
      headline: (storyInput || 'Breaking Story').slice(0, 60),
      summary: storyInput || 'User input story breakdown.',
      keyFacts: ['Central topic under investigation.'],
      onlineReactions: ['Active audience discussion.'],
      suggestedAngles: ['Lead with the core development.'],
      interviewQuestions: [],
      sources: [],
    };
    try {
      const res = await fetch('/api/generate-hooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyInput,
          briefing: activeBriefing,
          answers: formatInterviewAnswers(),
          audience,
          mode: getModesLabel(selectedMode),
          vibe: selectedVibe,
          brainMemories: getActiveBrainPayload(),
          aiProvider: studioAiProvider,
          customModel: studioCustomModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate 5 hooks.');
      const generatedHooks = (data.hooks || []) as HookOption[];
      setHooks(generatedHooks);
      if (generatedHooks[0]) {
        setSelectedHookId(generatedHooks[0].id);
      }
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Hook generation failed.');
    } finally {
      setIsLoadingHooks(false);
    }
  };

  // Step 3 (Guided): Build Final Script from chosen Hook + 5 Answers
  const handleBuildFinalScript = async () => {
    voice.stopListening();
    setStudioError(null);
    setIsLoading(true);
    setLoadingLabel('Writing script, 5 hashtags, 10 captions & video/B-roll links...');
    const activeBriefing = briefing || {
      headline: (storyInput || 'Breaking Story').slice(0, 60),
      summary: storyInput || 'User input story breakdown.',
      keyFacts: ['Central topic under investigation.'],
      onlineReactions: ['Active audience discussion.'],
      suggestedAngles: ['Lead with the core development.'],
      interviewQuestions: [],
      sources: [],
    };
    try {
      const chosenOption = hooks.find((h) => h.id === selectedHookId);
      const res = await fetch('/api/generate-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyInput,
          mode: getModesLabel(selectedMode),
          vibe: selectedVibe,
          durationSeconds,
          autoDuration: durationMode === 'auto',
          audience,
          formatStyle,
          selectedHook: selectedHookId === 'custom' ? '' : chosenOption?.hookText || '',
          customHook: selectedHookId === 'custom' ? customHook : '',
          selectedAngle,
          briefing: activeBriefing,
          answers: formatInterviewAnswers(),
          brainMemories: getActiveBrainPayload(),
          aiProvider: studioAiProvider,
          customModel: studioCustomModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to build script.');
      setDeck(data as ProductionDeck);
      setDeckHistory([]);
      setEditMessages([]);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Final script build failed.');
    } finally {
      setIsLoading(false);
    }
  };

  // Edit Chat Handler
  const handleSendEdit = async (instruction: string) => {
    if (!deck) return;
    voice.stopListening();
    setStudioError(null);
    setIsEditing(true);

    const userMsg: EditMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      text: instruction,
      timestamp: new Date().toISOString(),
    };
    setEditMessages((prev) => [...prev, userMsg]);

    try {
      const res = await fetch('/api/edit-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentDeck: deck,
          editInstruction: instruction,
          formatStyle,
          aiProvider: studioAiProvider,
          customModel: studioCustomModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to apply edit.');

      setDeckHistory((prev) => [...prev, deck]);
      setDeck((prev) =>
        prev
          ? {
              ...prev,
              hook: data.hook,
              scriptBeats: data.scriptBeats,
              scriptLines: data.scriptLines,
              fullScript: data.fullScript,
              wordCount: data.wordCount,
              estimatedSeconds: data.estimatedSeconds,
            }
          : prev
      );

      const assistantMsg: EditMessage = {
        id: `msg_a_${Date.now()}`,
        role: 'assistant',
        text: data.changeNote || 'Updated script.',
        timestamp: new Date().toISOString(),
      };
      setEditMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Edit failed.');
    } finally {
      setIsEditing(false);
    }
  };

  const handleUndoEdit = () => {
    if (deckHistory.length === 0) return;
    const previous = deckHistory[deckHistory.length - 1];
    setDeck(previous);
    setDeckHistory((prev) => prev.slice(0, -1));
    setEditMessages((prev) => [
      ...prev,
      {
        id: `msg_undo_${Date.now()}`,
        role: 'assistant',
        text: 'Reverted to previous script version.',
        timestamp: new Date().toISOString(),
      },
    ]);
  };

  const isCurrentDeckSaved = Boolean(
    deck && savedScripts.some((item) => item.deck.id === deck.id)
  );

  const handleSaveDeck = () => {
    if (!deck || isCurrentDeckSaved) return;
    const entry: SavedScript = {
      id: `saved_${Date.now()}`,
      deck,
      storyInput,
      mode: selectedMode,
      vibe: selectedVibe,
      durationSeconds,
      savedAt: new Date().toISOString(),
    };
    setSavedScripts((prev) => [entry, ...prev].slice(0, 30));
  };

  const handleLoadSaved = (saved: SavedScript) => {
    setStoryInput(saved.storyInput);
    setSelectedMode(Array.isArray(saved.mode) ? saved.mode : [saved.mode]);
    setSelectedVibe(Array.isArray(saved.vibe) ? saved.vibe : [saved.vibe]);
    setDurationSeconds(saved.durationSeconds);
    setDeck(saved.deck);
    setBriefing(null);
    setHooks([]);
    setDeckHistory([]);
    setEditMessages([]);
    setActiveSection('studio');
    setMobileTab('output');
  };

  const handleSaveScoutStory = (story: ScoutStory) => {
    if (savedScoutStories.some((item) => item.story.id === story.id)) return;
    const item: SavedScoutStory = {
      id: `scout_save_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      story,
      savedAt: new Date().toISOString(),
    };
    setSavedScoutStories((prev) => [item, ...prev]);
  };

  const handleDeleteSavedScoutStory = (id: string) => {
    setSavedScoutStories((prev) => prev.filter((s) => s.id !== id));
  };

  const handleDeleteSaved = (id: string) => {
    setSavedScripts((prev) => prev.filter((s) => s.id !== id));
  };

  const handleRunScout = async (params: {
    selectedCategories: string[];
    categoryLimits: Record<string, number>;
  }) => {
    setScoutError(null);
    setIsScouting(true);
    try {
      const res = await fetch('/api/scout-stories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...params,
          aiProvider: scoutAiProvider,
          customModel: scoutCustomModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Story scouting failed.');
      setScoutStories(data.stories || []);
      setScoutMeta((data.meta as ScoutBatchMeta) || null);
    } catch (err) {
      setScoutError(err instanceof Error ? err.message : 'Story scouting failed.');
    } finally {
      setIsScouting(false);
    }
  };

  const handleVerifyScoutStory = async (story: ScoutStory) => {
    if (verifyingScoutId) return;
    setScoutError(null);
    setVerifyingScoutId(story.id);
    const allowNonNews =
      story.category === 'Crazy But True' || story.category === 'Real-Story Deep Dives';
    try {
      const res = await fetch('/api/verify-story', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyInput: `${story.headline}\n${story.summary}\nReported source: ${story.verificationSource}`,
          allowNonNews,
          aiProvider: scoutAiProvider,
          customModel: scoutCustomModel,
        }),
      });
      const data = (await res.json()) as VerificationReport & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Verification failed.');

      const applyPatch = (s: ScoutStory): ScoutStory =>
        s.id !== story.id
          ? s
          : {
              ...s,
              publishedDate: data.publishedDate || s.publishedDate,
              verificationStatus: data.verdict,
              factCheckNote: `${data.confidenceLabel}: ${data.summary}`,
              freshnessTag: allowNonNews
                ? 'Evergreen (Non-News)'
                : data.isRecentNews
                  ? 'Breaking / Recent'
                  : 'This Month',
              url: data.sources?.[0]?.url || s.url,
            };

      setScoutStories((prev) => prev.map(applyPatch));
      setSavedScoutStories((prev) =>
        prev.map((item) => ({ ...item, story: applyPatch(item.story) }))
      );
    } catch (err) {
      setScoutError(err instanceof Error ? err.message : 'Could not verify story.');
    } finally {
      setVerifyingScoutId(null);
    }
  };

  const handleLoadScoutStory = (story: ScoutStory) => {
    const combined = `${story.headline}\n\n${story.summary}\nAngle: ${story.strongestAngle}\nSource: ${story.verificationSource} (${story.url})`;
    setStoryInput(combined);
    setQuickVerification(
      story.verificationStatus === 'verified'
        ? {
            verdict: 'verified',
            confidenceLabel: `Verified via ${story.verificationSource}`,
            publishedDate: story.publishedDate || 'Recent',
            isRecentNews: story.freshnessTag !== 'Evergreen (Non-News)',
            summary: story.factCheckNote || `Verified from ${story.verificationSource}.`,
            checkedAt: new Date().toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            }),
            searchUsed: true,
            sources: story.url
              ? [{ title: story.verificationSource || 'Source', url: story.url }]
              : [],
          }
        : null
    );
    setBriefing(null);
    setHooks([]);
    setDeck(null);
    setActiveSection('studio');
    setMobileTab('editor');
  };

  const handleConnectTokscriptOAuth = async (label: string) => {
    setTokscriptError(null);
    setIsConnectingTokscript(true);
    try {
      const qs = label.trim() ? `?label=${encodeURIComponent(label.trim())}` : '';
      const res = await fetch(`/api/tokscript/oauth/url${qs}`, { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start TokScript OAuth.');

      const popup = window.open(data.url, 'tokscript_oauth', 'width=600,height=720');
      if (!popup) {
        setIsConnectingTokscript(false);
        setTokscriptError('Popup was blocked by the browser. Please allow popups and try again.');
        return;
      }
      tokscriptPopupRef.current = popup;
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          setIsConnectingTokscript(false);
          void refreshTokscriptAccounts();
        }
      }, 600);
    } catch (err) {
      setIsConnectingTokscript(false);
      setTokscriptError(err instanceof Error ? err.message : 'TokScript connection failed.');
    }
  };

  const handleDisconnectTokscriptSlot = async (slotId: string) => {
    setTokscriptError(null);
    try {
      const res = await fetch(`/api/tokscript/accounts/${encodeURIComponent(slotId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove TokScript slot.');
      setTokscriptAccounts(data.accounts || []);
    } catch (err) {
      setTokscriptError(err instanceof Error ? err.message : 'Could not remove slot.');
    }
  };

  const handleDiscoverTokscriptTools = async () => {
    setTokscriptError(null);
    setIsLoadingTokscriptTools(true);
    try {
      const res = await fetch('/api/tokscript/tools', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not fetch TokScript MCP tools.');
      setTokscriptTools(data.tools || []);
      if (data.accounts) setTokscriptAccounts(data.accounts);
      setTokscriptMetaNote(`Discovered ${data.tools?.length || 0} tools via ${data.slotLabel}`);
    } catch (err) {
      setTokscriptError(err instanceof Error ? err.message : 'Failed to list MCP tools.');
    } finally {
      setIsLoadingTokscriptTools(false);
    }
  };

  const handleConnectTranscriptOAuth = async (label: string) => {
    setTranscriptError(null);
    setIsConnectingTranscript(true);
    try {
      const qs = label.trim() ? `?label=${encodeURIComponent(label.trim())}` : '';
      const res = await fetch(`/api/transcriptapi/oauth/url${qs}`, { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start YouTube TranscriptAPI OAuth.');

      const popup = window.open(data.url, 'transcriptapi_oauth', 'width=600,height=740');
      if (!popup) {
        setIsConnectingTranscript(false);
        setTranscriptError('Popup was blocked by the browser. Please allow popups and try again.');
        return;
      }
      transcriptPopupRef.current = popup;
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          setIsConnectingTranscript(false);
          void refreshTranscriptAccounts();
        }
      }, 600);
    } catch (err) {
      setIsConnectingTranscript(false);
      setTranscriptError(err instanceof Error ? err.message : 'YouTube MCP connection failed.');
    }
  };

  const handleDisconnectTranscriptSlot = async (slotId: string) => {
    setTranscriptError(null);
    try {
      const res = await fetch(`/api/transcriptapi/accounts/${encodeURIComponent(slotId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove YouTube MCP slot.');
      setTranscriptAccounts(data.accounts || []);
    } catch (err) {
      setTranscriptError(err instanceof Error ? err.message : 'Could not remove slot.');
    }
  };

  const handleDiscoverTranscriptTools = async () => {
    setTranscriptError(null);
    setIsLoadingTranscriptTools(true);
    try {
      const res = await fetch('/api/transcriptapi/tools', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not fetch YouTube MCP tools.');
      setTranscriptTools(data.tools || []);
      if (data.accounts) setTranscriptAccounts(data.accounts);
      setTokscriptMetaNote(
        `Discovered ${data.tools?.length || 0} YouTube MCP tools via ${data.slotLabel}`
      );
    } catch (err) {
      setTranscriptError(err instanceof Error ? err.message : 'Failed to list YouTube MCP tools.');
    } finally {
      setIsLoadingTranscriptTools(false);
    }
  };

  const handleInspectTokscript = async (params: {
    queryOrUrls: string;
    platformHint: 'auto' | 'tiktok' | 'instagram' | 'youtube';
  }) => {
    setTokscriptError(null);
    setIsInspectingTokscript(true);
    try {
      const res = await fetch('/api/tokscript/inspect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...params,
          aiProvider: scoutAiProvider,
          customModel: scoutCustomModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'TokScript lookup failed.');
      setTokscriptItems(data.items || []);
      if (Array.isArray(data.accounts)) setTokscriptAccounts(data.accounts);
      void refreshTranscriptAccounts();
      setTokscriptMetaNote(
        data.viaTokscriptMcp
          ? `Fetched via ${data.slotLabel} (Pool: ${data.poolSize} slot${data.poolSize === 1 ? '' : 's'})`
          : 'Public preview mode (connect YouTube TranscriptAPI MCP or TokScript MCP for exact metrics & full transcripts)'
      );
    } catch (err) {
      setTokscriptError(err instanceof Error ? err.message : 'Failed to inspect video/creator.');
    } finally {
      setIsInspectingTokscript(false);
    }
  };

  const handleSendTokscriptToStudio = (item: TokscriptInspectItem) => {
    const metricsBits = [
      item.metrics.views ? `${item.metrics.views.toLocaleString()} views` : null,
      item.metrics.likes ? `${item.metrics.likes.toLocaleString()} likes` : null,
      item.metrics.comments ? `${item.metrics.comments.toLocaleString()} comments` : null,
      item.metrics.shares ? `${item.metrics.shares.toLocaleString()} shares` : null,
    ].filter(Boolean);

    const formatted = `${item.title}\nCreator: ${item.creator} (${item.platform})${
      metricsBits.length ? `\nEngagement: ${metricsBits.join(' · ')}` : ''
    }${item.url ? `\nSource: ${item.url}` : ''}\n\nTranscript / Notes:\n${item.transcript}`;

    setStoryInput(formatted);
    setQuickVerification(null);
    setBriefing(null);
    setHooks([]);
    setDeck(null);
    setActiveSection('studio');
    setMobileTab('editor');
  };

  const handleSendTokscriptToBrain = (item: TokscriptInspectItem) => {
    const payload = item.url
      ? `${item.url}\nTranscript & engagement context (${item.metrics.views ?? '?'} views, ${item.metrics.likes ?? '?'} likes): ${item.transcript}`
      : `Creator ${item.creator} — ${item.title}\n${item.transcript}`;
    handleBrainIngest(item.url ? 'batch-links' : 'transcripts', payload);
    setActiveSection('brain');
  };

  const handleSendTestInboundWebhook = async () => {
    setWebhookError(null);
    setWebhookStatusMsg(null);
    try {
      const res = await fetch('/api/webhooks/inbound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'Test Trigger',
          headline: 'Test Viral Story Pushed via Webhook',
          url: 'https://www.bbc.com/news',
          notes: 'Sample payload sent from the Connections & MCP webhook tester.',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Webhook test failed.');
      setInboundWebhooks(data.items || []);
      setWebhookStatusMsg('Test incoming webhook received and added to inbox.');
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : 'Webhook test failed.');
    }
  };

  const handleDeleteInboundWebhook = async (id: string) => {
    setWebhookError(null);
    try {
      const res = await fetch(`/api/webhooks/inbound/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      setInboundWebhooks(data.items || []);
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : 'Could not delete webhook item.');
    }
  };

  const handleDispatchWebhook = async (event: string, payload: unknown) => {
    if (!outboundWebhookUrl.trim()) return;
    setWebhookError(null);
    setWebhookStatusMsg(null);
    setIsPushingWebhook(true);
    try {
      const res = await fetch('/api/webhooks/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: outboundWebhookUrl.trim(),
          event,
          payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Outgoing webhook failed.');
      setWebhookStatusMsg(`Sent "${event}" payload to webhook (HTTP ${data.status}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Outgoing webhook failed.';
      setWebhookError(msg);
      if (activeSection === 'studio') setStudioError(msg);
    } finally {
      setIsPushingWebhook(false);
    }
  };

  const handleLoadWebhookIntoStudio = (item: InboundWebhookItem) => {
    const text = `${item.headline}${item.notes ? `\n\n${item.notes}` : ''}${
      item.url ? `\nSource: ${item.url}` : ''
    }`;
    setStoryInput(text);
    setQuickVerification(null);
    setBriefing(null);
    setHooks([]);
    setDeck(null);
    setActiveSection('studio');
    setMobileTab('editor');
  };

  const handlePingSupabase = async () => {
    setSupabaseError(null);
    setSupabaseStatusMsg(null);
    setIsPingingSupabase(true);
    try {
      const res = await fetch('/api/supabase/ping', { method: 'POST' });
      const data = await res.json();
      if (!data.configured) {
        throw new Error(
          data.error ||
            'Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Secrets / Netlify Environment Variables first.'
        );
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Supabase keep-alive ping failed.');
      }
      setSupabaseStatusMsg(
        `Supabase keep-alive ping succeeded at ${new Date(data.pingedAt).toLocaleTimeString()}.`
      );
    } catch (err) {
      setSupabaseError(err instanceof Error ? err.message : 'Supabase keep-alive failed.');
    } finally {
      setIsPingingSupabase(false);
    }
  };

  const handleSyncWorkspaceToSupabase = async () => {
    setSupabaseError(null);
    setSupabaseStatusMsg(null);
    setIsPingingSupabase(true);
    try {
      const res = await fetch('/api/supabase/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          savedScripts,
          savedScoutStories,
          brainMemories,
          brainJournal,
          ingestedVideos,
          learnedToneProfiles,
        }),
      });
      const data = await res.json();
      if (!data.configured) {
        throw new Error(
          'Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Secrets / Netlify Environment Variables first—or click "Download Full Seed SQL (.sql)" to paste everything straight into Supabase SQL Editor!'
        );
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to sync workspace to Supabase.');
      }
      setSupabaseStatusMsg(
        `Synced ${savedScripts.length} scripts, ${savedScoutStories.length} stories, ${brainMemories.length} Brain rules, ${ingestedVideos.length} videos, and ${learnedToneProfiles.length} tone profiles to Supabase!`
      );
    } catch (err) {
      setSupabaseError(err instanceof Error ? err.message : 'Supabase sync failed.');
    } finally {
      setIsPingingSupabase(false);
    }
  };

  const buildSupabaseSql = () => `-- Gali News Studio — Complete Supabase Cloud Migration SQL
-- Includes tables, strict RLS, daily keep-alive seed, and ALL learned Brain data, videos, tones & saved scripts.
-- Paste into Supabase Dashboard -> SQL Editor -> Run.

create table if not exists public.studio_keepalive (
  id integer primary key,
  last_ping_at timestamptz not null default now(),
  ping_source text not null default 'manual',
  note text not null default 'Keeps free-tier Supabase project active daily'
);

insert into public.studio_keepalive (id, ping_source, note)
values (1, 'full-migration', 'Keep-alive initialized with full workspace migration')
on conflict (id) do update set
  last_ping_at = now(),
  ping_source = 'full-migration';

create table if not exists public.studio_state (
  id text primary key,
  saved_scripts jsonb not null default '[]'::jsonb,
  saved_scout_stories jsonb not null default '[]'::jsonb,
  brain_memories jsonb not null default '[]'::jsonb,
  brain_journal jsonb not null default '[]'::jsonb,
  ingested_videos jsonb not null default '[]'::jsonb,
  tone_profiles jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.studio_keepalive enable row level security;
alter table public.studio_state enable row level security;

insert into public.studio_state (
  id,
  saved_scripts,
  saved_scout_stories,
  brain_memories,
  brain_journal,
  ingested_videos,
  tone_profiles,
  updated_at
)
values (
  'default_workspace',
  ${makePgDollarLiteral(savedScripts, 'gali_scripts')},
  ${makePgDollarLiteral(savedScoutStories, 'gali_stories')},
  ${makePgDollarLiteral(brainMemories, 'gali_memories')},
  ${makePgDollarLiteral(brainJournal, 'gali_journal')},
  ${makePgDollarLiteral(ingestedVideos, 'gali_videos')},
  ${makePgDollarLiteral(learnedToneProfiles, 'gali_tones')},
  now()
)
on conflict (id) do update set
  saved_scripts = excluded.saved_scripts,
  saved_scout_stories = excluded.saved_scout_stories,
  brain_memories = excluded.brain_memories,
  brain_journal = excluded.brain_journal,
  ingested_videos = excluded.ingested_videos,
  tone_profiles = excluded.tone_profiles,
  updated_at = now();
`;

  const handleCopySupabaseSql = async () => {
    setSupabaseError(null);
    const sqlContent = buildSupabaseSql();
    try {
      await navigator.clipboard.writeText(sqlContent);
      setSupabaseStatusMsg(
        `Copied complete Supabase SQL (${savedScripts.length} scripts, ${savedScoutStories.length} stories, ${brainMemories.length} Brain instincts, ${ingestedVideos.length} videos & ${learnedToneProfiles.length} tone profiles)! Open Supabase -> SQL Editor, Paste & Run.`
      );
    } catch {
      setSupabaseError('Could not access clipboard directly — use "Download Seed SQL (.sql)" instead.');
    }
  };

  const handleDownloadSupabaseSql = () => {
    setSupabaseError(null);
    const sqlContent = buildSupabaseSql();
    const blob = new Blob([sqlContent], { type: 'application/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gali-studio-supabase-seed-${new Date().toISOString().slice(0, 10)}.sql`;
    a.click();
    URL.revokeObjectURL(url);
    setSupabaseStatusMsg(
      `Downloaded SQL with ${savedScripts.length} scripts, ${savedScoutStories.length} stories, ${brainMemories.length} Brain instincts, ${ingestedVideos.length} videos & ${learnedToneProfiles.length} tone profiles! Paste & run it in Supabase SQL Editor.`
    );
  };

  const handleRunDiagnostics = async () => {
    setIsRunningDiagnostics(true);
    try {
      const res = await fetch('/api/system/diagnostics', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.checks)) {
        setDiagnosticsReport(data as SystemDiagnosticsReport);
      }
      // Refresh provider availability & MCP account counts too
      const stRes = await fetch('/api/integrations/status');
      if (stRes.ok) {
        const stData = await stRes.json();
        setProviderAvailability((prev) => ({
          ...prev,
          hasGemini: Boolean(stData.hasGemini),
          hasOpenRouter: Boolean(stData.hasOpenRouter),
          hasOpenAI: Boolean(stData.hasOpenAI),
          hasAnthropic: Boolean(stData.hasAnthropic),
          hasGroq: Boolean(stData.hasGroq),
          hasCerebras: Boolean(stData.hasCerebras),
          hasMistral: Boolean(stData.hasMistral),
          hasSambaNova: Boolean(stData.hasSambaNova),
          hasHuggingFace: Boolean(stData.hasHuggingFace),
          tokscriptEnvSlots: Number(stData.tokscriptEnvSlots || 0),
          hasWebhookSecret: Boolean(stData.hasWebhookSecret),
          hasSupabase: Boolean(stData.hasSupabase),
          hasTranscriptApi: Boolean(stData.hasTranscriptApi),
          keyCounts: (stData.keyCounts as Record<string, number>) || {},
        }));
      }
    } catch {
      // ignore diagnostic network failure
    } finally {
      setIsRunningDiagnostics(false);
    }
  };

  const handleExportWorkspaceJson = () => {
    setSupabaseError(null);
    const payload = {
      exportedAt: new Date().toISOString(),
      savedScripts,
      savedScoutStories,
      brainMemories,
      brainJournal,
      ingestedVideos,
      learnedToneProfiles,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gali-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSupabaseStatusMsg('Downloaded complete JSON backup of all learned data & scripts.');
  };

  const handleImportWorkspaceJson = async (file: File) => {
    setSupabaseError(null);
    setSupabaseStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (Array.isArray(parsed.savedScripts)) {
        setSavedScripts((prev) => mergeById(parsed.savedScripts as SavedScript[], prev));
      }
      if (Array.isArray(parsed.savedScoutStories)) {
        setSavedScoutStories((prev) =>
          mergeById(parsed.savedScoutStories as SavedScoutStory[], prev)
        );
      }
      if (Array.isArray(parsed.brainMemories)) {
        setBrainMemories((prev) => mergeById(parsed.brainMemories as BrainMemoryNode[], prev));
      }
      if (Array.isArray(parsed.brainJournal)) {
        setBrainJournal((prev) => mergeById(parsed.brainJournal as BrainJournalEntry[], prev));
      }
      if (Array.isArray(parsed.ingestedVideos)) {
        setIngestedVideos((prev) => mergeById(parsed.ingestedVideos as IngestedVideoItem[], prev));
      }
      if (Array.isArray(parsed.learnedToneProfiles)) {
        setLearnedToneProfiles((prev) =>
          mergeById(parsed.learnedToneProfiles as LearnedToneProfile[], prev)
        );
      }
      setSupabaseStatusMsg('Imported backup into your workspace (auto-syncs to Supabase when connected).');
    } catch (err) {
      setSupabaseError(err instanceof Error ? err.message : 'Invalid backup JSON file.');
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0E0F12] text-zinc-100 overflow-x-hidden">
      <TopBar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        savedCount={savedScripts.length}
        brainCount={brainMemories.length}
        mcpCount={tokscriptAccounts.length + transcriptAccounts.length}
        onOpenSaved={() => setIsSavedDrawerOpen(true)}
        onNewStory={handleNewStory}
      />

      <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4 pb-24 md:py-6 flex-1 min-w-0">
        {voice.voiceError && (
          <div className="mb-4 flex items-center justify-between gap-4 bg-amber-400/10 border border-amber-400/30 rounded-lg px-4 py-2.5 text-xs text-amber-200">
            <span>{voice.voiceError}</span>
            <button
              type="button"
              onClick={voice.clearVoiceError}
              className="underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeSection === 'studio' && (
          <>
            {/* Mobile Tab Switcher under lg */}
            <div className="lg:hidden mb-4 flex items-center gap-1 p-1 bg-[#16181D] border border-white/8 rounded-lg">
              <button
                id="tab-editor-btn"
                type="button"
                onClick={() => switchMobileTab('editor')}
                className={`flex-1 py-2.5 min-h-[44px] px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  mobileTab === 'editor'
                    ? 'bg-[#1E2128] text-zinc-100 border border-white/10'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Configure
              </button>
              <button
                id="tab-output-btn"
                type="button"
                onClick={() => switchMobileTab('output')}
                className={`flex-1 py-2.5 min-h-[44px] px-3 rounded-md text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                  mobileTab === 'output'
                    ? 'bg-[#1E2128] text-zinc-100 border border-white/10'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span>Output</span>
                {hasUnreadOutput && (
                  <span
                    id="tab-output-badge"
                    className="w-2 h-2 rounded-full bg-amber-400"
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>

            {/* Desktop 12-Column Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div
                id="left-editor-col"
                className={`lg:col-span-5 min-w-0 ${mobileTab === 'output' ? 'mobile-hidden' : ''}`}
              >
                <ConfiguratorColumn
                  storyInput={storyInput}
                  onChangeStoryInput={(val) => {
                    setStoryInput(val);
                    setQuickVerification(null);
                  }}
                  workflowMode={workflowMode}
                  onChangeWorkflowMode={setWorkflowMode}
                  durationMode={durationMode}
                  onChangeDurationMode={setDurationMode}
                  durationSeconds={durationSeconds}
                  onChangeDurationSeconds={setDurationSeconds}
                  selectedMode={selectedMode}
                  onSelectMode={handleSelectMode}
                  onSelectSingleMode={handleSelectSingleMode}
                  selectedVibe={selectedVibe}
                  onSelectVibe={handleSelectVibe}
                  audience={audience}
                  onChangeAudience={setAudience}
                  formatStyle={formatStyle}
                  onChangeFormatStyle={setFormatStyle}
                  onPrimaryAction={handlePrimaryGenerate}
                  onVerifyStory={handleVerifyStudioStory}
                  isVerifying={isVerifyingStory}
                  quickVerification={quickVerification}
                  isLoading={isLoading}
                  isVoiceActive={voice.activeFieldId === 'story-input'}
                  isVoiceSupported={voice.isSupported}
                  onToggleStoryVoice={() =>
                    voice.toggleListening('story-input', (spoken) =>
                      setStoryInput((prev) => (prev ? `${prev} ${spoken}` : spoken))
                    )
                  }
                  studioAiProvider={studioAiProvider}
                  onChangeStudioAiProvider={setStudioAiProvider}
                  studioCustomModel={studioCustomModel}
                  onChangeStudioCustomModel={setStudioCustomModel}
                  providerAvailability={providerAvailability}
                />
              </div>

              <div
                id="right-output-col"
                className={`lg:col-span-7 min-w-0 space-y-6 ${
                  mobileTab === 'editor' ? 'mobile-hidden' : ''
                }`}
              >
                {studioError && (
                  <div className="bg-red-500/10 border border-red-500/35 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-xs text-red-300">
                    <span>{studioError}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (briefing && hooks.length > 0) {
                          handleBuildFinalScript();
                        } else if (briefing) {
                          handleGenerateHooks();
                        } else {
                          handlePrimaryGenerate();
                        }
                      }}
                      className="px-3 py-1.5 rounded-md bg-red-500/20 border border-red-400/40 text-red-100 font-semibold hover:bg-red-500/30 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {workflowMode === 'guided' && briefing && !deck && !isLoading && (
                  <GuidedWorkflow
                    briefing={briefing}
                    answers={answers}
                    onChangeAnswer={(qId, val) =>
                      setAnswers((prev) => ({ ...prev, [qId]: val }))
                    }
                    selectedAngle={selectedAngle}
                    onSelectAngle={setSelectedAngle}
                    audience={audience}
                    onChangeAudience={setAudience}
                    hooks={hooks}
                    selectedHookId={selectedHookId}
                    onSelectHookId={setSelectedHookId}
                    customHook={customHook}
                    onChangeCustomHook={setCustomHook}
                    onGenerateHooks={handleGenerateHooks}
                    onBuildFinalScript={handleBuildFinalScript}
                    isLoadingHooks={isLoadingHooks}
                    isLoadingScript={isLoading}
                    activeVoiceFieldId={voice.activeFieldId}
                    interimText={voice.interimText}
                    isVoiceSupported={voice.isSupported}
                    onToggleQuestionVoice={(qId) =>
                      voice.toggleListening(`question_${qId}`, (spoken) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [qId]: prev[qId] ? `${prev[qId]} ${spoken}` : spoken,
                        }))
                      )
                    }
                    onResetGuided={() => {
                      setBriefing(null);
                      setHooks([]);
                    }}
                  />
                )}

                {(deck || isLoading || !(workflowMode === 'guided' && briefing)) && (
                  <OutputDeck
                    deck={deck}
                    isLoading={isLoading}
                    loadingLabel={loadingLabel}
                    editMessages={editMessages}
                    onSendEdit={handleSendEdit}
                    isEditing={isEditing}
                    canUndoEdit={deckHistory.length > 0}
                    onUndoEdit={handleUndoEdit}
                    onSaveDeck={handleSaveDeck}
                    isSaved={isCurrentDeckSaved}
                    onOpenTeleprompter={() => setIsTeleprompterOpen(true)}
                    activeVoiceFieldId={voice.activeFieldId}
                    isVoiceSupported={voice.isSupported}
                    onToggleEditVoice={(onTranscript) =>
                      voice.toggleListening('edit-chat', onTranscript)
                    }
                    toneCoach={toneCoach}
                    onPushToWebhook={
                      outboundWebhookUrl.trim() && deck
                        ? () => void handleDispatchWebhook('script.ready', deck)
                        : undefined
                    }
                    isPushingWebhook={isPushingWebhook}
                  />
                )}
              </div>
            </div>
          </>
        )}

        {activeSection === 'scout' && (
          <StoryScoutView
            stories={scoutStories}
            scoutMeta={scoutMeta}
            savedScoutStories={savedScoutStories}
            isLoading={isScouting}
            verifyingStoryId={verifyingScoutId}
            error={scoutError}
            onRunScout={handleRunScout}
            onLoadStoryIntoStudio={handleLoadScoutStory}
            onSaveScoutStory={handleSaveScoutStory}
            onDeleteSavedScoutStory={handleDeleteSavedScoutStory}
            onVerifyScoutStory={handleVerifyScoutStory}
            scoutAiProvider={scoutAiProvider}
            onChangeScoutAiProvider={setScoutAiProvider}
            scoutCustomModel={scoutCustomModel}
            onChangeScoutCustomModel={setScoutCustomModel}
            providerAvailability={providerAvailability}
          />
        )}

        {activeSection === 'brain' && (
          <CreatorBrainView
            memories={brainMemories}
            journal={brainJournal}
            ingestedVideos={ingestedVideos}
            autoLearnEnabled={autoLearnEnabled}
            onToggleAutoLearn={setAutoLearnEnabled}
            aiProvider={brainAiProvider}
            onChangeAiProvider={setBrainAiProvider}
            customModel={brainCustomModel}
            onChangeCustomModel={setBrainCustomModel}
            providerAvailability={providerAvailability}
            isLearningCycle={isLearningCycle}
            jobs={brainJobs}
            error={brainError}
            onClearError={() => setBrainError(null)}
            lastLearnedAt={lastLearnedAt}
            onRunLearnCycle={handleRunLearnCycle}
            onIngest={handleBrainIngest}
            onIngestVideo={handleBrainVideoUpload}
            onDismissJob={dismissBrainJob}
            onClearFinishedJobs={clearFinishedBrainJobs}
            onTogglePinMemory={(id) =>
              setBrainMemories((prev) =>
                prev.map((m) => (m.id === id ? { ...m, pinned: !m.pinned } : m))
              )
            }
            onDeleteMemory={(id) =>
              setBrainMemories((prev) => prev.filter((m) => m.id !== id))
            }
          />
        )}

        {activeSection === 'integrations' && (
          <IntegrationsView
            providerAvailability={providerAvailability}
            tokscriptAccounts={tokscriptAccounts}
            tokscriptTools={tokscriptTools}
            tokscriptItems={tokscriptItems}
            tokscriptMetaNote={tokscriptMetaNote}
            isConnectingTokscript={isConnectingTokscript}
            isLoadingTools={isLoadingTokscriptTools}
            isInspectingTokscript={isInspectingTokscript}
            tokscriptError={tokscriptError}
            onConnectTokscriptOAuth={handleConnectTokscriptOAuth}
            onDisconnectTokscriptSlot={handleDisconnectTokscriptSlot}
            onDiscoverTokscriptTools={handleDiscoverTokscriptTools}
            transcriptAccounts={transcriptAccounts}
            transcriptTools={transcriptTools}
            isConnectingTranscript={isConnectingTranscript}
            isLoadingTranscriptTools={isLoadingTranscriptTools}
            transcriptError={transcriptError}
            onConnectTranscriptOAuth={handleConnectTranscriptOAuth}
            onDisconnectTranscriptSlot={handleDisconnectTranscriptSlot}
            onDiscoverTranscriptTools={handleDiscoverTranscriptTools}
            onInspectTokscript={handleInspectTokscript}
            onSendTokscriptToStudio={handleSendTokscriptToStudio}
            onSendTokscriptToBrain={handleSendTokscriptToBrain}
            inboundWebhooks={inboundWebhooks}
            outboundWebhookUrl={outboundWebhookUrl}
            onChangeOutboundWebhookUrl={setOutboundWebhookUrl}
            onRefreshWebhooks={refreshWebhooks}
            onSendTestInboundWebhook={handleSendTestInboundWebhook}
            onDeleteInboundWebhook={handleDeleteInboundWebhook}
            onTestOutboundWebhook={() =>
              handleDispatchWebhook('webhook.test', {
                app: 'Gali News Studio',
                message: 'Test webhook connection verified',
              })
            }
            onLoadWebhookIntoStudio={handleLoadWebhookIntoStudio}
            webhookStatusMsg={webhookStatusMsg}
            webhookError={webhookError}
            onPingSupabase={handlePingSupabase}
            isPingingSupabase={isPingingSupabase}
            supabaseStatusMsg={supabaseStatusMsg}
            supabaseError={supabaseError}
            onSyncWorkspaceToSupabase={handleSyncWorkspaceToSupabase}
            onDownloadSupabaseSql={handleDownloadSupabaseSql}
            onCopySupabaseSql={handleCopySupabaseSql}
            onExportWorkspaceJson={handleExportWorkspaceJson}
            onImportWorkspaceJson={handleImportWorkspaceJson}
            onRunDiagnostics={handleRunDiagnostics}
            isRunningDiagnostics={isRunningDiagnostics}
            diagnosticsReport={diagnosticsReport}
            workspaceCounts={{
              scripts: savedScripts.length,
              stories: savedScoutStories.length,
              memories: brainMemories.length,
              videos: ingestedVideos.length,
              tones: learnedToneProfiles.length,
            }}
          />
        )}
      </main>

      <SavedScriptsDrawer
        isOpen={isSavedDrawerOpen}
        scripts={savedScripts}
        onClose={() => setIsSavedDrawerOpen(false)}
        onLoad={handleLoadSaved}
        onDelete={handleDeleteSaved}
      />

      <TeleprompterModal
        isOpen={isTeleprompterOpen}
        title={deck?.title || 'Teleprompter'}
        vibe={deck?.resolvedVibe || (Array.isArray(selectedVibe) ? selectedVibe.join(' + ') : selectedVibe)}
        lines={deck?.scriptLines || []}
        toneCoach={toneCoach}
        onClose={() => setIsTeleprompterOpen(false)}
      />
    </div>
  );
}
