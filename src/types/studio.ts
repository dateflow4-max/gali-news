export type ScriptModeId =
  | 'breaking-news'
  | 'rapid-fire'
  | 'dot-connect'
  | 'world-gone-wild'
  | 'crisis-ground'
  | 'scale-story'
  | 'record-breaker'
  | 'political-chess'
  | 'story-discovery'
  | 'smart-mode';

export type ScriptVibeId =
  | 'Hype'
  | 'Shocked'
  | 'Serious'
  | 'Funny'
  | 'Emotional'
  | 'Unhinged'
  | 'Calm'
  | 'Angry'
  | 'Deadpan'
  | 'Disbelief'
  | 'Investigative'
  | 'Haunted';

export type AudienceTarget = 'Global' | 'Uganda' | 'Both';

export type FormatStyle = 'caption-breaks' | 'paragraphs';

export type WorkflowMode = 'guided' | 'quick';

export type WorkspaceSection = 'studio' | 'scout' | 'brain' | 'integrations';

export interface GroundingSource {
  title: string;
  url: string;
}

export interface InterviewQuestion {
  id: string;
  question: string;
  placeholder: string;
}

export type VerificationVerdict =
  | 'verified'
  | 'mixed'
  | 'false-or-satire'
  | 'outdated'
  | 'unverified';

export interface VerificationReport {
  verdict: VerificationVerdict;
  confidenceLabel: string;
  publishedDate: string;
  isRecentNews: boolean;
  summary: string;
  realFactsCorrection?: string;
  checkedAt: string;
  searchUsed: boolean;
  sources: GroundingSource[];
}

export interface ResearchBriefing {
  headline: string;
  summary: string;
  keyFacts: string[];
  onlineReactions: string[];
  suggestedAngles: string[];
  interviewQuestions: InterviewQuestion[];
  sources: GroundingSource[];
  searchUsed?: boolean;
  researchedAt?: string;
  verification?: VerificationReport;
}

export interface HookOption {
  id: string;
  styleLabel: string;
  hookText: string;
  whyItWorks: string;
}

export interface ScriptSourceItem {
  title: string;
  outlet: string;
  url: string;
  handleOrTag: string;
  usageNote: string;
  platform?: string;
}

export interface EditingAssetItem {
  assetType: string;
  overlayLabel: string;
  searchQueryOrClip: string;
  timingCue: string;
  quickLinks?: Array<{ platform: string; url: string }>;
}

export interface ScriptBeat {
  timeRange: string;
  text: string;
  cue?: 'PAUSE' | 'FAST JUMP' | 'CUT' | 'NONE';
  brollCue?: string;
}

export type DurationMode = 'auto' | 'manual';

export type AiModelChoice =
  | 'gemini-lite'
  | 'gemini-primary'
  | 'openrouter-deepseek'
  | 'openrouter-custom'
  | 'openai-gpt4o'
  | 'anthropic-claude'
  | 'groq-llama'
  | 'cerebras-llama'
  | 'mistral-small'
  | 'sambanova-llama'
  | 'huggingface-llama';

export type BrainAiProvider = AiModelChoice;

export interface ProviderAvailability {
  hasGemini: boolean;
  hasOpenRouter: boolean;
  hasOpenAI: boolean;
  hasAnthropic: boolean;
  hasGroq: boolean;
  hasCerebras?: boolean;
  hasMistral?: boolean;
  hasSambaNova?: boolean;
  hasHuggingFace?: boolean;
  tokscriptEnvSlots: number;
  hasWebhookSecret: boolean;
  hasSupabase?: boolean;
  hasTranscriptApi?: boolean;
  keyCounts?: Record<string, number>;
}

export interface SystemDiagnosticCheck {
  id: string;
  name: string;
  status: 'pass' | 'warn' | 'fail';
  summary: string;
  detail?: string;
}

export interface SystemDiagnosticsReport {
  checkedAt: string;
  passedCount: number;
  warnCount: number;
  failCount: number;
  checks: SystemDiagnosticCheck[];
}

export interface TokscriptAccountSlot {
  id: string;
  label: string;
  source: 'oauth' | 'env';
  status: 'ready' | 'cooldown' | 'expired';
  callCount: number;
  connectedAt: string;
  lastError?: string | null;
  rateLimitedUntil?: number | null;
}

