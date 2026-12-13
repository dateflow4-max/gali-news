import { useRef, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserSearch,
  X,
} from 'lucide-react';
import type {
  BrainAiProvider,
  BrainCategory,
  BrainIngestJob,
  BrainIngestMode,
  BrainJournalEntry,
  BrainMemoryNode,
  IngestedVideoItem,
} from '../types/studio';

interface CreatorBrainViewProps {
  memories: BrainMemoryNode[];
  journal: BrainJournalEntry[];
  ingestedVideos: IngestedVideoItem[];
  autoLearnEnabled: boolean;
  onToggleAutoLearn: (enabled: boolean) => void;
  aiProvider: BrainAiProvider;
  onChangeAiProvider: (provider: BrainAiProvider) => void;
  customModel: string;
  onChangeCustomModel: (model: string) => void;
  providerAvailability: { hasGemini: boolean; hasOpenRouter: boolean };
  isLearningCycle: boolean;
  jobs: BrainIngestJob[];
  error: string | null;
  onClearError?: () => void;
  lastLearnedAt: string | null;
  onRunLearnCycle: () => Promise<void>;
  onIngest: (mode: 'creator-search' | 'batch-links' | 'transcripts', input: string) => string;
  onIngestVideo: (params: { file: File; creatorName: string; platform: string }) => string;
  onDismissJob: (jobId: string) => void;
  onClearFinishedJobs: () => void;
  onTogglePinMemory: (id: string) => void;
  onDeleteMemory: (id: string) => void;
}

const CATEGORIES: Array<{ id: BrainCategory; x: number; y: number; color: string }> = [
  { id: 'Hook Instinct', x: 110, y: 58, color: '#F59E0B' },
  { id: 'Consequence Chain', x: 350, y: 58, color: '#38BDF8' },
  { id: 'Contrast & Scale', x: 400, y: 155, color: '#10B981' },
  { id: 'Tone & Humor', x: 335, y: 248, color: '#A855F7' },
  { id: 'Pacing & Rhythm', x: 125, y: 248, color: '#F97316' },
  { id: 'Creator Voice', x: 60, y: 155, color: '#EC4899' },
];

const MODE_LABELS: Record<BrainIngestMode, string> = {
  'creator-search': 'Creator',
  'batch-links': 'Links',
  'video-upload': 'Video',
  transcripts: 'Transcript',
};

