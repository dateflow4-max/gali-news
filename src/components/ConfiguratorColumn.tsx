import { Mic, MicOff, Sparkles, Zap } from 'lucide-react';
import { SCRIPT_MODES, SCRIPT_VIBES, STARTER_STORIES } from '../data/studioConfig';
import type {
  AudienceTarget,
  FormatStyle,
  ScriptModeId,
  ScriptVibeId,
  WorkflowMode,
} from '../types/studio';

interface ConfiguratorColumnProps {
  storyInput: string;
  onChangeStoryInput: (val: string) => void;
  workflowMode: WorkflowMode;
  onChangeWorkflowMode: (mode: WorkflowMode) => void;
  durationSeconds: number;
  onChangeDurationSeconds: (secs: number) => void;
  selectedMode: ScriptModeId;
  onSelectMode: (mode: ScriptModeId) => void;
  selectedVibe: ScriptVibeId;
  onSelectVibe: (vibe: ScriptVibeId) => void;
  audience: AudienceTarget;
  onChangeAudience: (aud: AudienceTarget) => void;
  formatStyle: FormatStyle;
  onChangeFormatStyle: (fmt: FormatStyle) => void;
  onPrimaryAction: () => void;
  isLoading: boolean;
  isVoiceActive: boolean;
  isVoiceSupported: boolean;
  onToggleStoryVoice: () => void;
}