export interface TokscriptMcpTool {
  name: string;
  description: string;
}

export interface TokscriptEngagementMetrics {
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  bookmarks?: number | null;
  engagementRate?: string | null;
}

export interface TokscriptInspectItem {
  id: string;
  url: string;
  platform: string;
  creator: string;
  title: string;
  caption?: string;
  transcript: string;
  metrics: TokscriptEngagementMetrics;
  publishedAt?: string;
  slotLabel?: string;
}

export interface InboundWebhookItem {
  id: string;
  receivedAt: string;
  source: string;
  headline: string;
  url: string;
  notes: string;
  payloadPreview: string;
}

export interface ProductionDeck {
  id: string;
  title: string;
  resolvedMode: string;
  resolvedVibe: string;
  audience: AudienceTarget;
  hook: string;
  scriptBeats?: ScriptBeat[];
  scriptLines: string[];
  fullScript: string;
  wordCount: number;
  estimatedSeconds: number;
  recommendedDurationSeconds?: number;
  durationRationale?: string;
  hashtags: string[];
  captions: string[];
  sources: ScriptSourceItem[];
  editingAssets: EditingAssetItem[];
  footageSearchLinks?: Array<{ platform: string; label: string; url: string }>;
  searchUsed?: boolean;
  verification?: VerificationReport;
  createdAt: string;
}

export interface EditMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface SavedScript {
  id: string;
  deck: ProductionDeck;
  storyInput: string;
  mode: ScriptModeId | ScriptModeId[];
  vibe: ScriptVibeId | ScriptVibeId[];
  durationSeconds: number;
  savedAt: string;
}

export interface ScoutStory {
  id: string;
  category: string;
  headline: string;
  summary: string;
  strongestAngle: string;
  scrollStopperReason: string;
  verificationSource: string;
  url: string;
  publishedDate?: string;
  freshnessTag?: 'Breaking / Recent' | 'This Month' | 'Evergreen (Non-News)';
  verificationStatus?: VerificationVerdict;
  factCheckNote?: string;
}

export interface ScoutBatchMeta {
  rejectedCount: number;
  rejectedNotes: string[];
  verifiedAt: string;
  searchUsed: boolean;
  rssPoolCount?: number;
}

export interface SavedScoutStory {
  id: string;
  story: ScoutStory;
  savedAt: string;
}

export interface StyleAnalysis {
  id: string;
  label: string;
  hookType: string;
  hookBreakdown: string;
  pacingAndLineRhythm: string;
  researchDepthChain: string;
  contrastAndCloser: string;
  reusableTemplate: string;
  createdAt: string;
}

export type BrainCategory =
  | 'Hook Instinct'
  | 'Consequence Chain'
  | 'Contrast & Scale'
  | 'Tone & Humor'
  | 'Pacing & Rhythm'
  | 'Creator Voice';

export interface BrainMemoryNode {
  id: string;
  category: BrainCategory;
  title: string;
  insight: string;
  exampleSnippet: string;
  sourceName: string;
  pinned: boolean;
  createdAt: string;
}

export interface BrainJournalEntry {
  id: string;
  summary: string;
  discoveredTrend: string;
  newPatternTitle: string;
  timestamp: string;
}

export interface IngestedVideoItem {
  id: string;
  url?: string;
  creator: string;
  title: string;
  extractedText: string;
  learnedTakeaway: string;
  ingestedAt: string;
}

export type ToneVoiceId =
  | 'DylanStyle'
  | 'Puck'
  | 'Fenrir'
  | 'Kore'
  | 'Charon'
  | 'Zephyr';

export type ToneIntensity = 'subtle' | 'natural' | 'full-send';

export interface ToneCoachPreset {
  voiceName: ToneVoiceId;
  label: string;
  trait: string;
}

export interface LearnedToneProfile {
  id: string;
  name: string;
  platform: string;
  baseVoice: ToneVoiceId;
  styleNotes: string;
  createdAt: string;
}

export type BrainIngestMode =
  | 'creator-search'
  | 'batch-links'
  | 'video-upload'
  | 'transcripts';

export interface BrainIngestJob {
  id: string;
  mode: BrainIngestMode;
  label: string;
  status: 'running' | 'done' | 'error';
  progress: number;
  stageLabel: string;
  error: string | null;
  startedAt: string;
  completedAt?: string;
}
