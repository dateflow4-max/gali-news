import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  LearnedToneProfile,
  ScriptBeat,
  ToneIntensity,
  ToneVoiceId,
} from '../types/studio';

export const TONE_VOICE_OPTIONS: Array<{
  id: ToneVoiceId;
  label: string;
  trait: string;
}> = [
  { id: 'DylanStyle', label: 'Dylan Style', trait: 'Rapid-Fire News Cadence' },
  { id: 'Puck', label: 'Puck', trait: 'Punchy Creator' },
  { id: 'Charon', label: 'Charon', trait: 'Investigative' },
  { id: 'Fenrir', label: 'Fenrir', trait: 'Urgent Anchor' },
  { id: 'Kore', label: 'Kore', trait: 'Sharp Storyteller' },
  { id: 'Zephyr', label: 'Zephyr', trait: 'Warm & Calm' },
];

export type ToneTarget = 'full' | 'hook' | number;

interface UseToneCoachOptions {
  deckId?: string;
  vibe?: string;
  mode?: string;
  hookText?: string;
  beats?: ScriptBeat[];
  fullScript?: string;
  learnedProfiles?: LearnedToneProfile[];
}

function base64ToWavObjectUrl(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

export function useToneCoach({
  deckId,
  vibe,
  mode,
  hookText,
  beats,
  fullScript,
  learnedProfiles = [],
}: UseToneCoachOptions) {
  const recommendedVoice: ToneVoiceId = 'DylanStyle';

  // Choice key is either preset voice ID (e.g. 'DylanStyle') or 'learned:<profileId>'
  const [voiceChoice, setVoiceChoice] = useState<string>(recommendedVoice);
  const [intensity, setIntensity] = useState<ToneIntensity>('natural');
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [activeTarget, setActiveTarget] = useState<ToneTarget | null>(null);
  const [loadingTarget, setLoadingTarget] = useState<ToneTarget | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [styleSummary, setStyleSummary] = useState<string>('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cacheRef = useRef<Map<string, { url: string; styleSummary: string }>>(
    new Map()
  );
  const currentKeyRef = useRef<string | null>(null);

  const resolvedChoice = useMemo(() => {
    if (voiceChoice.startsWith('learned:')) {
      const profileId = voiceChoice.slice('learned:'.length);
      const profile = learnedProfiles.find((p) => p.id === profileId);
      if (profile) {
        return {
          voiceName: profile.baseVoice || 'DylanStyle',
          customStyleNotes: profile.styleNotes,
          label: profile.name,
        };
      }
    }
    return {
      voiceName: (voiceChoice as ToneVoiceId) || 'DylanStyle',
      customStyleNotes: '',
      label: voiceChoice,
    };
  }, [learnedProfiles, voiceChoice]);

  // Pause active playback cleanly when switching decks
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
    setActiveTarget(null);
    setCurrentTime(0);
    setDuration(0);
    setError(null);
    currentKeyRef.current = null;
  }, [deckId]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setActiveTarget(null);
  }, []);

  const buildCacheKey = useCallback(
    (target: ToneTarget, choiceKey: string, chosenIntensity: ToneIntensity) => {
      const targetPayload =
        target === 'hook'
          ? hookText || ''
          : typeof target === 'number'
            ? beats?.[target]?.text || ''
            : beats && beats.length > 0
              ? beats.map((b) => `${b.cue || ''}:${b.text}`).join('|')
              : fullScript || '';
      return `${deckId || 'none'}::${String(target)}::${choiceKey}::${chosenIntensity}::${vibe || ''}::${targetPayload.slice(0, 120)}::${targetPayload.length}`;
    },
    [beats, deckId, fullScript, hookText, vibe]
  );

  const playUrl = useCallback(
    async (
      url: string,
      summary: string,
      target: ToneTarget,
      cacheKey: string
    ) => {
      if (!audioRef.current) {
        const audio = new Audio();
        audio.addEventListener('timeupdate', () => {
          setCurrentTime(audio.currentTime || 0);
        });
        audio.addEventListener('loadedmetadata', () => {
          setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
        });
        audio.addEventListener('ended', () => {
          setIsPlaying(false);
          setCurrentTime(0);
        });
        audio.addEventListener('pause', () => {
          setIsPlaying(false);
        });
        audio.addEventListener('play', () => {
          setIsPlaying(true);
        });
        audioRef.current = audio;
      }

      const audio = audioRef.current;
      if (currentKeyRef.current !== cacheKey) {
        audio.src = url;
        audio.currentTime = 0;
        currentKeyRef.current = cacheKey;
      }
      audio.playbackRate = playbackRate;
      setActiveTarget(target);
      setStyleSummary(summary);
      await audio.play();
    },
    [playbackRate]
  );

  const togglePlayTarget = useCallback(
    async (target: ToneTarget = 'full') => {
      setError(null);
      const cacheKey = buildCacheKey(target, voiceChoice, intensity);

      if (
        audioRef.current &&
        currentKeyRef.current === cacheKey &&
        activeTarget === target
      ) {
        if (!audioRef.current.paused) {
          audioRef.current.pause();
          return;
        }
        audioRef.current.playbackRate = playbackRate;
        await audioRef.current.play();
        return;
      }

      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        await playUrl(cached.url, cached.styleSummary, target, cacheKey);
        return;
      }

      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }

      setLoadingTarget(target);
      try {
        const body =
          target === 'hook'
            ? {
                text: hookText || '',
                vibe,
                mode,
                voiceName: resolvedChoice.voiceName,
                intensity,
                customStyleNotes: resolvedChoice.customStyleNotes,
              }
            : typeof target === 'number'
              ? {
                  beats: beats?.[target] ? [beats[target]] : [],
                  text: beats?.[target]?.text || '',
                  vibe,
                  mode,
                  voiceName: resolvedChoice.voiceName,
                  intensity,
                  customStyleNotes: resolvedChoice.customStyleNotes,
                }
              : {
                  beats: beats && beats.length > 0 ? beats : undefined,
                  text: fullScript || '',
                  vibe,
                  mode,
                  voiceName: resolvedChoice.voiceName,
                  intensity,
                  customStyleNotes: resolvedChoice.customStyleNotes,
                };

        const res = await fetch('/api/tone-coach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not generate tone audio.');
        }

        const objectUrl = base64ToWavObjectUrl(data.audioBase64, data.mimeType);
        const summary = data.styleSummary || `${vibe || 'Creator'} delivery`;
        cacheRef.current.set(cacheKey, { url: objectUrl, styleSummary: summary });
        await playUrl(objectUrl, summary, target, cacheKey);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Tone audio failed.');
      } finally {
        setLoadingTarget(null);
      }
    },
    [
      activeTarget,
      beats,
      buildCacheKey,
      fullScript,
      hookText,
      intensity,
      mode,
      playUrl,
      playbackRate,
      resolvedChoice,
      vibe,
      voiceChoice,
    ]
  );

  const seek = useCallback((seconds: number) => {
    if (!audioRef.current || !Number.isFinite(seconds)) return;
    audioRef.current.currentTime = Math.max(0, seconds);
    setCurrentTime(audioRef.current.currentTime);
  }, []);

  const activeBeatIndex = useMemo(() => {
    if (!isPlaying || activeTarget !== 'full' || !beats || beats.length === 0 || duration <= 0) {
      return typeof activeTarget === 'number' && isPlaying ? activeTarget : null;
    }
    const wordCounts = beats.map((b) =>
      Math.max(1, b.text.replace(/\*\*/g, '').trim().split(/\s+/).length)
    );
    const totalWords = wordCounts.reduce((acc, n) => acc + n, 0);
    const targetWordPos = (currentTime / duration) * totalWords;

    let running = 0;
    for (let i = 0; i < wordCounts.length; i++) {
      running += wordCounts[i];
      if (targetWordPos <= running) return i;
    }
    return beats.length - 1;
  }, [activeTarget, beats, currentTime, duration, isPlaying]);

  return {
    voiceChoice,
    setVoiceChoice,
    recommendedVoice,
    learnedProfiles,
    intensity,
    setIntensity,
    playbackRate,
    setPlaybackRate,
    activeTarget,
    loadingTarget,
    isPlaying,
    currentTime,
    duration,
    error,
    clearError: () => setError(null),
    styleSummary,
    activeBeatIndex,
    togglePlayTarget,
    stop,
    seek,
  };
}
