import { Headphones, Loader2, Pause, Play, Square, Volume2 } from 'lucide-react';
import { TONE_VOICE_OPTIONS, type ToneTarget } from '../hooks/useToneCoach';
import type { LearnedToneProfile, ToneIntensity, ToneVoiceId } from '../types/studio';

interface ToneTunerBarProps {
  vibe: string;
  voiceChoice: string;
  recommendedVoice: ToneVoiceId;
  learnedProfiles?: LearnedToneProfile[];
  onChangeVoiceChoice: (choice: string) => void;
  intensity: ToneIntensity;
  onChangeIntensity: (intensity: ToneIntensity) => void;
  playbackRate: number;
  onChangePlaybackRate: (rate: number) => void;
  activeTarget: ToneTarget | null;
  loadingTarget: ToneTarget | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  error: string | null;
  onDismissError: () => void;
  onTogglePlayFull: () => void;
  onStop: () => void;
  onSeek: (seconds: number) => void;
  compact?: boolean;
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

const INTENSITY_OPTIONS: Array<{ id: ToneIntensity; label: string }> = [
  { id: 'subtle', label: 'Subtle' },
  { id: 'natural', label: 'Creator' },
  { id: 'full-send', label: 'Full Send' },
];

const SPEED_OPTIONS = [0.9, 1, 1.15];

export function ToneTunerBar({
  vibe,
  voiceChoice,
  recommendedVoice,
  learnedProfiles = [],
  onChangeVoiceChoice,
  intensity,
  onChangeIntensity,
  playbackRate,
  onChangePlaybackRate,
  activeTarget,
  loadingTarget,
  isPlaying,
  currentTime,
  duration,
  error,
  onDismissError,
  onTogglePlayFull,
  onStop,
  onSeek,
  compact = false,
}: ToneTunerBarProps) {
  const isFullActive = activeTarget === 'full';
  const isLoadingFull = loadingTarget === 'full';
  const isFullPlaying = isFullActive && isPlaying;
  const hasLoadedTrack = activeTarget !== null && duration > 0;

  return (
    <div
      className={`rounded-xl bg-[#111318] border border-white/10 ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      {/* Top Row: Title + Primary Play Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-400/12 border border-amber-400/30 flex items-center justify-center text-amber-400 shrink-0">
            <Headphones className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-display font-semibold text-zinc-100">
                Vocal Tone Tuner
              </span>
              <span className="text-[11px] font-mono text-amber-300/90">
                Story-Adaptive · {vibe}
              </span>
            </div>
            {!compact && (
              <p className="text-[11px] text-zinc-400 truncate">
                Adapts pacing, pauses, and emphasis to how this story feels (Dylan-style cadence or learned video styles).
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onTogglePlayFull}
            disabled={isLoadingFull}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isLoadingFull ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isFullPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>
              {isLoadingFull
                ? 'Tuning Voice...'
                : isFullPlaying
                  ? 'Pause Coach'
                  : isFullActive
                    ? 'Resume Coach'
                    : 'Hear Full Delivery'}
            </span>
          </button>

          {(isPlaying || activeTarget !== null) && (
            <button
              type="button"
              onClick={onStop}
              className="p-2 min-h-[38px] min-w-[38px] rounded-lg bg-[#16181D] border border-white/10 text-zinc-300 hover:border-white/25 hover:text-zinc-100 transition-colors flex items-center justify-center cursor-pointer"
              aria-label="Stop audio coach"
              title="Stop playback"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Controls Row: Voice Persona, Energy Level, Speed */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-white/6">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-400 min-w-0">
            <Volume2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span>Tone</span>
            <select
              value={voiceChoice}
              onChange={(e) => onChangeVoiceChoice(e.target.value)}
              className="bg-[#0E0F12] border border-white/10 rounded-md px-2 py-1 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70 cursor-pointer max-w-[215px]"
            >
              <optgroup label="Creator & Anchor Voices">
                {TONE_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} · {v.trait}
                    {v.id === recommendedVoice ? ' (Default)' : ''}
                  </option>
                ))}
              </optgroup>
              {learnedProfiles.length > 0 && (
                <optgroup label="Learned From Uploaded Videos">
                  {learnedProfiles.map((p) => (
                    <option key={p.id} value={`learned:${p.id}`}>
                      {p.name} ({p.platform})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>

          <div className="flex items-center gap-0.5 p-0.5 bg-[#0E0F12] border border-white/10 rounded-md">
            {INTENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeIntensity(opt.id)}
                className={`px-2 py-1 rounded text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                  intensity === opt.id
                    ? 'bg-[#1E2128] text-amber-300 font-medium'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1 bg-[#0E0F12] border border-white/10 rounded-md p-0.5">
          {SPEED_OPTIONS.map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => onChangePlaybackRate(rate)}
              className={`px-2 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                playbackRate === rate
                  ? 'bg-[#1E2128] text-zinc-100 font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {rate}x
            </button>
          ))}
        </div>
      </div>

      {/* Scrub Progress Bar (shown once audio is loaded) */}
      {hasLoadedTrack && (
        <div className="flex items-center gap-3 pt-1">
          <span className="font-mono text-[11px] text-zinc-400 w-9 shrink-0">
            {formatAudioTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Audio coach timeline"
            className="flex-1 h-1.5 accent-amber-400 cursor-pointer"
          />
          <span className="font-mono text-[11px] text-zinc-500 w-9 text-right shrink-0">
            {formatAudioTime(duration)}
          </span>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-[11px] text-red-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
