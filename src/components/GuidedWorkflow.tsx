import {
  ArrowRight,
  Check,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Pause,
  PenLine,
  Volume2,
} from 'lucide-react';
import { type BriefingAudioSection, useBriefingReader } from '../hooks/useBriefingReader';
import type { AudienceTarget, HookOption, ResearchBriefing } from '../types/studio';
import { VerificationBanner } from './VerificationBanner';

interface GuidedWorkflowProps {
  briefing: ResearchBriefing;
  answers: Record<string, string>;
  onChangeAnswer: (questionId: string, value: string) => void;
  selectedAngle: string;
  onSelectAngle: (angle: string) => void;
  audience: AudienceTarget;
  onChangeAudience: (aud: AudienceTarget) => void;
  hooks: HookOption[];
  selectedHookId: string;
  onSelectHookId: (id: string) => void;
  customHook: string;
  onChangeCustomHook: (val: string) => void;
  onGenerateHooks: () => void;
  onBuildFinalScript: () => void;
  isLoadingHooks: boolean;
  isLoadingScript: boolean;
  activeVoiceFieldId: string | null;
  interimText: string;
  isVoiceSupported: boolean;
  onToggleQuestionVoice: (questionId: string) => void;
  onResetGuided: () => void;
}

export function GuidedWorkflow({
  briefing,
  answers,
  onChangeAnswer,
  selectedAngle,
  onSelectAngle,
  audience,
  onChangeAudience,
  hooks,
  selectedHookId,
  onSelectHookId,
  customHook,
  onChangeCustomHook,
  onGenerateHooks,
  onBuildFinalScript,
  isLoadingHooks,
  isLoadingScript,
  activeVoiceFieldId,
  interimText,
  isVoiceSupported,
  onToggleQuestionVoice,
  onResetGuided,
}: GuidedWorkflowProps) {
  const hasHooks = hooks.length > 0;
  const reader = useBriefingReader(`${briefing.headline}::${briefing.researchedAt || ''}`);

  const renderListenButton = (
    section: BriefingAudioSection,
    label: string,
    text: string
  ) => {
    const isThisLoading = reader.loadingSection === section;
    const isThisPlaying = reader.activeSection === section && reader.isPlaying;
    return (
      <button
        type="button"
        onClick={() => reader.toggleSection(section, text)}
        disabled={isThisLoading}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          isThisPlaying
            ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
            : 'bg-[#0E0F12] border-white/10 text-zinc-300 hover:border-amber-400/45 hover:text-amber-200'
        }`}
      >
        {isThisLoading ? (
          <Loader2 className="w-3 h-3 animate-spin" />
        ) : isThisPlaying ? (
          <Pause className="w-3 h-3" />
        ) : (
          <Volume2 className="w-3 h-3" />
        )}
        <span>{isThisLoading ? 'Loading...' : isThisPlaying ? 'Pause' : label}</span>
      </button>
    );
  };

  return (
    <div className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/8">
        <div>
          <p className="text-xs font-mono text-amber-400">
            {hasHooks ? 'Step 2 of 2 · Pick Your Hook' : 'Step 1 of 2 · Research Briefing & 5 Questions'}
            {briefing.searchUsed === false
              ? ' · Built from your text (search quota busy)'
              : briefing.researchedAt
              ? ` · Live Search (${briefing.researchedAt})`
              : ''}
          </p>
          <h2 className="text-lg font-display font-semibold text-zinc-100 mt-1 text-balance">
            {briefing.headline}
          </h2>
        </div>
        <button
          type="button"
          onClick={onResetGuided}
          className="text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Exit Guided
        </button>
      </div>

      {/* Fact-Check & Freshness Gate */}
      {briefing.verification && (
        <VerificationBanner verification={briefing.verification} />
      )}

      {/* Live Research Summary */}
      <div className="space-y-4">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <h3 className="text-xs font-semibold text-zinc-300">Verified Research Summary</h3>
            {renderListenButton(
              'summary',
              'Listen to Summary',
              `${briefing.headline}. ${briefing.summary}`
            )}
          </div>
          <p className="text-sm text-zinc-300 leading-relaxed">{briefing.summary}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h4 className="text-xs font-semibold text-zinc-300">Key Facts &amp; Consequences</h4>
              {renderListenButton(
                'facts',
                'Read Facts',
                `Key facts and consequences. ${briefing.keyFacts
                  .map((fact, idx) => `Fact ${idx + 1}: ${fact}`)
                  .join('. ')}`
              )}
            </div>
            <ul className="space-y-1.5 text-xs text-zinc-400 leading-relaxed">
              {briefing.keyFacts.map((fact, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="font-mono text-zinc-500 shrink-0">0{idx + 1}.</span>
                  <span>{fact}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h4 className="text-xs font-semibold text-zinc-300">What People Are Saying Online</h4>
              {renderListenButton(
                'reactions',
                'Read Reactions',
                `What people are saying online. ${briefing.onlineReactions.join('. ')}`
              )}
            </div>
            <ul className="space-y-1.5 text-xs text-zinc-400 leading-relaxed">
              {briefing.onlineReactions.map((item, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="text-amber-400/80 shrink-0">-</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {briefing.sources.length > 0 && (
          <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-500">
            <span>Verified sources:</span>
            {briefing.sources.slice(0, 5).map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-zinc-300 hover:text-amber-300 underline underline-offset-4 decoration-white/15"
              >
                <span className="truncate max-w-[180px]">{src.title}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Angle + Audience Selector */}
      <div className="pt-5 border-t border-white/8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-zinc-300">Pick Your Story Angle</span>
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">Audience:</span>
            {(['Global', 'Uganda', 'Both'] as AudienceTarget[]).map((aud) => (
              <button
                key={aud}
                type="button"
                onClick={() => onChangeAudience(aud)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  audience === aud
                    ? 'bg-amber-400/15 text-amber-200 border border-amber-400/45'
                    : 'bg-[#0E0F12] text-zinc-400 border border-white/8 hover:text-zinc-200'
                }`}
              >
                {aud}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {briefing.suggestedAngles.map((angle) => {
            const active = selectedAngle === angle;
            return (
              <button
                key={angle}
                type="button"
                onClick={() => onSelectAngle(angle)}
                className={`text-left px-3.5 py-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1E2128] border-amber-400/60 text-zinc-100'
                    : 'bg-[#0E0F12]/70 border-white/6 text-zinc-300 hover:border-white/15'
                }`}
              >
                {angle}
              </button>
            );
          })}
        </div>
      </div>

      {/* The 5 Voice-Answerable Questions */}
      <div className="pt-5 border-t border-white/8 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-semibold text-zinc-100">
              Your 5 Creator Questions
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Speak into the mic or type your raw take so the script sounds like you.
            </p>
          </div>
          {!isVoiceSupported && (
            <span className="text-xs text-zinc-500">Type answers below</span>
          )}
        </div>

        <div className="space-y-4">
          {briefing.interviewQuestions.map((q, idx) => {
            const fieldId = `question_${q.id}`;
            const isListening = activeVoiceFieldId === fieldId;
            return (
              <div key={q.id} className="space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                  <label htmlFor={fieldId} className="text-xs font-medium text-zinc-200 leading-relaxed">
                    <span className="font-mono text-amber-400 mr-1.5">0{idx + 1}.</span>
                    {q.question}
                  </label>
                  {isVoiceSupported && (
                    <button
                      type="button"
                      onClick={() => onToggleQuestionVoice(q.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isListening
                          ? 'bg-red-500/20 text-red-300 border border-red-500/45'
                          : 'bg-[#0E0F12] text-zinc-300 border border-white/10 hover:border-white/25'
                      }`}
                    >
                      {isListening ? (
                        <>
                          <MicOff className="w-3.5 h-3.5" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5" />
                          Voice
                        </>
                      )}
                    </button>
                  )}
                </div>

                <textarea
                  id={fieldId}
                  rows={2}
                  value={answers[q.id] ?? ''}
                  onChange={(e) => onChangeAnswer(q.id, e.target.value)}
                  placeholder={q.placeholder}
                  className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70 transition-colors"
                />
                {isListening && interimText && (
                  <p className="text-xs text-amber-300/80 italic">Listening: {interimText}</p>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onGenerateHooks}
          disabled={isLoadingHooks}
          className="w-full py-2.5 px-4 rounded-lg bg-[#1E2128] border border-amber-400/50 text-amber-200 text-xs font-semibold hover:bg-amber-400/15 disabled:opacity-45 transition-colors flex items-center justify-center gap-2 cursor-pointer"
        >
          {isLoadingHooks
            ? 'Writing 5 Hooks...'
            : hasHooks
            ? 'Regenerate 5 Hooks from Updated Answers'
            : 'Generate 5 Hooks to Pick From'}
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Step 2: 5 Hooks Picker + Write My Own */}
      {hasHooks && (
        <div className="pt-5 border-t border-white/8 space-y-4">
          <div>
            <h3 className="text-sm font-display font-semibold text-zinc-100">
              Pick Your Opening Hook (5 Options or Write Your Own)
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Select the opening line that fits your delivery best.
            </p>
          </div>

          <div className="space-y-2.5">
            {hooks.map((hook, idx) => {
              const selected = selectedHookId === hook.id;
              return (
                <button
                  key={hook.id}
                  type="button"
                  onClick={() => onSelectHookId(hook.id)}
                  className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#1E2128] border-amber-400 text-zinc-100'
                      : 'bg-[#0E0F12]/70 border-white/8 text-zinc-300 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span className="text-[11px] font-mono text-amber-400">
                      0{idx + 1} · {hook.styleLabel}
                    </span>
                    {selected && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                  </div>
                  <p className="text-sm font-medium text-zinc-100 leading-snug">
                    “{hook.hookText}”
                  </p>
                  <p className="text-xs text-zinc-400 mt-1.5">{hook.whyItWorks}</p>
                </button>
              );
            })}

            {/* Write My Own Hook option */}
            <div
              className={`p-3.5 rounded-lg border transition-colors ${
                selectedHookId === 'custom'
                  ? 'bg-[#1E2128] border-amber-400'
                  : 'bg-[#0E0F12]/70 border-white/8'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectHookId('custom')}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer mb-2"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                  <PenLine className="w-3.5 h-3.5 text-amber-400" />
                  Write My Own Hook
                </span>
                {selectedHookId === 'custom' && <Check className="w-4 h-4 text-amber-400" />}
              </button>
              <textarea
                rows={2}
                value={customHook}
                onFocus={() => onSelectHookId('custom')}
                onChange={(e) => {
                  onSelectHookId('custom');
                  onChangeCustomHook(e.target.value);
                }}
                placeholder="Write your own opening hook line here..."
                className="w-full bg-[#0E0F12] border border-white/10 rounded-md px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onBuildFinalScript}
            disabled={isLoadingScript || (selectedHookId === 'custom' && !customHook.trim())}
            className="w-full py-3 px-4 rounded-lg bg-amber-400 text-[#0E0F12] text-sm font-semibold hover:bg-amber-300 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {isLoadingScript ? 'Writing Script & Production Deck...' : 'Build Full Script & Production Deck'}
          </button>
        </div>
      )}
    </div>
  );
}
