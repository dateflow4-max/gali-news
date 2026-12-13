import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  0: SpeechRecognitionAlternative;
}

interface SpeechRecognitionResultList {
  length: number;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function useVoiceInput() {
  const [activeFieldId, setActiveFieldId] = useState<string | null>(null);
  const [interimText, setInterimText] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const activeFieldRef = useRef<string | null>(null);
  const isSupported = Boolean(getSpeechRecognitionCtor());

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already ended
      }
      recognitionRef.current = null;
    }
    activeFieldRef.current = null;
    setActiveFieldId(null);
    setInterimText('');
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const toggleListening = useCallback(
    (fieldId: string, onFinalTranscript: (transcript: string) => void) => {
      setVoiceError(null);
      if (activeFieldRef.current === fieldId) {
        stopListening();
        return;
      }

      stopListening();

      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setVoiceError('Voice dictation is not supported in this browser. Please type your answer.');
        return;
      }

      try {
        const recognition = new Ctor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        recognition.onresult = (event: SpeechRecognitionEventLike) => {
          let finalChunk = '';
          let interimChunk = '';

          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            const text = res[0]?.transcript ?? '';
            if (res.isFinal) {
              finalChunk += text;
            } else {
              interimChunk += text;
            }
          }

          if (finalChunk.trim()) {
            onFinalTranscript(finalChunk.trim());
          }
          setInterimText(interimChunk);
        };

        recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
          if (event.error === 'not-allowed') {
            setVoiceError('Microphone access was blocked. Enable mic permission in your browser to dictate.');
          } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
            setVoiceError(`Voice input error: ${event.error}`);
          }
          stopListening();
        };

        recognition.onend = () => {
          if (activeFieldRef.current === fieldId) {
            activeFieldRef.current = null;
            setActiveFieldId(null);
            setInterimText('');
          }
        };

        recognitionRef.current = recognition;
        activeFieldRef.current = fieldId;
        setActiveFieldId(fieldId);
        recognition.start();
      } catch {
        setVoiceError('Could not start microphone dictation.');
        stopListening();
      }
    },
    [stopListening]
  );

  return {
    isSupported,
    activeFieldId,
    interimText,
    voiceError,
    clearVoiceError: () => setVoiceError(null),
    toggleListening,
    stopListening,
  };
}
