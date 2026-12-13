import { useEffect, useRef, useState } from 'react';
import { Headphones, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { useToneCoach } from '../hooks/useToneCoach';
import { ToneTunerBar } from './ToneTunerBar';

type ToneCoachController = ReturnType<typeof useToneCoach>;

interface TeleprompterModalProps {
  isOpen: boolean;
  title: string;
  vibe?: string;
  lines: string[];
  toneCoach?: ToneCoachController;
  onClose: () => void;
}

export function TeleprompterModal({
  isOpen,
  title,
  vibe = 'Investigative',
  lines,
  toneCoach,
  onClose,
}: TeleprompterModalProps) {
  const [scrolling, setScrolling] = useState(false);
  const [speed, setSpeed] = useState(35);
  const [fontSize, setFontSize] = useState(32);
  const [showTuner, setShowTuner] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setScrolling(false);
      setShowTuner(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !scrolling) return;
    const interval = window.setInterval(() => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop += 1;
      }
    }, Math.max(12, 85 - speed));
    return () => window.clearInterval(interval);
  }, [isOpen, scrolling, speed]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#07080A] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Teleprompter mode"
    >
      <div className="border-b border-white/10 px-4 sm:px-6 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-zinc-400">Teleprompter · {vibe}</p>
            <h2 className="text-base font-display font-semibold text-zinc-100 truncate">
              {title}
            </h2>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              <span>Size</span>
              <input
                type="range"
                min={22}
                max={48}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-20 accent-amber-400"
              />
              <span className="font-mono text-zinc-300 w-9">{fontSize}px</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-zinc-400">
              <span>Speed</span>
              <input
                type="range"
                min={10}
                max={75}
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="w-20 accent-amber-400"
              />
            </label>

            {toneCoach && (
              <button
                type="button"
                onClick={() => setShowTuner((prev) => !prev)}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  showTuner || toneCoach.isPlaying
                    ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
                    : 'bg-[#16181D] border-white/10 text-zinc-200 hover:border-white/25'
                }`}
              >
                <Headphones className="w-3.5 h-3.5" />
                {toneCoach.isPlaying ? 'Tone Playing' : 'Tone Tuner'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setScrolling((prev) => !prev)}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-400 text-[#0E0F12] rounded-lg hover:bg-amber-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              {scrolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {scrolling ? 'Pause' : 'Auto Scroll'}
            </button>

            <button
              type="button"
              onClick={() => {
                setScrolling(false);
                if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
              }}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#16181D] border border-white/10 text-zinc-200 rounded-lg hover:bg-[#1E2128] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-zinc-100 rounded-lg hover:bg-white/6 transition-colors cursor-pointer"
              aria-label="Close teleprompter"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {toneCoach && showTuner && (
          <div className="max-w-3xl mx-auto">
            <ToneTunerBar
              compact
              vibe={vibe}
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
          </div>
        )}
      </div>

      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto px-6 sm:px-12 py-16 max-w-3xl mx-auto w-full space-y-6"
      >
        {lines.map((line, index) => {
          const isSpokenLine = toneCoach?.activeBeatIndex === index;
          return (
            <p
              key={`${index}-${line.slice(0, 12)}`}
              style={{ fontSize: `${fontSize}px`, lineHeight: 1.45 }}
              className={`font-display font-medium tracking-tight transition-colors ${
                isSpokenLine ? 'text-amber-300' : 'text-zinc-100'
              }`}
            >
              {line}
            </p>
          );
        })}
        <div className="h-64" />
      </div>
    </div>
  );
}
