import { useCallback, useEffect, useRef, useState } from 'react';

export type BriefingAudioSection = 'summary' | 'facts' | 'reactions';

function base64ToWavUrl(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

export function useBriefingReader(resetKey: string) {
  const [activeSection, setActiveSection] = useState<BriefingAudioSection | null>(null);
  const [loadingSection, setLoadingSection] = useState<BriefingAudioSection | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cacheRef = useRef<Map<string, string>>(new Map());
  const currentKeyRef = useRef<string | null>(null);
  const usingSpeechSynthRef = useRef(false);

  const stopAll = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (usingSpeechSynthRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    usingSpeechSynthRef.current = false;
    setIsPlaying(false);
    setActiveSection(null);
  }, []);

  useEffect(() => {
    stopAll();
    currentKeyRef.current = null;
  }, [resetKey, stopAll]);

  useEffect(() => {
    const cache = cacheRef.current;
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      for (const url of cache.values()) {
        URL.revokeObjectURL(url);
      }
      cache.clear();
    };
  }, []);

  const playUrl = useCallback(async (url: string, section: BriefingAudioSection, cacheKey: string) => {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.addEventListener('ended', () => {
        setIsPlaying(false);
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
    setActiveSection(section);
    await audio.play();
  }, []);

  const toggleSection = useCallback(
    async (section: BriefingAudioSection, text: string) => {
      const cleanText = text.trim();
      if (!cleanText) return;

      const cacheKey = `${resetKey}::${section}::${cleanText.length}`;

      // If speechSynthesis is currently speaking this section, stop it
      if (
        usingSpeechSynthRef.current &&
        activeSection === section &&
        typeof window !== 'undefined' &&
        'speechSynthesis' in window
      ) {
        window.speechSynthesis.cancel();
        usingSpeechSynthRef.current = false;
        setIsPlaying(false);
        setActiveSection(null);
        return;
      }

      // Toggle existing audio element if same section
      if (
        audioRef.current &&
        currentKeyRef.current === cacheKey &&
        activeSection === section
      ) {
        if (!audioRef.current.paused) {
          audioRef.current.pause();
          return;
        }
        await audioRef.current.play();
        return;
      }

      // Pause any currently playing audio or speech
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      usingSpeechSynthRef.current = false;

      const cachedUrl = cacheRef.current.get(cacheKey);
      if (cachedUrl) {
        await playUrl(cachedUrl, section, cacheKey);
        return;
      }

      setLoadingSection(section);
      try {
        const res = await fetch('/api/tone-coach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: cleanText,
            vibe: 'Calm',
            mode: 'Research Briefing',
            voiceName: 'Zephyr',
            intensity: 'natural',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || 'TTS failed');
        }
        const url = base64ToWavUrl(data.audioBase64, data.mimeType || 'audio/wav');
        cacheRef.current.set(cacheKey, url);
        await playUrl(url, section, cacheKey);
      } catch {
        // Fallback to browser SpeechSynthesis so reading aloud always works smoothly
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          const utterance = new SpeechSynthesisUtterance(cleanText);
          utterance.rate = 1.05;
          utterance.onend = () => {
            usingSpeechSynthRef.current = false;
            setIsPlaying(false);
            setActiveSection(null);
          };
          utterance.onerror = () => {
            usingSpeechSynthRef.current = false;
            setIsPlaying(false);
            setActiveSection(null);
          };
          usingSpeechSynthRef.current = true;
          setActiveSection(section);
          setIsPlaying(true);
          window.speechSynthesis.speak(utterance);
        }
      } finally {
        setLoadingSection(null);
      }
    },
    [activeSection, playUrl, resetKey]
  );

  return {
    activeSection,
    loadingSection,
    isPlaying,
    toggleSection,
    stopAll,
  };
}