export function ConfiguratorColumn({
  storyInput,
  onChangeStoryInput,
  workflowMode,
  onChangeWorkflowMode,
  durationSeconds,
  onChangeDurationSeconds,
  selectedMode,
  onSelectMode,
  selectedVibe,
  onSelectVibe,
  audience,
  onChangeAudience,
  formatStyle,
  onChangeFormatStyle,
  onPrimaryAction,
  isLoading,
  isVoiceActive,
  isVoiceSupported,
  onToggleStoryVoice,
}: ConfiguratorColumnProps) {
  const targetWords = Math.round(durationSeconds * 2.5);

  const formatDurationLabel = (secs: number) => {
    if (secs < 60) return `${secs}s`;
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
  };

  return (
    <section className="bg-[#16181D] border border-white/8 rounded-xl p-5 space-y-6">
      {/* Workflow Mode Switcher */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-zinc-400">Studio Workflow</span>
          <span className="text-xs text-zinc-500">
            {workflowMode === 'guided' ? 'Research · 5 Questions · 5 Hooks' : 'Instant Script'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0E0F12] border border-white/6 rounded-lg">
          <button
            type="button"
            onClick={() => onChangeWorkflowMode('guided')}
            className={`px-3 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              workflowMode === 'guided'
                ? 'bg-[#1E2128] text-zinc-100 border border-white/10'
                : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
            }`}
          >
            Guided Builder
          </button>
          <button
            type="button"
            onClick={() => onChangeWorkflowMode('quick')}
            className={`px-3 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              workflowMode === 'quick'
                ? 'bg-[#1E2128] text-zinc-100 border border-white/10'
                : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
            }`}
          >
            Quick Generate
          </button>
        </div>
      </div>

      {/* Story Input */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="story-input" className="text-sm font-display font-semibold text-zinc-100">
            Headline, Story, or Raw Notes
          </label>
          {isVoiceSupported && (
            <button
              type="button"
              onClick={onToggleStoryVoice}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isVoiceActive
                  ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                  : 'bg-[#0E0F12] text-zinc-300 border border-white/8 hover:border-white/20'
              }`}
            >
              {isVoiceActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {isVoiceActive ? 'Stop Mic' : 'Dictate Story'}
            </button>
          )}
        </div>

        <textarea
          id="story-input"
          rows={5}
          value={storyInput}
          onChange={(e) => onChangeStoryInput(e.target.value)}
          placeholder="Paste a headline, an article summary, a rumor, or speak your story idea..."
          className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3.5 py-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70 transition-colors resize-y leading-relaxed"
        />

        {/* Quick starter stories */}
        <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-500">
          <span>Try sample:</span>
          {STARTER_STORIES.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                onChangeStoryInput(sample.story);
                onSelectMode(sample.mode);
              }}
              className="text-zinc-400 hover:text-amber-300 underline underline-offset-4 decoration-white/15 hover:decoration-amber-400/60 transition-colors cursor-pointer"
            >
              {sample.label}
            </button>
          ))}
        </div>
      </div>

      {/* Duration + Audience + Line Formatting */}
      <div className="pt-4 border-t border-white/8 space-y-5">
        <div>
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="font-medium text-zinc-300">Video Duration</span>
            <span className="font-mono text-zinc-300">
              {formatDurationLabel(durationSeconds)} · ~{targetWords} words
            </span>
          </div>
          <input
            type="range"
            min={15}
            max={180}
            step={5}
            value={durationSeconds}
            onChange={(e) => onChangeDurationSeconds(Number(e.target.value))}
            aria-label="Video duration in seconds"
            className="w-full accent-amber-400 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] font-mono text-zinc-500 mt-1">
            <span>15s</span>
            <span>60s</span>
            <span>2m</span>
            <span>3m</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <span className="block text-xs font-medium text-zinc-300 mb-2">Target Audience</span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#0E0F12] border border-white/6 rounded-lg">
              {(['Global', 'Uganda', 'Both'] as AudienceTarget[]).map((aud) => (
                <button
                  key={aud}
                  type="button"
                  onClick={() => onChangeAudience(aud)}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    audience === aud
                      ? 'bg-[#1E2128] text-amber-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {aud}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-zinc-300 mb-2">Script Layout</span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0E0F12] border border-white/6 rounded-lg">
              <button
                type="button"
                onClick={() => onChangeFormatStyle('caption-breaks')}
                className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  formatStyle === 'caption-breaks'
                    ? 'bg-[#1E2128] text-amber-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Caption Lines
              </button>
              <button
                type="button"
                onClick={() => onChangeFormatStyle('paragraphs')}
                className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  formatStyle === 'paragraphs'
                    ? 'bg-[#1E2128] text-amber-300'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Paragraphs
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 10 Script Modes */}
      <div className="pt-4 border-t border-white/8">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-medium text-zinc-300">Script Mode (10)</span>
          <span className="text-xs text-zinc-500">Flexible guidance</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {SCRIPT_MODES.map((m) => {
            const active = selectedMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMode(m.id)}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1E2128] border-amber-400/50 text-zinc-100'
                    : 'bg-[#0E0F12]/70 border-white/6 text-zinc-300 hover:border-white/15'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: m.accentHex }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold truncate">{m.label}</span>
                </div>
                <p className="text-[11px] text-zinc-500 mt-1 line-clamp-1">{m.shortDesc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 12 Vibes */}
      <div className="pt-4 border-t border-white/8">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-medium text-zinc-300">Delivery Vibe (12)</span>
          <span className="text-xs text-zinc-500">Remembered per mode</span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
          {SCRIPT_VIBES.map((vibe) => {
            const active = selectedVibe === vibe;
            return (
              <button
                key={vibe}
                type="button"
                onClick={() => onSelectVibe(vibe)}
                className={`px-2.5 py-2 rounded-md text-xs font-medium border transition-colors cursor-pointer truncate ${
                  active
                    ? 'bg-amber-400/15 border-amber-400/55 text-amber-200'
                    : 'bg-[#0E0F12]/70 border-white/6 text-zinc-400 hover:text-zinc-200 hover:border-white/15'
                }`}
              >
                {vibe}
              </button>
            );
          })}
        </div>
      </div>

      {/* Primary Action */}
      <div className="pt-2">
        <button
          type="button"
          onClick={onPrimaryAction}
          disabled={isLoading || !storyInput.trim()}
          className="w-full py-3 px-4 rounded-lg bg-amber-400 text-[#0E0F12] text-sm font-semibold hover:bg-amber-300 disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 cursor-pointer"
        >
          {workflowMode === 'guided' ? (
            <>
              <Sparkles className="w-4 h-4" />
              {isLoading ? 'Researching Story...' : 'Research & Start 5 Questions'}
            </>
          ) : (
            <>
              <Zap className="w-4 h-4" />
              {isLoading ? 'Researching & Writing...' : 'Research & Generate Script'}
            </>
          )}
        </button>
      </div>
    </section>
  );
}
