import type { AiModelChoice, ProviderAvailability } from '../types/studio';

interface ModelSelectorProps {
  label: string;
  helperText?: string;
  provider: AiModelChoice;
  onChangeProvider: (provider: AiModelChoice) => void;
  customModel: string;
  onChangeCustomModel: (model: string) => void;
  providerAvailability: ProviderAvailability;
  compact?: boolean;
}

const OPENROUTER_QUICK_MODELS = [
  { label: 'Llama 3.3 70B Free', slug: 'meta-llama/llama-3.3-70b-instruct:free' },
  { label: 'DeepSeek R1', slug: 'deepseek/deepseek-r1' },
  { label: 'Perplexity Sonar', slug: 'perplexity/sonar' },
  { label: 'Claude 3.5 Haiku', slug: 'anthropic/claude-3.5-haiku' },
  { label: 'GPT-4o Mini', slug: 'openai/gpt-4o-mini' },
];

export function ModelSelector({
  label,
  helperText,
  provider,
  onChangeProvider,
  customModel,
  onChangeCustomModel,
  providerAvailability,
  compact = false,
}: ModelSelectorProps) {
  return (
    <div className={compact ? 'space-y-2' : 'flex flex-wrap items-end gap-3'}>
      <label className={`space-y-1 ${compact ? 'block' : 'flex-1 min-w-[240px]'}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="block text-xs font-medium text-zinc-300">{label}</span>
          {helperText && <span className="text-[11px] text-zinc-500">{helperText}</span>}
        </div>
        <select
          value={provider}
          onChange={(e) => onChangeProvider(e.target.value as AiModelChoice)}
          className="w-full min-h-[44px] bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-sm sm:text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70 cursor-pointer"
        >
          <option value="gemini-primary">
            Gemini Primary (Best writing &amp; hooks · Live Web Search)
            {providerAvailability.hasGemini ? '' : ' — Needs GEMINI_API_KEY'}
          </option>
          <option value="gemini-lite">
            Gemini Flash Lite (Fast &amp; low token cost · Live Web Search)
            {providerAvailability.hasGemini ? '' : ' — Needs GEMINI_API_KEY'}
          </option>
          <option value="openrouter-deepseek">
            OpenRouter · Free Pool (Llama 3.3 / DeepSeek :free)
            {providerAvailability.hasOpenRouter ? '' : ' — Needs OPENROUTER_API_KEY'}
          </option>
          <option value="openrouter-custom">
            OpenRouter · Custom Model ID (Any OpenRouter model)
            {providerAvailability.hasOpenRouter ? '' : ' — Needs OPENROUTER_API_KEY'}
          </option>
          <option value="openai-gpt4o">
            OpenAI · GPT-4o Mini
            {providerAvailability.hasOpenAI ? ' (Active)' : ' — Needs OPENAI_API_KEY'}
          </option>
          <option value="anthropic-claude">
            Anthropic · Claude Sonnet
            {providerAvailability.hasAnthropic ? ' (Active)' : ' — Needs ANTHROPIC_API_KEY'}
          </option>
          <option value="groq-llama">
            Groq · Llama 3.3 70B (Ultra-fast free tier)
            {providerAvailability.hasGroq ? ' (Active)' : ' — Needs GROQ_API_KEY'}
          </option>
          <option value="cerebras-llama">
            Cerebras · Llama 3.3 70B (Fast free tier)
            {providerAvailability.hasCerebras ? ' (Active)' : ' — Needs CEREBRAS_API_KEY'}
          </option>
          <option value="mistral-small">
            Mistral · Small Latest (Free tier)
            {providerAvailability.hasMistral ? ' (Active)' : ' — Needs MISTRAL_API_KEY'}
          </option>
          <option value="sambanova-llama">
            SambaNova · Llama 3.3 70B (Fast free tier)
            {providerAvailability.hasSambaNova ? ' (Active)' : ' — Needs SAMBANOVA_API_KEY'}
          </option>
          <option value="huggingface-llama">
            Hugging Face · Llama 3.3 70B (Free Router)
            {providerAvailability.hasHuggingFace ? ' (Active)' : ' — Needs HF_TOKEN'}
          </option>
        </select>
      </label>

      {provider === 'openrouter-custom' && (
        <div className={`space-y-1.5 ${compact ? 'block' : 'flex-1 min-w-[240px]'}`}>
          <label className="block space-y-1">
            <span className="block text-xs font-medium text-zinc-300">OpenRouter Model Slug</span>
            <input
              type="text"
              value={customModel}
              onChange={(e) => onChangeCustomModel(e.target.value)}
              placeholder="e.g. meta-llama/llama-3.3-70b-instruct:free"
              className="w-full min-h-[44px] font-mono bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-sm sm:text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
            />
          </label>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-zinc-500">Presets:</span>
            {OPENROUTER_QUICK_MODELS.map((preset) => (
              <button
                key={preset.slug}
                type="button"
                onClick={() => onChangeCustomModel(preset.slug)}
                className={`px-2.5 py-1.5 min-h-[34px] rounded border transition-colors cursor-pointer ${
                  customModel.trim() === preset.slug
                    ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                    : 'bg-[#0E0F12] border-white/10 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