export function CreatorBrainView({
  memories,
  journal,
  ingestedVideos,
  autoLearnEnabled,
  onToggleAutoLearn,
  aiProvider,
  onChangeAiProvider,
  customModel,
  onChangeCustomModel,
  providerAvailability,
  isLearningCycle,
  jobs,
  error,
  onClearError,
  lastLearnedAt,
  onRunLearnCycle,
  onIngest,
  onIngestVideo,
  onDismissJob,
  onClearFinishedJobs,
  onTogglePinMemory,
  onDeleteMemory,
}: CreatorBrainViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<BrainCategory | 'All'>('All');
  const [ingestMode, setIngestMode] = useState<BrainIngestMode>('creator-search');

  // Independent per-tab state so switching tabs never mixes or wipes inputs
  const [creatorInput, setCreatorInput] = useState('');
  const [batchLinksInput, setBatchLinksInput] = useState('');
  const [transcriptInput, setTranscriptInput] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoCreator, setVideoCreator] = useState('');
  const [videoPlatform, setVideoPlatform] = useState<'TikTok' | 'YouTube' | 'Other'>('TikTok');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredMemories =
    selectedCategory === 'All'
      ? memories
      : memories.filter((m) => m.category === selectedCategory);

  const countByCategory = (cat: BrainCategory) =>
    memories.filter((m) => m.category === cat).length;

  const tabJobs = jobs.filter((j) => j.mode === ingestMode);
  const latestTabJob = tabJobs[0];
  const runningJobs = jobs.filter((j) => j.status === 'running');
  const tabRunningCount = tabJobs.filter((j) => j.status === 'running').length;
  const finishedJobsCount = jobs.filter((j) => j.status !== 'running').length;

  const canSubmitCurrentTab =
    ingestMode === 'creator-search'
      ? creatorInput.trim().length > 0
      : ingestMode === 'batch-links'
        ? batchLinksInput.trim().length > 0
        : ingestMode === 'transcripts'
          ? transcriptInput.trim().length > 0
          : Boolean(videoFile);

  const handleIngestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitCurrentTab) return;

    const modeToRun = ingestMode;
    if (modeToRun === 'creator-search') {
      const text = creatorInput.trim();
      onIngest('creator-search', text);
      setCreatorInput('');
    } else if (modeToRun === 'batch-links') {
      const text = batchLinksInput.trim();
      onIngest('batch-links', text);
      setBatchLinksInput('');
    } else if (modeToRun === 'transcripts') {
      const text = transcriptInput.trim();
      onIngest('transcripts', text);
      setTranscriptInput('');
    } else if (modeToRun === 'video-upload' && videoFile) {
      const fileToSend = videoFile;
      onIngestVideo({
        file: fileToSend,
        creatorName: videoCreator.trim() || fileToSend.name.replace(/\.[^/.]+$/, ''),
        platform: videoPlatform,
      });
      setVideoFile(null);
      setVideoCreator('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const idleButtonLabel =
    ingestMode === 'creator-search'
      ? 'Search Creator & Absorb Videos'
      : ingestMode === 'batch-links'
        ? 'Extract & Absorb Video Links'
        : ingestMode === 'video-upload'
          ? 'Upload Video & Learn Speaking Style'
          : 'Analyze Transcript & Save to Brain';

  const showButtonProgress =
    !canSubmitCurrentTab &&
    latestTabJob &&
    (latestTabJob.status === 'running' || latestTabJob.status === 'done');

  return (
    <div className="space-y-6">
      {/* Brain Control Header */}
      <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-mono text-amber-400">
              <Brain className="w-4 h-4" />
              <span>
                {isLearningCycle
                  ? 'Agent running live learning cycle...'
                  : runningJobs.length > 0
                    ? `${runningJobs.length} Background Job${runningJobs.length > 1 ? 's' : ''} Active · ${memories.length} Instincts`
                    : `${memories.length} Active Instincts · ${ingestedVideos.length} Videos Absorbed`}
              </span>
            </div>
            <h1 className="text-xl font-display font-semibold text-zinc-100">
              Creator Brain &amp; Voice Agent
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
              Every hook, video, link, and creator style absorbed here automatically shapes future
              scripts in Script Studio. Pick which AI model runs the cycle below to save tokens.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0E0F12] border border-white/10 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoLearnEnabled}
                onChange={(e) => onToggleAutoLearn(e.target.checked)}
                className="accent-amber-400 rounded"
              />
              <span>Auto-Learn on Open</span>
            </label>

            <button
              type="button"
              onClick={onRunLearnCycle}
              disabled={isLearningCycle}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLearningCycle ? 'animate-spin' : ''}`} />
              {isLearningCycle ? 'Learning...' : 'Run Learning Cycle'}
            </button>
          </div>
        </div>

        {/* AI / API Engine Selector for Learning Cycles & Ingestion */}
        <div className="pt-4 border-t border-white/8 flex flex-wrap items-end gap-3">
          <label className="space-y-1 flex-1 min-w-[240px]">
            <span className="block text-xs font-medium text-zinc-300">
              Brain AI / API Engine (for Cycles &amp; Ingestion)
            </span>
            <select
              value={aiProvider}
              onChange={(e) => onChangeAiProvider(e.target.value as BrainAiProvider)}
              className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70 cursor-pointer"
            >
              <option value="gemini-lite">
                Gemini Flash Lite (Low token cost · Live Web Search){providerAvailability.hasGemini ? '' : ' — No key'}
              </option>
              <option value="gemini-primary">
                Gemini Primary (Deepest synthesis · Live Web Search){providerAvailability.hasGemini ? '' : ' — No key'}
              </option>
              <option value="openrouter-deepseek">
                OpenRouter · DeepSeek Chat (Saves Gemini tokens){providerAvailability.hasOpenRouter ? '' : ' — Needs OPENROUTER_API_KEY'}
              </option>
              <option value="openrouter-custom">
                OpenRouter · Custom Model ID (Any OpenRouter model){providerAvailability.hasOpenRouter ? '' : ' — Needs OPENROUTER_API_KEY'}
              </option>
            </select>
          </label>

          {aiProvider === 'openrouter-custom' && (
            <label className="space-y-1 flex-1 min-w-[240px]">
              <span className="block text-xs font-medium text-zinc-300">
                OpenRouter Model Slug
              </span>
              <input
                type="text"
                value={customModel}
                onChange={(e) => onChangeCustomModel(e.target.value)}
                placeholder="e.g. meta-llama/llama-3.3-70b-instruct:free or openai/gpt-4o-mini"
                className="w-full font-mono bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
              />
            </label>
          )}
        </div>
      </section>

      {error && (
        <div className="bg-red-500/10 border border-red-500/35 rounded-xl px-4 py-3 text-xs text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          {onClearError && (
            <button
              type="button"
              onClick={onClearError}
              className="underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Visual Neural Graph + Feed Creator / Links / Video Upload Ingestor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Visual Knowledge Graph */}
        <section className="lg:col-span-6 bg-[#16181D] border border-white/8 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-display font-semibold text-zinc-100">
                Visual Memory Map
              </h2>
              <p className="text-xs text-zinc-400">
                Click any node to filter what the Brain has learned.
              </p>
            </div>
            {selectedCategory !== 'All' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('All')}
                className="text-xs text-amber-300 hover:underline cursor-pointer"
              >
                Show All ({memories.length})
              </button>
            )}
          </div>

          <div className="bg-[#0E0F12] border border-white/6 rounded-lg p-3">
            <svg viewBox="0 0 460 305" className="w-full h-auto select-none">
              {CATEGORIES.map((cat) => {
                const isSelected = selectedCategory === cat.id;
                return (
                  <line
                    key={`line-${cat.id}`}
                    x1={230}
                    y1={152}
                    x2={cat.x}
                    y2={cat.y}
                    stroke={isSelected ? cat.color : 'rgba(255,255,255,0.14)'}
                    strokeWidth={isSelected ? 2.2 : 1.2}
                    strokeDasharray={isSelected ? undefined : '4 4'}
                  />
                );
              })}

              <g onClick={() => setSelectedCategory('All')} className="cursor-pointer">
                <circle
                  cx={230}
                  cy={152}
                  r={38}
                  fill="#181B22"
                  stroke="#F59E0B"
                  strokeWidth={2}
                />
                <text
                  x={230}
                  y={148}
                  textAnchor="middle"
                  fill="#F4F4F5"
                  fontSize="11"
                  fontWeight="700"
                >
                  GALI
                </text>
                <text
                  x={230}
                  y={163}
                  textAnchor="middle"
                  fill="#FBBF24"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {memories.length} nodes
                </text>
              </g>

              {CATEGORIES.map((cat) => {
                const count = countByCategory(cat.id);
                const isSelected = selectedCategory === cat.id;
                return (
                  <g
                    key={cat.id}
                    onClick={() =>
                      setSelectedCategory((prev) => (prev === cat.id ? 'All' : cat.id))
                    }
                    className="cursor-pointer"
                  >
                    <circle
                      cx={cat.x}
                      cy={cat.y}
                      r={30}
                      fill={isSelected ? '#232732' : '#14161B'}
                      stroke={cat.color}
                      strokeWidth={isSelected ? 2.5 : 1.3}
                    />
                    <text
                      x={cat.x}
                      y={cat.y - 2}
                      textAnchor="middle"
                      fill="#F4F4F5"
                      fontSize="12"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {count}
                    </text>
                    <text
                      x={cat.x}
                      y={cat.y + 12}
                      textAnchor="middle"
                      fill="#A1A1AA"
                      fontSize="8.5"
                    >
                      {cat.id.split(' ')[0]}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() =>
                  setSelectedCategory((prev) => (prev === cat.id ? 'All' : cat.id))
                }
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                  selectedCategory === cat.id
                    ? 'bg-[#1E2128] border-amber-400/60 text-zinc-100'
                    : 'bg-[#0E0F12] border-white/8 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {cat.id} ({countByCategory(cat.id)})
              </button>
            ))}
          </div>
        </section>

        {/* Independent 4-Mode Ingestor */}
        <section className="lg:col-span-6 bg-[#16181D] border border-white/8 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-display font-semibold text-zinc-100">
              Feed Creators, Video Uploads, Links, or Scripts
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Queue multiple creators, link batches, or videos simultaneously — each runs
              independently in the background without overwriting earlier results.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-[#0E0F12] border border-white/6 rounded-lg">
            {(
              [
                { id: 'creator-search', label: 'Find Creator', Icon: UserSearch },
                { id: 'batch-links', label: 'Batch Links', Icon: Link2 },
                { id: 'video-upload', label: 'Upload Video', Icon: Film },
                { id: 'transcripts', label: 'Transcripts', Icon: Sparkles },
              ] as const
            ).map(({ id, label, Icon }) => {
              const modeRunning = jobs.filter((j) => j.mode === id && j.status === 'running').length;
              const modeDone = jobs.some((j) => j.mode === id && j.status === 'done');
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setIngestMode(id)}
                  className={`py-2 px-2 min-h-[40px] rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    ingestMode === id
                      ? 'bg-[#1E2128] text-amber-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                  {modeRunning > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-400">
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      {modeRunning > 1 ? modeRunning : ''}
                    </span>
                  )}
                  {modeRunning === 0 && modeDone && ingestMode !== id && (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleIngestSubmit} className="space-y-3">
            {ingestMode === 'creator-search' && (
              <input
                type="text"
                value={creatorInput}
                onChange={(e) => setCreatorInput(e.target.value)}
                placeholder="Type TikTok/YouTube creator name or @handle (e.g. @dylan.page, News Daddy)..."
                className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
              />
            )}

            {ingestMode === 'batch-links' && (
              <textarea
                rows={5}
                value={batchLinksInput}
                onChange={(e) => setBatchLinksInput(e.target.value)}
                placeholder="Paste 1 or multiple TikTok / YouTube / Instagram URLs (one per line)..."
                className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70 leading-relaxed"
              />
            )}

            {ingestMode === 'transcripts' && (
              <textarea
                rows={5}
                value={transcriptInput}
                onChange={(e) => setTranscriptInput(e.target.value)}
                placeholder="Paste 1 or more creator transcripts/scripts to dissect into voice instincts..."
                className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70 leading-relaxed"
              />
            )}

            {ingestMode === 'video-upload' && (
              <div className="space-y-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,video/*"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] || null;
                    setVideoFile(picked);
                  }}
                  className="hidden"
                  id="brain-video-file-input"
                />
                <label
                  htmlFor="brain-video-file-input"
                  className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 bg-[#0E0F12] px-4 py-5 text-center hover:border-amber-400/50 transition-colors cursor-pointer"
                >
                  <Upload className="w-5 h-5 text-amber-400" />
                  {videoFile ? (
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-zinc-100">{videoFile.name}</p>
                      <p className="text-[11px] font-mono text-emerald-300">
                        {(videoFile.size / (1024 * 1024)).toFixed(1)} MB ready to watch & learn
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-zinc-200">
                        Tap to select a TikTok or YouTube video (.mp4, .mov, .webm)
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        AI watches & listens to learn hooks, vocal tone, pauses, and transitions (up to 80 MB)
                      </p>
                    </div>
                  )}
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={videoCreator}
                    onChange={(e) => setVideoCreator(e.target.value)}
                    placeholder="Creator name (e.g. Dylan Page)"
                    className="sm:col-span-2 bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
                  />
                  <select
                    value={videoPlatform}
                    onChange={(e) =>
                      setVideoPlatform(e.target.value as 'TikTok' | 'YouTube' | 'Other')
                    }
                    className="bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70 cursor-pointer"
                  >
                    <option value="TikTok">TikTok Video</option>
                    <option value="YouTube">YouTube Video</option>
                    <option value="Other">Other Clip</option>
                  </select>
                </div>
              </div>
            )}

            {/* Full-Width Submit / Green Progress-Filled Button (never blocks queueing new inputs) */}
            <button
              type="submit"
              disabled={!canSubmitCurrentTab && !showButtonProgress}
              className={`relative w-full min-h-[44px] py-2.5 px-4 rounded-lg text-xs font-semibold overflow-hidden transition-colors cursor-pointer ${
                showButtonProgress
                  ? 'bg-[#0E0F12] border border-emerald-500/45 text-zinc-100'
                  : 'bg-amber-400 text-[#0E0F12] hover:bg-amber-300 disabled:opacity-45'
              }`}
            >
              {showButtonProgress && latestTabJob && (
                <span
                  className="absolute inset-y-0 left-0 bg-emerald-500/85 transition-all duration-300 ease-out"
                  style={{ width: `${Math.max(4, Math.min(100, latestTabJob.progress))}%` }}
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 inline-flex items-center justify-center gap-2 drop-shadow-sm">
                {showButtonProgress && latestTabJob ? (
                  latestTabJob.status === 'running' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span className="font-mono">{latestTabJob.progress}%</span>
                      <span className="truncate max-w-[260px]">
                        · {latestTabJob.label}: {latestTabJob.stageLabel || 'Working...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        100% · {latestTabJob.label} ({latestTabJob.stageLabel})
                      </span>
                    </>
                  )
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {tabRunningCount > 0
                        ? `Queue Another (${tabRunningCount} running)`
                        : idleButtonLabel}
                    </span>
                  </>
                )}
              </span>
            </button>
          </form>

          {/* Independent Concurrent Background Queue */}
          {jobs.length > 0 && (
            <div className="pt-3 border-t border-white/8 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-200">
                  Background Queue ({runningJobs.length} active · {jobs.length} total)
                </span>
                {finishedJobsCount > 0 && (
                  <button
                    type="button"
                    onClick={onClearFinishedJobs}
                    className="text-[11px] text-zinc-400 hover:text-zinc-200 underline cursor-pointer"
                  >
                    Clear finished
                  </button>
                )}
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    className={`rounded-lg border px-3 py-2 text-xs space-y-1.5 ${
                      job.status === 'error'
                        ? 'bg-red-500/10 border-red-500/35'
                        : job.status === 'done'
                          ? 'bg-emerald-500/10 border-emerald-500/30'
                          : 'bg-[#0E0F12] border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-white/5 font-mono text-[10px] text-amber-300 shrink-0">
                          {MODE_LABELS[job.mode]}
                        </span>
                        <span className="font-medium text-zinc-100 truncate">{job.label}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {job.status === 'running' && (
                          <span className="font-mono text-[11px] text-emerald-300">
                            {job.progress}%
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onDismissJob(job.id)}
                          className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
                          aria-label={job.status === 'running' ? 'Cancel job' : 'Dismiss job'}
                          title={job.status === 'running' ? 'Cancel job' : 'Dismiss'}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {job.status === 'running' && (
                      <>
                        <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 transition-all duration-300 ease-out"
                            style={{ width: `${Math.max(4, Math.min(100, job.progress))}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate">{job.stageLabel}</p>
                      </>
                    )}

                    {job.status === 'done' && (
                      <p className="text-[11px] text-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>{job.stageLabel}</span>
                      </p>
                    )}

                    {job.status === 'error' && job.error && (
                      <p className="text-[11px] text-red-300">{job.error}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Learning Journal */}
          <div className="pt-3 border-t border-white/8 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-200">Agent Learning Journal</span>
              {lastLearnedAt && (
                <span className="font-mono text-[11px] text-zinc-500">
                  Last cycle: {new Date(lastLearnedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {journal.slice(0, 6).map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-lg bg-[#0E0F12] border border-white/6 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-300">{entry.newPatternTitle}</span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {new Date(entry.timestamp).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-zinc-300 leading-relaxed">{entry.summary}</p>
                  <p className="text-[11px] text-zinc-500">Trend: {entry.discoveredTrend}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Absorbed Video Feed (if any ingested) */}
      {ingestedVideos.length > 0 && (
        <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-display font-semibold text-zinc-100">
            Recently Absorbed Creator Videos ({ingestedVideos.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ingestedVideos.slice(0, 8).map((vid) => (
              <div
                key={vid.id}
                className="p-3.5 rounded-lg bg-[#0E0F12] border border-white/8 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-amber-400">{vid.creator}</span>
                  {vid.url && (
                    <a
                      href={vid.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200"
                    >
                      Open
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <p className="font-semibold text-zinc-100">{vid.title}</p>
                <p className="text-zinc-400 line-clamp-3 leading-relaxed">{vid.extractedText}</p>
                <p className="text-[11px] text-emerald-300/90 pt-1">
                  Takeaway: {vid.learnedTakeaway}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Memory Instincts Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-display font-semibold text-zinc-100">
            Learned Storytelling Instincts ({filteredMemories.length})
          </h2>
          <span className="text-xs text-zinc-500">
            Pinned instincts are prioritized in every script generation.
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredMemories.map((mem) => (
            <article
              key={mem.id}
              className="bg-[#16181D] border border-white/8 rounded-xl p-4 sm:p-5 space-y-3 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-amber-400">{mem.category}</span>
                  <span className="text-zinc-500 truncate">{mem.sourceName}</span>
                </div>
                <h3 className="text-sm font-display font-semibold text-zinc-100">{mem.title}</h3>
                <p className="text-xs text-zinc-300 leading-relaxed">{mem.insight}</p>
                <blockquote className="text-xs text-zinc-400 italic bg-[#0E0F12] border border-white/6 rounded-lg px-3 py-2">
                  “{mem.exampleSnippet}”
                </blockquote>
              </div>

              <div className="pt-2 border-t border-white/6 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onTogglePinMemory(mem.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                    mem.pinned
                      ? 'bg-amber-400/15 text-amber-300 border border-amber-400/40'
                      : 'text-zinc-400 hover:text-zinc-200 border border-white/8'
                  }`}
                >
                  {mem.pinned ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
                  {mem.pinned ? 'Pinned' : 'Pin'}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteMemory(mem.id)}
                  className="p-1.5 text-zinc-500 hover:text-red-400 transition-colors cursor-pointer"
                  aria-label="Delete memory"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
