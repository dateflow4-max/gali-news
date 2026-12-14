import { useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Film,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Pause,
  RotateCcw,
  Scissors,
  Send,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import type { useToneCoach } from '../hooks/useToneCoach';
import type { EditMessage, ProductionDeck, ScriptBeat } from '../types/studio';
import { ToneTunerBar } from './ToneTunerBar';
import { VerificationBanner } from './VerificationBanner';

type ToneCoachController = ReturnType<typeof useToneCoach>;

interface OutputDeckProps {
  deck: ProductionDeck | null;
  isLoading: boolean;
  loadingLabel: string;
  editMessages: EditMessage[];
  onSendEdit: (instruction: string) => Promise<void>;
  isEditing: boolean;
  canUndoEdit: boolean;
  onUndoEdit: () => void;
  onSaveDeck: () => void;
  isSaved: boolean;
  onOpenTeleprompter: () => void;
  activeVoiceFieldId: string | null;
  isVoiceSupported: boolean;
  onToggleEditVoice: (onTranscript: (text: string) => void) => void;
  toneCoach: ToneCoachController;
  onPushToWebhook?: () => void;
  isPushingWebhook?: boolean;
}

type OutputTab = 'script' | 'social' | 'assets';
type ScriptViewMode = 'timeline' | 'clean';

function renderHighlightedText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|\[(?:PAUSE|CUT|ZOOM|BEAT)\])/gi);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <span key={idx} className="text-amber-300 font-semibold">
          {part.slice(2, -2)}
        </span>
      );
    }
    if (/^\[(PAUSE|CUT|ZOOM|BEAT)\]$/i.test(part)) {
      return (
        <span key={idx} className="font-mono text-[11px] text-amber-400/90 mx-1">
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderCueBlock(cue?: ScriptBeat['cue']) {
  if (!cue || cue === 'NONE') return null;
  if (cue === 'PAUSE') {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1E2128] border border-white/10 text-[11px] font-mono text-zinc-300">
        <Pause className="w-3 h-3 text-amber-400" />
        PAUSE
      </div>
    );
  }
  if (cue === 'FAST JUMP') {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-500/10 border border-red-500/25 text-[11px] font-mono text-red-300">
        <Zap className="w-3 h-3" />
        FAST JUMP
      </div>
    );
  }
  return (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1E2128] border border-white/10 text-[11px] font-mono text-zinc-300">
      <Scissors className="w-3 h-3 text-amber-400" />
      CUT
    </div>
  );
}

export function OutputDeck({
  deck,
  isLoading,
  loadingLabel,
  editMessages,
  onSendEdit,
  isEditing,
  canUndoEdit,
  onUndoEdit,
  onSaveDeck,
  isSaved,
  onOpenTeleprompter,
  activeVoiceFieldId,
  isVoiceSupported,
  onToggleEditVoice,
  toneCoach,
  onPushToWebhook,
  isPushingWebhook,
}: OutputDeckProps) {
  const [activeTab, setActiveTab] = useState<OutputTab>('script');
  const [scriptView, setScriptView] = useState<ScriptViewMode>('timeline');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editInput, setEditInput] = useState('');

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editInput.trim();
    if (!trimmed || isEditing) return;
    setEditInput('');
    await onSendEdit(trimmed);
  };

  const copyAllEverything = () => {
    if (!deck) return;
    const bundle = [
      `TITLE: ${deck.title}`,
      `HOOK: ${deck.hook}`,
      '',
      'SCRIPT:',
      deck.fullScript,
      '',
      'HASHTAGS (5):',
      deck.hashtags.join(' '),
      '',
      'CAPTIONS (10):',
      ...deck.captions.map((c, i) => `${i + 1}. ${c}`),
      '',
      'SOURCES:',
      ...deck.sources.map((s) => `- ${s.outlet}: ${s.title} (${s.url}) ${s.handleOrTag}`),
      '',
      'EDITING ASSETS:',
      ...deck.editingAssets.map(
        (a) => `- [${a.timingCue}] ${a.assetType}: ${a.overlayLabel} -> ${a.searchQueryOrClip}`
      ),
    ].join('\n');
    copyText('all-bundle', bundle);
  };

  if (isLoading) {
    return (
      <div
        id="loader-panel"
        className="bg-[#16181D] border border-white/8 rounded-xl p-8 py-20 flex flex-col items-center justify-center text-center space-y-4"
      >
        <div className="w-8 h-8 border-2 border-amber-400/25 border-t-amber-400 rounded-full animate-spin" />
        <div className="space-y-1">
          <p className="text-sm font-display font-semibold text-zinc-100">{loadingLabel}</p>
          <p className="text-xs text-zinc-400">
            Searching live sources, verifying facts, and shaping your creator script.
          </p>
        </div>
      </div>
    );
  }

  if (!deck) {
    return (
      <div
        id="empty-state-placeholder"
        className="bg-[#14161B] border border-dashed border-white/10 rounded-xl p-8 py-16 text-center space-y-3"
      >
        <div className="w-10 h-10 mx-auto rounded-lg bg-amber-400/10 border border-amber-400/25 flex items-center justify-center text-amber-400">
          <Sparkles className="w-5 h-5" />
        </div>
        <h2 className="text-base font-display font-semibold text-zinc-100">
          Awaiting News Input
        </h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto leading-relaxed">
          Configure your story, mode, vibe, and duration on the left — or launch the Guided Builder
          to answer 5 voice questions and pick from 5 tailored hooks.
        </p>
      </div>
    );
  }

  const beats = deck.scriptBeats && deck.scriptBeats.length > 0 ? deck.scriptBeats : null;

  return (
    <div id="output-section" className="bg-[#16181D] border border-white/8 rounded-xl overflow-hidden">
      {/* Deck Header & Metadata */}
      <div className="p-5 sm:p-6 border-b border-white/8 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center flex-wrap gap-2 text-xs text-zinc-400">
              <span>{deck.resolvedMode}</span>
              <span aria-hidden="true">·</span>
              <span>{deck.resolvedVibe}</span>
              <span aria-hidden="true">·</span>
              <span>{deck.audience}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-zinc-300">
                {deck.wordCount} words (~{deck.estimatedSeconds}s)
              </span>
              {deck.recommendedDurationSeconds && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-amber-300">
                    AI Ideal Length: {deck.recommendedDurationSeconds}s
                  </span>
                </>
              )}
            </div>
            <h2 className="text-xl font-display font-semibold text-zinc-100 text-balance">
              {deck.title}
            </h2>
            {deck.durationRationale && (
              <p className="text-xs text-zinc-400 leading-relaxed pt-0.5">
                Pacing note: {deck.durationRationale}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap w-full sm:w-auto">
            <button
              type="button"
              onClick={onOpenTeleprompter}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium bg-[#0E0F12] border border-white/10 text-zinc-200 hover:border-white/25 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Teleprompter
            </button>
            <button
              type="button"
              onClick={onSaveDeck}
              className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                isSaved
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#0E0F12] border-white/10 text-zinc-200 hover:border-white/25'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              {isSaved ? 'Saved' : 'Save'}
            </button>
            {onPushToWebhook && (
              <button
                type="button"
                onClick={onPushToWebhook}
                disabled={isPushingWebhook}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs font-medium bg-[#0E0F12] border border-white/10 text-zinc-200 hover:border-amber-400/50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                {isPushingWebhook ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5 text-amber-400" />
                )}
                {isPushingWebhook ? 'Sending...' : 'Webhook'}
              </button>
            )}
            <button
              type="button"
              onClick={copyAllEverything}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold bg-amber-400 text-[#0E0F12] hover:bg-amber-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedId === 'all-bundle' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedId === 'all-bundle' ? 'Copied All' : 'Copy All'}
            </button>
          </div>
        </div>

        {deck.verification && (
          <VerificationBanner verification={deck.verification} />
        )}

        {/* Output Navigation Tabs */}
        <div className="flex items-center gap-1 p-1 bg-[#0E0F12] border border-white/6 rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('script')}
            className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'script'
                ? 'bg-[#1E2128] text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Script & Edit Chat
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('social')}
            className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'social'
                ? 'bg-[#1E2128] text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            5 Hashtags & 10 Captions
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('assets')}
            className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'assets'
                ? 'bg-[#1E2128] text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Sources & Visual Assets
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === 'script' && (
        <div className="divide-y divide-white/8">
          {/* Hook Highlight */}
          <div className="p-5 sm:p-6 space-y-2 bg-[#13151A]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-amber-400">Opening Hook</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => toneCoach.togglePlayTarget('hook')}
                  disabled={toneCoach.loadingTarget === 'hook'}
                  className={`inline-flex items-center gap-1 text-xs cursor-pointer transition-colors ${
                    toneCoach.activeTarget === 'hook' && toneCoach.isPlaying
                      ? 'text-amber-300 font-medium'
                      : 'text-zinc-400 hover:text-amber-300'
                  }`}
                >
                  {toneCoach.loadingTarget === 'hook' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : toneCoach.activeTarget === 'hook' && toneCoach.isPlaying ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {toneCoach.loadingTarget === 'hook'
                      ? 'Tuning...'
                      : toneCoach.activeTarget === 'hook' && toneCoach.isPlaying
                        ? 'Pause Hook'
                        : 'Hear Hook Tone'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => copyText('hook', deck.hook)}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  {copiedId === 'hook' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === 'hook' ? 'Copied' : 'Copy Hook'}
                </button>
              </div>
            </div>
            <p className="text-base font-display font-medium text-zinc-100 leading-snug">
              {deck.hook}
            </p>
          </div>

          {/* Full Script Beats or Clean Spoken Lines */}
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-zinc-300">Teleprompter Script</span>
                {beats && (
                  <div className="flex items-center gap-1 p-0.5 bg-[#0E0F12] border border-white/8 rounded-md text-[11px]">
                    <button
                      type="button"
                      onClick={() => setScriptView('timeline')}
                      className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                        scriptView === 'timeline'
                          ? 'bg-[#1E2128] text-amber-300 font-medium'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Beat Timeline
                    </button>
                    <button
                      type="button"
                      onClick={() => setScriptView('clean')}
                      className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                        scriptView === 'clean'
                          ? 'bg-[#1E2128] text-amber-300 font-medium'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Clean Text
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => copyText('full-script', deck.fullScript)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-amber-300 cursor-pointer"
              >
                {copiedId === 'full-script' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedId === 'full-script' ? 'Script Copied' : 'Copy Script'}
              </button>
            </div>

            {/* Vocal Tone Tuner Bar */}
            <ToneTunerBar
              vibe={deck.resolvedVibe}
              voiceChoice={toneCoach.voiceChoice}
              recommendedVoice={toneCoach.recommendedVoice}
              learnedProfiles={toneCoach.learnedProfiles}
              onChangeVoiceChoice={toneCoach.setVoiceChoice}
              intensity={toneCoach.intensity}
              onChangeIntensity={toneCoach.setIntensity}
              playbackRate={toneCoach.playbackRate}
              onChangePlaybackRate={toneCoach.setPlaybackRate}
              activeTarget={toneCoach.activeTarget}
              loadingTarget={toneCoach.loadingTarget}
              isPlaying={toneCoach.isPlaying}
              currentTime={toneCoach.currentTime}
              duration={toneCoach.duration}
              error={toneCoach.error}
              onDismissError={toneCoach.clearError}
              onTogglePlayFull={() => toneCoach.togglePlayTarget('full')}
              onStop={toneCoach.stop}
              onSeek={toneCoach.seek}
            />

            {beats && scriptView === 'timeline' ? (
              <div className="space-y-4">
                {beats.map((beat, index) => {
                  const isBeatActive = toneCoach.activeBeatIndex === index;
                  const isBeatLoading = toneCoach.loadingTarget === index;
                  const isBeatPlaying =
                    toneCoach.activeTarget === index && toneCoach.isPlaying;

                  return (
                    <div
                      key={`${beat.timeRange}-${index}`}
                      className={`space-y-2.5 transition-colors rounded-lg ${
                        isBeatActive
                          ? 'bg-amber-400/[0.06] border-l-2 border-amber-400 pl-3 py-2 -ml-3'
                          : ''
                      }`}
                    >
                      <div className="flex items-baseline gap-2.5 sm:gap-3">
                        <div className="flex items-center gap-1.5 shrink-0 w-28">
                          <button
                            type="button"
                            onClick={() => toneCoach.togglePlayTarget(index)}
                            disabled={isBeatLoading}
                            aria-label={`Hear tone for beat ${beat.timeRange}`}
                            title="Hear delivery for this beat"
                            className={`p-1 rounded transition-colors cursor-pointer ${
                              isBeatPlaying
                                ? 'text-amber-300 bg-amber-400/15'
                                : 'text-zinc-500 hover:text-amber-300 hover:bg-white/6'
                            }`}
                          >
                            {isBeatLoading ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : isBeatPlaying ? (
                              <Pause className="w-3 h-3" />
                            ) : (
                              <Volume2 className="w-3 h-3" />
                            )}
                          </button>
                          <span className="font-mono text-[11px] text-zinc-500">
                            {beat.timeRange}
                          </span>
                        </div>
                        <p className="text-[15px] text-zinc-100 leading-relaxed flex-1">
                          {renderHighlightedText(beat.text)}
                        </p>
                      </div>

                      {(beat.cue && beat.cue !== 'NONE') || beat.brollCue ? (
                        <div className="pl-0 sm:pl-31 flex flex-wrap items-center gap-2">
                          {renderCueBlock(beat.cue)}
                          {beat.brollCue && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-400/8 border border-amber-400/25 text-[11px] font-mono text-amber-200">
                              <Film className="w-3 h-3 text-amber-400 shrink-0" />
                              <span>{beat.brollCue}</span>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2.5 text-[15px] text-zinc-200 leading-relaxed">
                {deck.scriptLines.map((line, index) => (
                  <p key={`${index}-${line.slice(0, 14)}`} className="leading-relaxed">
                    {renderHighlightedText(line)}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* Script Edit Chat */}
          <div className="p-5 sm:p-6 space-y-4 bg-[#13151A]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-semibold text-zinc-100">
                  Script Edit Chat
                </h3>
                <p className="text-xs text-zinc-400">
                  Tell the editor what words to cut, swap, shorten, or punch up.
                </p>
              </div>
              {canUndoEdit && (
                <button
                  type="button"
                  onClick={onUndoEdit}
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Undo Last Edit
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                'Make the hook sharper',
                'Cut 20% of the length',
                'Make the ending hit harder',
                'More conversational tone',
              ].map((quickPrompt) => (
                <button
                  key={quickPrompt}
                  type="button"
                  disabled={isEditing}
                  onClick={() => onSendEdit(quickPrompt)}
                  className="px-2.5 py-1 rounded-md text-xs bg-[#1E2128] border border-white/8 text-zinc-300 hover:border-amber-400/50 hover:text-amber-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {quickPrompt}
                </button>
              ))}
            </div>

            {editMessages.length > 0 && (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {editMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`text-xs px-3 py-2 rounded-lg ${
                      msg.role === 'user'
                        ? 'bg-[#1E2128] text-zinc-100 ml-8 border border-white/8'
                        : 'bg-[#0E0F12] text-zinc-300 mr-8 border border-white/6'
                    }`}
                  >
                    <span className="font-mono text-[10px] text-zinc-500 mr-2">
                      {msg.role === 'user' ? 'You' : 'Editor'}
                    </span>
                    <span>{msg.text}</span>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={editInput}
                onChange={(e) => setEditInput(e.target.value)}
                placeholder="e.g. Swap the ending line for something funnier, or cut beat 3..."
                className="flex-1 bg-[#0E0F12] border border-white/10 rounded-lg px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
              />
              {isVoiceSupported && (
                <button
                  type="button"
                  onClick={() =>
                    onToggleEditVoice((spoken) =>
                      setEditInput((prev) => (prev ? `${prev} ${spoken}` : spoken))
                    )
                  }
                  className={`p-2.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                    activeVoiceFieldId === 'edit-chat'
                      ? 'bg-red-500/20 border-red-500/45 text-red-300'
                      : 'bg-[#0E0F12] border-white/10 text-zinc-300 hover:border-white/25'
                  }`}
                  aria-label="Dictate edit instruction"
                >
                  {activeVoiceFieldId === 'edit-chat' ? (
                    <MicOff className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>
              )}
              <button
                type="submit"
                disabled={isEditing || !editInput.trim()}
                className="px-4 py-2.5 rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-45 transition-colors inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                {isEditing ? 'Updating...' : 'Apply Edit'}
              </button>
            </form>
          </div>
        </div>
      )}

      {activeTab === 'social' && (
        <div className="divide-y divide-white/8">
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-semibold text-zinc-100">
                  5 TikTok Hashtags
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Tuned to TikTok’s 5-tag ceiling for {deck.audience} discovery.
                </p>
              </div>
              <button
                type="button"
                onClick={() => copyText('all-hashtags', deck.hashtags.join(' '))}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 cursor-pointer whitespace-nowrap"
              >
                {copiedId === 'all-hashtags' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedId === 'all-hashtags' ? 'Copied 5 Tags' : 'Copy All 5'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {deck.hashtags.map((tag, i) => (
                <button
                  key={`${tag}-${i}`}
                  type="button"
                  onClick={() => copyText(`tag-${i}`, tag)}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[#0E0F12] border border-white/8 hover:border-amber-400/50 transition-colors cursor-pointer text-left"
                >
                  <span className="font-mono text-xs text-zinc-100">{tag}</span>
                  <span className="text-[11px] text-zinc-500">
                    {copiedId === `tag-${i}` ? 'Copied' : 'Copy'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-semibold text-zinc-100">
                  10 Post Captions
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Click any caption to copy it straight to your clipboard.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'all-captions',
                    deck.captions.map((c, i) => `${i + 1}. ${c}`).join('\n')
                  )
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 cursor-pointer whitespace-nowrap"
              >
                {copiedId === 'all-captions' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedId === 'all-captions' ? 'Copied All 10' : 'Copy All 10'}
              </button>
            </div>

            <div className="divide-y divide-white/6 border border-white/8 rounded-lg bg-[#0E0F12]">
              {deck.captions.map((caption, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => copyText(`cap-${idx}`, caption)}
                  className="w-full px-4 py-3 flex items-start justify-between gap-4 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <div className="flex gap-3 text-xs leading-relaxed">
                    <span className="font-mono text-zinc-500 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="text-zinc-200">{caption}</span>
                  </div>
                  <span className="text-[11px] text-zinc-500 shrink-0">
                    {copiedId === `cap-${idx}` ? 'Copied' : 'Copy'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'assets' && (
        <div className="divide-y divide-white/8">
          {/* Direct Footage Search Hub */}
          {deck.footageSearchLinks && deck.footageSearchLinks.length > 0 && (
            <div className="p-5 sm:p-6 space-y-3 bg-[#13151A]">
              <div>
                <h3 className="text-sm font-display font-semibold text-zinc-100">
                  Instant Footage & Video Finder
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Jump directly to live clips, reels, eyewitness posts, and headlines for this story.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {deck.footageSearchLinks.map((item) => (
                  <a
                    key={item.platform}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-[#0E0F12] border border-white/10 hover:border-amber-400/55 transition-colors text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-amber-300 block">{item.platform}</span>
                      <span className="text-zinc-400 text-[11px] truncate block">{item.label}</span>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Top-of-Video Editing & Visual Assets */}
          <div className="p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-sm font-display font-semibold text-zinc-100">
                Top-of-Video Editing & Visual Assets ({deck.editingAssets.length})
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Exact screenshots, clips, and B-roll links to layer above your face cam while editing.
              </p>
            </div>

            <div className="divide-y divide-white/6 border border-white/8 rounded-lg bg-[#0E0F12]">
              {deck.editingAssets.map((asset, idx) => (
                <div key={idx} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-semibold text-zinc-100">{asset.overlayLabel}</span>
                    <span className="font-mono text-[11px] text-amber-400 shrink-0">
                      {asset.timingCue} · {asset.assetType}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400">{asset.searchQueryOrClip}</p>
                  {asset.quickLinks && asset.quickLinks.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px]">
                      <span className="text-zinc-500">Find clip:</span>
                      {asset.quickLinks.map((ql) => (
                        <a
                          key={ql.platform}
                          href={ql.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-zinc-300 hover:text-amber-300 underline underline-offset-4 decoration-white/15"
                        >
                          <span>{ql.platform}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Verified Sources, Articles & Social Handles */}
          <div className="p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-sm font-display font-semibold text-zinc-100">
                Verified Sources, Video Links & Handles ({deck.sources.length})
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Articles, social accounts, and broadcast links for credibility and fast screenshot gathering.
              </p>
            </div>

            <div className="divide-y divide-white/6 border border-white/8 rounded-lg bg-[#0E0F12]">
              {deck.sources.map((src, idx) => (
                <div key={idx} className="p-3.5 flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center flex-wrap gap-2 text-xs">
                      {src.platform && (
                        <span className="font-mono text-[11px] text-amber-400">{src.platform}</span>
                      )}
                      <span className="font-semibold text-zinc-100">{src.outlet}</span>
                      {src.handleOrTag && (
                        <>
                          <span className="text-zinc-600" aria-hidden="true">·</span>
                          <span className="font-mono text-zinc-300">{src.handleOrTag}</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-zinc-300 break-words">{src.title}</p>
                    <p className="text-[11px] text-zinc-500">{src.usageNote}</p>
                  </div>
                  {src.url && (
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#16181D] border border-white/10 text-xs text-zinc-200 hover:border-amber-400/50 hover:text-amber-200 shrink-0"
                    >
                      Open
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
