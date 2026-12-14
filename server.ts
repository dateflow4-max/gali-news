import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { GenerateContentResponse, Schema } from '@google/genai';
import type { Request, Response } from 'express';
import { CREATOR_VOICE_EXAMPLES, SCOUT_METHODOLOGY_PROMPT } from './src/server/prompts.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const LITE_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

function getTodayContext() {
  const now = new Date();
  const isoDate = now.toISOString().slice(0, 10);
  const readable = now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  return {
    isoDate,
    readable,
    year: now.getFullYear(),
    directive: `TODAY'S REAL DATE IS ${readable} (${isoDate}). Always search for and prioritize the LATEST ${now.getFullYear()} news and developments matching the user's story. NEVER substitute older 2024 or 2025 incidents when the story refers to current ${now.getFullYear()} events.`,
  };
}

function getAiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ExtractedSource {
  title: string;
  url: string;
}

interface RawScriptBeat {
  timeRange: string;
  text: string;
  cue?: 'PAUSE' | 'FAST JUMP' | 'CUT' | 'NONE';
  brollCue?: string;
}

interface BrainMemoryInput {
  category: string;
  title: string;
  insight: string;
  exampleSnippet: string;
}

function formatBrainPromptBlock(memories?: BrainMemoryInput[]): string {
  if (!memories || memories.length === 0) return '';
  const top = memories.slice(0, 10);
  return `\nCREATOR BRAIN LEARNED INSTINCTS (apply these naturally in your voice & structure):\n${top
    .map(
      (m, i) =>
        `${i + 1}. [${m.category}] ${m.title}: ${m.insight} (Example cadence: "${m.exampleSnippet}")`
    )
    .join('\n')}\n`;
}

function buildQuickFootageLinks(query: string): Array<{ platform: string; url: string }> {
  const q = encodeURIComponent(query.trim());
  return [
    { platform: 'YouTube', url: `https://www.youtube.com/results?search_query=${q}` },
    { platform: 'X', url: `https://x.com/search?q=${q}&f=live` },
    { platform: 'TikTok', url: `https://www.tiktok.com/search?q=${q}` },
    { platform: 'Instagram', url: `https://www.instagram.com/explore/search/keyword/?q=${q}` },
  ];
}

function extractGroundingSources(response: unknown): ExtractedSource[] {
  const res = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  };
  const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: ExtractedSource[] = [];

  for (const chunk of chunks) {
    const uri = chunk.web?.uri?.trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    let fallbackTitle = uri;
    try {
      fallbackTitle = new URL(uri).hostname;
    } catch {
      // Keep uri if invalid URL
    }
    sources.push({
      title: chunk.web?.title?.trim() || fallbackTitle,
      url: uri,
    });
  }
  return sources;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('exceeded your current quota') ||
    msg.includes('503')
  );
}

function isHardQuotaError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('exceeded your current quota') ||
    msg.includes('perday') ||
    msg.includes('generaterequestsperday')
  );
}

async function callOpenRouterFallback(params: {
  contents: string;
  systemInstruction?: string;
  responseSchema?: Schema;
  model?: string;
  useSearch?: boolean;
}): Promise<{ response: GenerateContentResponse; searchUsed: boolean }> {
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  if (!openRouterKey) {
    throw new Error('OPENROUTER_API_KEY is not configured in Settings > Secrets.');
  }

  const messages: Array<{ role: string; content: string }> = [];
  if (params.systemInstruction) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  let userContent = params.contents;
  if (params.responseSchema) {
    userContent += `\n\nReturn ONLY a single valid JSON object matching this schema:\n${JSON.stringify(params.responseSchema, null, 2)}`;
  }
  messages.push({ role: 'user', content: userContent });

  const chosenModel = params.model?.trim() || 'deepseek/deepseek-chat';
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${openRouterKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': process.env.APP_URL || 'https://ais-dev.run.app',
      'X-Title': 'Gali News Studio',
    },
    body: JSON.stringify({
      model: chosenModel,
      messages,
      ...(params.useSearch ? { plugins: [{ id: 'web', max_results: 6 }] } : {}),
      ...(params.responseSchema ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenRouter error (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string;
        annotations?: Array<{
          type?: string;
          url_citation?: { url?: string; title?: string };
        }>;
      };
    }>;
  };
  const choiceMsg = json.choices?.[0]?.message;
  const text = choiceMsg?.content || '{}';
  const groundingChunks = (choiceMsg?.annotations || [])
    .filter((a) => a.type === 'url_citation' && a.url_citation?.url)
    .map((a) => ({
      web: {
        uri: a.url_citation?.url,
        title: a.url_citation?.title || a.url_citation?.url,
      },
    }));

  return {
    response: {
      text,
      candidates: [
        {
          content: { parts: [{ text }] },
          groundingMetadata: groundingChunks.length > 0 ? { groundingChunks } : undefined,
        },
      ],
    } as unknown as GenerateContentResponse,
    searchUsed: Boolean(params.useSearch),
  };
}

async function generateBrainJson<T>(params: {
  aiProvider?: string;
  customModel?: string;
  prompt: string;
  schema: Schema;
  systemInstruction: string;
  useLiveTools?: boolean;
  useUrlContext?: boolean;
}): Promise<T> {
  const provider = params.aiProvider || 'gemini-lite';
  if (provider === 'openrouter-deepseek' || provider === 'openrouter-custom') {
    const modelSlug =
      provider === 'openrouter-custom' && params.customModel?.trim()
        ? params.customModel.trim()
        : 'deepseek/deepseek-chat';
    const { response } = await callOpenRouterFallback({
      contents: params.prompt,
      systemInstruction: params.systemInstruction,
      responseSchema: params.schema,
      model: modelSlug,
    });
    const parsed = parseJsonFromText<T>(response.text ?? '{}');
    if (parsed) return parsed;
    throw new Error(`OpenRouter (${modelSlug}) returned invalid JSON.`);
  }

  const ai = getAiClient();
  const preferredModel = provider === 'gemini-primary' ? PRIMARY_MODEL : LITE_FALLBACK_MODEL;
  if (params.useLiveTools) {
    const grounded = await generateGroundedJsonSingleCall<T>(
      ai,
      params.prompt,
      params.schema,
      params.systemInstruction,
      true,
      Boolean(params.useUrlContext),
      preferredModel
    );
    return grounded.data;
  }
  return await generateStructuredJson<T>(
    ai,
    params.prompt,
    params.schema,
    params.systemInstruction,
    preferredModel
  );
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: {
    model?: string;
    contents: string;
    systemInstruction?: string;
    useSearch?: boolean;
    useUrlContext?: boolean;
    allowSearchFallback?: boolean;
    responseSchema?: Schema;
    thinkingLevel?: ThinkingLevel;
  }
): Promise<{ response: GenerateContentResponse; searchUsed: boolean }> {
  const startModel = params.model || PRIMARY_MODEL;
  const attempts: Array<{
    model: string;
    delayMs: number;
    useSearch: boolean;
    useUrlContext: boolean;
  }> = [
    {
      model: startModel,
      delayMs: 0,
      useSearch: Boolean(params.useSearch),
      useUrlContext: Boolean(params.useUrlContext),
    },
    {
      model: LITE_FALLBACK_MODEL,
      delayMs: 1600,
      useSearch: Boolean(params.useSearch),
      useUrlContext: Boolean(params.useUrlContext),
    },
  ];

  if (params.useSearch && params.allowSearchFallback) {
    attempts.push({
      model: LITE_FALLBACK_MODEL,
      delayMs: 1200,
      useSearch: false,
      useUrlContext: false,
    });
  } else if (startModel !== LITE_FALLBACK_MODEL) {
    attempts.push({
      model: startModel,
      delayMs: 2200,
      useSearch: Boolean(params.useSearch),
      useUrlContext: Boolean(params.useUrlContext),
    });
  }

  let lastError: unknown;

  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }

    try {
      const isGemini4 = attempt.model.startsWith('gemini-4');
      const config: Record<string, unknown> = {};

      if (params.systemInstruction) {
        config.systemInstruction = params.systemInstruction;
      }

      const tools: Array<Record<string, unknown>> = [];
      if (attempt.useSearch) tools.push({ googleSearch: {} });
      if (attempt.useUrlContext) tools.push({ urlContext: {} });

      if (tools.length > 0) {
        config.tools = tools;
      } else if (params.responseSchema) {
        config.responseMimeType = 'application/json';
        config.responseSchema = params.responseSchema;
      }

      if (isGemini4) {
        config.thinkingConfig = {
          thinkingLevel: params.thinkingLevel ?? ThinkingLevel.LOW,
        };
      }

      const response = await ai.models.generateContent({
        model: attempt.model,
        contents:
          attempt.useSearch || !params.useSearch
            ? params.contents
            : `${params.contents}\n\nIMPORTANT: Live web search quota was temporarily unavailable. Stick STRICTLY to the dates, entities, and facts inside the user's input — NEVER invent older 2024/2025 events or guess unverified dates.`,
        config,
      });
      return { response, searchUsed: attempt.useSearch };
    } catch (err) {
      lastError = err;
      if (isHardQuotaError(err) || !isRateLimitError(err)) {
        // If hard quota or non-rate-limit error, try OpenRouter fallback if available before throwing
        break;
      }
    }
  }

  if (process.env.OPENROUTER_API_KEY) {
    try {
      console.log('Gemini quota/rate limit reached. Automatically falling back to OpenRouter...');
      return await callOpenRouterFallback({
        contents: params.contents,
        systemInstruction: params.systemInstruction,
        responseSchema: params.responseSchema,
        useSearch: Boolean(params.useSearch),
      });
    } catch (openRouterErr) {
      console.error('OpenRouter fallback failed:', openRouterErr);
    }
  }

  throw lastError;
}

function parseJsonFromText<T>(rawText: string): T | null {
  const trimmed = rawText.trim();
  const candidates: string[] = [trimmed];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    candidates.push(fenceMatch[1].trim());
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function generateGroundedJsonSingleCall<T>(
  ai: GoogleGenAI,
  prompt: string,
  fallbackSchema: Schema,
  systemInstruction?: string,
  allowSearchFallback = true,
  useUrlContext = false,
  preferredModel?: string,
  thinkingLevel: ThinkingLevel = ThinkingLevel.LOW
): Promise<{ data: T; sources: ExtractedSource[]; searchUsed: boolean }> {
  const { response, searchUsed } = await generateWithRetry(ai, {
    model: preferredModel,
    contents: `${prompt}

OUTPUT FORMAT REQUIREMENT:
Return ONLY a single valid JSON object matching the requested fields. Do NOT output markdown prose before or after the JSON.`,
    systemInstruction,
    useSearch: true,
    useUrlContext,
    allowSearchFallback,
    responseSchema: fallbackSchema,
    thinkingLevel,
  });

  const sources = extractGroundingSources(response);
  const rawText = response.text ?? '';
  const parsed = parseJsonFromText<T>(rawText);

  if (parsed) {
    return { data: parsed, sources, searchUsed };
  }

  const repair = await generateWithRetry(ai, {
    model: LITE_FALLBACK_MODEL,
    contents: `Convert this research output into clean JSON matching the schema:\n\n${rawText}`,
    responseSchema: fallbackSchema,
  });

  const repairedJson = JSON.parse((repair.response.text ?? '{}').trim()) as T;
  return { data: repairedJson, sources, searchUsed };
}

async function generateStructuredJson<T>(
  ai: GoogleGenAI,
  prompt: string,
  responseSchema: Schema,
  systemInstruction?: string,
  preferredModel?: string,
  thinkingLevel: ThinkingLevel = ThinkingLevel.LOW
): Promise<T> {
  const { response } = await generateWithRetry(ai, {
    model: preferredModel,
    contents: prompt,
    systemInstruction,
    responseSchema,
    thinkingLevel,
  });
  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw) as T;
}

function buildLinesFromBeats(beats: RawScriptBeat[], fallbackLines?: string[]): string[] {
  if (beats && beats.length > 0) {
    return beats.map((b) => b.text.replace(/\*\*/g, '').trim()).filter(Boolean);
  }
  return (fallbackLines || []).map((l) => l.replace(/\*\*/g, '').trim()).filter(Boolean);
}

async function fetchPublicOembedMetadata(url: string): Promise<{
  url: string;
  title?: string;
  author?: string;
  platform: string;
}> {
  const lower = url.toLowerCase();
  try {
    if (lower.includes('tiktok.com')) {
      const res = await fetch(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (res.ok) {
        const json = (await res.json()) as { title?: string; author_name?: string };
        return {
          url,
          platform: 'TikTok',
          title: json.title,
          author: json.author_name,
        };
      }
      return { url, platform: 'TikTok' };
    }
    if (lower.includes('youtube.com') || lower.includes('youtu.be')) {
      const res = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (res.ok) {
        const json = (await res.json()) as { title?: string; author_name?: string };
        return {
          url,
          platform: 'YouTube',
          title: json.title,
          author: json.author_name,
        };
      }
      return { url, platform: 'YouTube' };
    }
  } catch {
    // Ignore oEmbed timeout/network errors and rely on Gemini search/urlContext
  }
  return { url, platform: lower.includes('instagram.com') ? 'Instagram' : 'Web' };
}

function formatErrorMessage(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : 'Unexpected server error';
  let message = rawMessage;
  try {
    const parsed = JSON.parse(rawMessage) as { error?: { message?: string } };
    if (parsed?.error?.message) {
      message = parsed.error.message;
    }
  } catch {
    // Keep raw message if not JSON
  }

  const combined = `${rawMessage} ${message}`.toLowerCase();

  if (message.includes('GEMINI_API_KEY')) {
    return { status: 500, message };
  }
  if (combined.includes('403') || combined.includes('permission_denied')) {
    return {
      status: 403,
      message: 'Gemini API permission denied. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (
    combined.includes('429') ||
    combined.includes('resource_exhausted') ||
    combined.includes('exceeded your current quota') ||
    combined.includes('rate-limits')
  ) {
    return {
      status: 429,
      message:
        'Gemini API quota or rate limit reached right now. Wait 20-30 seconds and retry, or attach a billing-enabled API key in Settings > Secrets.',
    };
  }
  return { status: 500, message };
}

type VerificationVerdict = 'verified' | 'mixed' | 'false-or-satire' | 'outdated' | 'unverified';

interface ServerVerificationReport {
  verdict: VerificationVerdict;
  confidenceLabel: string;
  publishedDate: string;
  isRecentNews: boolean;
  summary: string;
  realFactsCorrection?: string;
  checkedAt: string;
  searchUsed: boolean;
  sources: ExtractedSource[];
}

async function verifyStoryWithLiveSearch(
  ai: GoogleGenAI,
  storyText: string,
  options?: { allowNonNews?: boolean }
): Promise<ServerVerificationReport> {
  const today = getTodayContext();
  const schema: Schema = {
    type: Type.OBJECT,
    properties: {
      verdict: { type: Type.STRING },
      confidenceLabel: { type: Type.STRING },
      publishedDate: { type: Type.STRING },
      isRecentNews: { type: Type.BOOLEAN },
      summary: { type: Type.STRING },
      realFactsCorrection: { type: Type.STRING },
    },
    required: [
      'verdict',
      'confidenceLabel',
      'publishedDate',
      'isRecentNews',
      'summary',
      'realFactsCorrection',
    ],
  };

  const { data, sources, searchUsed } = await generateGroundedJsonSingleCall<{
    verdict: string;
    confidenceLabel: string;
    publishedDate: string;
    isRecentNews: boolean;
    summary: string;
    realFactsCorrection?: string;
  }>(
    ai,
    `${today.directive}

You are a ruthless investigative fact-checker verifying a story or viral headline BEFORE a video creator films it.
Use live Google Search right now to check authoritative news reporting (Reuters, AP, BBC, AFP, ESPN, official club/company/government statements, Snopes/AFP Fact Check, or credible local outlets).

CLAIM / STORY TO VERIFY:
${storyText}

CHECKLIST:
1. TRUTH vs FABRICATION / SATIRE:
   - Check if this claim is confirmed by credible primary news outlets OR if it is a fabricated clickbait rumor, satire/parody account joke, AI-invented hoax, or misattributed quote (e.g. viral fake athlete contracts, fake arrests, fake quotes).
   - If NO credible outlet reports the central claim, OR if fact-checkers/reputable outlets contradict it, classify verdict as "false-or-satire" (if clearly fabricated/satirical/debunked) or "unverified" (if zero credible corroboration exists).
2. FRESHNESS & DATE CHECK:
   - Find the exact real date this event/reporting occurred ("publishedDate", e.g., "December 11, 2026" or "March 2024").
   - Set "isRecentNews": true ONLY if the main news event happened within the last 14–21 days relative to ${today.isoDate}.
   - ${
     options?.allowNonNews
       ? 'Note: If this is explicitly a timeless/historical Crazy But True or Deep-Dive story (not claiming to be breaking news today) and is 100% factually true, set verdict to "verified".'
       : 'If the story is factually real, NOT framed as history, and is older than ~30 days (e.g., 2023, 2024, 2025, or earlier in 2026), set verdict to "outdated" and state clearly when it actually happened.'
   }
3. REAL FACTS CORRECTION:
   - If verdict is "false-or-satire", "mixed", or "outdated", write concrete verified reality in "realFactsCorrection" (for example, the actual contract details, actual date, or actual outcome reported by credible outlets).

Allowed verdict values: "verified" | "mixed" | "false-or-satire" | "outdated" | "unverified"

Return ONLY valid JSON:
{
  "verdict": "verified | mixed | false-or-satire | outdated | unverified",
  "confidenceLabel": "Short 3-6 word badge like 'Verified Recent News' or 'Debunked Satire / Hoax' or 'Old News (2024)'",
  "publishedDate": "Exact date or 'Evergreen True Story' or 'Unverified'",
  "isRecentNews": true,
  "summary": "1-2 clear sentences explaining what live Google Search confirmed or debunked.",
  "realFactsCorrection": "If false, misleading, or old, state the actual verified facts here; otherwise empty string."
}`,
    schema,
    `You are a skeptical newsroom fact-checker. NEVER validate an unverified viral rumor. Today is ${today.readable} (${today.isoDate}). Output JSON only.`,
    false,
    false,
    undefined,
    ThinkingLevel.MEDIUM
  );

  const normalizedVerdict: VerificationVerdict = (
    ['verified', 'mixed', 'false-or-satire', 'outdated', 'unverified'].includes(data.verdict)
      ? data.verdict
      : 'unverified'
  ) as VerificationVerdict;

  return {
    verdict: normalizedVerdict,
    confidenceLabel: data.confidenceLabel || normalizedVerdict,
    publishedDate: data.publishedDate || 'Unknown',
    isRecentNews: Boolean(data.isRecentNews),
    summary: data.summary || '',
    realFactsCorrection: data.realFactsCorrection?.trim() || '',
    checkedAt: today.readable,
    searchUsed,
    sources,
  };
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// 0. Live Google Search Fact-Check & Freshness Audit
app.post('/api/verify-story', async (req: Request, res: Response) => {
  try {
    const { storyInput, allowNonNews } = req.body as {
      storyInput?: string;
      allowNonNews?: boolean;
    };
    if (!storyInput?.trim()) {
      res.status(400).json({ error: 'Enter a headline, claim, or story first to verify it.' });
      return;
    }
    const ai = getAiClient();
    const verification = await verifyStoryWithLiveSearch(ai, storyInput.trim(), {
      allowNonNews: Boolean(allowNonNews),
    });
    res.json(verification);
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 1. Live Web Research Briefing + Fact-Check Gate + 5 Tailored Creator Questions
app.post('/api/research-briefing', async (req: Request, res: Response) => {
  try {
    const { storyInput, mode, audience } = req.body as {
      storyInput?: string;
      mode?: string;
      audience?: string;
    };

    if (!storyInput?.trim()) {
      res.status(400).json({ error: 'Please enter a story, headline, or notes first.' });
      return;
    }

    const ai = getAiClient();
    const today = getTodayContext();
    const schema: Schema = {
      type: Type.OBJECT,
      properties: {
        headline: { type: Type.STRING },
        summary: { type: Type.STRING },
        keyFacts: { type: Type.ARRAY, items: { type: Type.STRING } },
        onlineReactions: { type: Type.ARRAY, items: { type: Type.STRING } },
        suggestedAngles: { type: Type.ARRAY, items: { type: Type.STRING } },
        verification: {
          type: Type.OBJECT,
          properties: {
            verdict: { type: Type.STRING },
            confidenceLabel: { type: Type.STRING },
            publishedDate: { type: Type.STRING },
            isRecentNews: { type: Type.BOOLEAN },
            summary: { type: Type.STRING },
            realFactsCorrection: { type: Type.STRING },
          },
          required: [
            'verdict',
            'confidenceLabel',
            'publishedDate',
            'isRecentNews',
            'summary',
            'realFactsCorrection',
          ],
        },
        interviewQuestions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              question: { type: Type.STRING },
              placeholder: { type: Type.STRING },
            },
            required: ['id', 'question', 'placeholder'],
          },
        },
      },
      required: [
        'headline',
        'summary',
        'keyFacts',
        'onlineReactions',
        'suggestedAngles',
        'verification',
        'interviewQuestions',
      ],
    };

    const { data, sources, searchUsed } = await generateGroundedJsonSingleCall<{
      headline: string;
      summary: string;
      keyFacts: string[];
      onlineReactions: string[];
      suggestedAngles: string[];
      verification: {
        verdict: string;
        confidenceLabel: string;
        publishedDate: string;
        isRecentNews: boolean;
        summary: string;
        realFactsCorrection?: string;
      };
      interviewQuestions: Array<{ id: string; question: string; placeholder: string }>;
    }>(
      ai,
      `${today.directive}

Use live Google Search to BOTH fact-check and research this topic for a short-form TikTok creator, then return a single JSON object.

ANTI-FABRICATION & FRESHNESS RULE (CRITICAL):
1. FIRST verify via live Google Search whether the central claim in Topic/Input is ACTUALLY TRUE in credible reporting (Reuters, AP, BBC, ESPN, Daily Monitor, official announcements) OR if it is a fabricated/satirical viral rumor, parody meme, clickbait hoax, or OLD/outdated story!
2. If the headline is FALSE / SATIRICAL / FABRICATED (for example, fake sports contract terms or fake viral arrests):
   - NEVER play along or summarize the fake claim as true!
   - Set verification.verdict = "false-or-satire", explain clearly in verification.summary why it is false/satirical, put the ACTUAL verified truth in verification.realFactsCorrection, and make summary, keyFacts, and suggestedAngles focus on DEBUNKING the rumor and telling the real facts!
3. If the story is real news from an OLDER date (more than ~30 days ago, e.g., 2023/2024/2025) and not breaking today:
   - Set verification.verdict = "outdated" (unless the requested mode is Story Discovery / Crazy But True non-news deep dive), set verification.isRecentNews = false, and give the EXACT date in verification.publishedDate.

Topic/Input: ${storyInput}
Target Audience Context: ${audience || 'Global'}
Requested Mode: ${mode || 'Smart Mode'}

JSON Schema to return:
{
  "headline": "concise working title (if debunked, clearly frame as Fact-Check/Debunk or Real Story)",
  "summary": "crisp factual summary with verified dates, names, numbers, and full consequence chain",
  "keyFacts": ["5 to 6 verified specific facts from real reporting"],
  "onlineReactions": ["4 to 5 real talking points or reactions people are having online"],
  "suggestedAngles": ["4 distinct angles (include a Myth-Bust / Debunk angle if questionable)"],
  "verification": {
    "verdict": "verified | mixed | false-or-satire | outdated | unverified",
    "confidenceLabel": "Short 3-6 word badge",
    "publishedDate": "Exact date of the event/reporting",
    "isRecentNews": true,
    "summary": "1-2 sentences stating what credible Google Search sources confirm or debunk.",
    "realFactsCorrection": "If false, misleading, or old, state the verified truth here; otherwise empty string."
  },
  "interviewQuestions": [
    { "id": "q1", "question": "Specific Q1 asking their gut take on the main twist", "placeholder": "Short hint..." },
    { "id": "q2", "question": "Specific Q2 asking which framing or angle hits hardest", "placeholder": "Short hint..." },
    { "id": "q3", "question": "Specific Q3 asking which concrete number or fact to highlight", "placeholder": "Short hint..." },
    { "id": "q4", "question": "Specific Q4 asking about audience relevance", "placeholder": "Short hint..." },
    { "id": "q5", "question": "Specific Q5 asking how they want the closer/punchline to land", "placeholder": "Short hint..." }
  ]
}`,
      schema,
      `You are a skeptical, investigative newsroom producer & fact-checker briefing a TikTok creator. ${today.directive} NEVER validate fabricated rumors or misreport old stories as breaking today. Output valid JSON only.`,
      false,
      false,
      undefined,
      ThinkingLevel.MEDIUM
    );

    const rawV = data.verification;
    const normalizedVerdict: VerificationVerdict = (
      rawV && ['verified', 'mixed', 'false-or-satire', 'outdated', 'unverified'].includes(rawV.verdict)
        ? rawV.verdict
        : searchUsed
          ? 'unverified'
          : 'unverified'
    ) as VerificationVerdict;

    const verificationReport: ServerVerificationReport = {
      verdict: normalizedVerdict,
      confidenceLabel: rawV?.confidenceLabel || normalizedVerdict,
      publishedDate: rawV?.publishedDate || 'Unknown',
      isRecentNews: Boolean(rawV?.isRecentNews),
      summary: rawV?.summary || '',
      realFactsCorrection: rawV?.realFactsCorrection?.trim() || '',
      checkedAt: today.readable,
      searchUsed,
      sources,
    };

    res.json({
      headline: data.headline,
      summary: data.summary,
      keyFacts: data.keyFacts || [],
      onlineReactions: data.onlineReactions || [],
      suggestedAngles: data.suggestedAngles || [],
      interviewQuestions: (data.interviewQuestions || []).slice(0, 5),
      sources,
      searchUsed,
      researchedAt: today.readable,
      verification: verificationReport,
    });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 2. Generate 5 Distinct Viral Hooks
app.post('/api/generate-hooks', async (req: Request, res: Response) => {
  try {
    const { storyInput, briefing, answers, audience, mode, vibe, brainMemories } = req.body as {
      storyInput?: string;
      briefing?: unknown;
      answers?: Array<{ question: string; answer: string }>;
      audience?: string;
      mode?: string;
      vibe?: string | string[];
      brainMemories?: BrainMemoryInput[];
    };

    if (!storyInput?.trim()) {
      res.status(400).json({ error: 'Story input is required to generate hooks.' });
      return;
    }

    const ai = getAiClient();
    const today = getTodayContext();
    const schema: Schema = {
      type: Type.OBJECT,
      properties: {
        hooks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              styleLabel: { type: Type.STRING },
              hookText: { type: Type.STRING },
              whyItWorks: { type: Type.STRING },
            },
            required: ['id', 'styleLabel', 'hookText', 'whyItWorks'],
          },
        },
      },
      required: ['hooks'],
    };

    const result = await generateStructuredJson<{
      hooks: Array<{ id: string; styleLabel: string; hookText: string; whyItWorks: string }>;
    }>(
      ai,
      `${today.directive}
Write 5 genuinely scroll-stopping TikTok spoken opening hooks for this story — the exact first line the creator says into the camera in the first 2 to 5 seconds.

Story Input: ${storyInput}
Mode Guidance: ${mode || 'Smart Mode'}
Vibe Guidance: ${Array.isArray(vibe) ? vibe.join(' + ') : (vibe || 'Investigative')}
Target Audience: ${audience || 'Global'}

Research Briefing:
${JSON.stringify(briefing || {})}

Creator's 5 Interview Answers (bake their real opinion and focus straight into the hooks):
${JSON.stringify(answers || [])}
${formatBrainPromptBlock(brainMemories)}
HOW GREAT CREATOR HOOKS WORK:
- SHORT & SPOKEN: 8 to 19 words max (one punchy spoken breath, 2–5 seconds). If it sounds like an essay or news article headline, rewrite it.
- MATCH THE STORY GRAVITY: On fun/absurd/tech/corporate drama, casual disbelief or blunt callouts ("No, you're not X — they built it wrong" / "Bro, [X] literally just...") kill. On serious tragedies/deaths, drop slang/memes and use stunned, grounded disbelief ("Wait — [Company] actually put real footage of...").
- GIVE 5 GENUINELY DIFFERENT ANGLES (never repeat the same sentence starter across the 5):
  1. Direct Reality Bomb — lead bluntly with the wildest verified action or twist in plain spoken English.
  2. You / Group Callout — speak straight to the viewer or a specific group ("If you [habit]..." / "No, you're not crazy..." / "Warning [group] look away now...").
  3. Everyday Object / Extreme Consequence — pair one concrete detail with the insane final fallout ("This woman is facing the death penalty because of what's inside these shampoo bottles.").
  4. Myth-Bust / Wait-A-Second Flip — challenge what everyone assumed or saw online.
  5. Stakes / Scale Punch — translate the biggest number or real-world impact into one visceral line.

BANNED HOOK PHRASES:
- NEVER write poetic fluff like "hundreds of millions of dollars and an army of artists", "In a shocking turn of events", "Here is what you need to know", "This changes everything", "Let's talk about", or "Think about a [unrelated country] family".
- Do NOT write two long clunky sentences when one sharp line hits twice as hard.`,
      schema,
      CREATOR_VOICE_EXAMPLES,
      undefined,
      ThinkingLevel.MEDIUM
    );

    res.json({ hooks: (result.hooks || []).slice(0, 5) });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 3. Full Script & Production Deck Generation (with rich multi-platform footage & B-roll links)
app.post('/api/generate-script', async (req: Request, res: Response) => {
  try {
    const {
      storyInput,
      mode,
      vibe,
      durationSeconds,
      autoDuration,
      audience,
      formatStyle,
      selectedHook,
      customHook,
      selectedAngle,
      briefing,
      answers,
      brainMemories,
    } = req.body as {
      storyInput?: string;
      mode?: string | string[];
      vibe?: string | string[];
      durationSeconds?: number;
      autoDuration?: boolean;
      audience?: string;
      formatStyle?: string;
      selectedHook?: string;
      customHook?: string;
      selectedAngle?: string;
      briefing?: {
        sources?: ExtractedSource[];
        searchUsed?: boolean;
        verification?: ServerVerificationReport;
        [key: string]: unknown;
      } | null;
      answers?: Array<{ question: string; answer: string }>;
      brainMemories?: BrainMemoryInput[];
    };

    if (!storyInput?.trim()) {
      res.status(400).json({ error: 'Please provide a story, headline, or script notes.' });
      return;
    }

    const ai = getAiClient();
    const today = getTodayContext();
    const isAutoDuration = Boolean(autoDuration);
    const targetSeconds = Math.max(15, Math.min(180, Number(durationSeconds) || 60));
    const targetWords = Math.round(targetSeconds * 2.5);
    const modeString = Array.isArray(mode) ? mode.join(' + ') : (mode || 'Smart Mode');
    const chosenHook = customHook?.trim() || selectedHook?.trim() || '';
    const isCaptionBreaks = formatStyle !== 'paragraphs';
    const allowNonNewsMode =
      modeString.toLowerCase().includes('story discovery') ||
      modeString.toLowerCase().includes('world gone wild');

    let activeVerification: ServerVerificationReport | undefined = briefing?.verification;
    let groundingSources: ExtractedSource[] = briefing?.sources ?? [];
    let searchUsed = Boolean(briefing?.searchUsed);

    if (!activeVerification) {
      activeVerification = await verifyStoryWithLiveSearch(ai, storyInput.trim(), {
        allowNonNews: allowNonNewsMode,
      });
      searchUsed = activeVerification.searchUsed || searchUsed;
      if (activeVerification.sources.length > 0) {
        groundingSources = activeVerification.sources;
      }
    }

    const factCheckGuardrail =
      activeVerification.verdict === 'false-or-satire'
        ? `\nCRITICAL FACT-CHECK OVERRIDE (DO NOT IGNORE): Live Google Search verified that the user's input claim is FALSE / SATIRICAL / FABRICATED (${activeVerification.summary}). Real verified truth: ${activeVerification.realFactsCorrection || 'No credible evidence supports the rumor.'}. NEVER report the fabricated rumor as true! Write the script as a sharp MYTH-BUST / DEBUNK exposing why the viral claim is fake and explaining the real verified facts.\n`
        : activeVerification.verdict === 'outdated'
          ? `\nFRESHNESS GUARDRAIL: Live Google Search shows this story occurred on ${activeVerification.publishedDate} (NOT breaking today). State the real timeframe accurately instead of pretending it just happened today.\n`
          : activeVerification.verdict === 'unverified' || activeVerification.verdict === 'mixed'
            ? `\nVERIFICATION CAUTION: ${activeVerification.summary}. ${activeVerification.realFactsCorrection ? `Verified context: ${activeVerification.realFactsCorrection}` : ''} Stick strictly to verified facts and attribute claims carefully.\n`
            : '';

    const schema: Schema = {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        resolvedMode: { type: Type.STRING },
        resolvedVibe: { type: Type.STRING },
        recommendedDurationSeconds: { type: Type.NUMBER },
        durationRationale: { type: Type.STRING },
        hook: { type: Type.STRING },
        scriptBeats: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              timeRange: { type: Type.STRING },
              text: { type: Type.STRING },
              cue: { type: Type.STRING },
              brollCue: { type: Type.STRING },
            },
            required: ['timeRange', 'text'],
          },
        },
        hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
        captions: { type: Type.ARRAY, items: { type: Type.STRING } },
        sources: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              outlet: { type: Type.STRING },
              url: { type: Type.STRING },
              handleOrTag: { type: Type.STRING },
              usageNote: { type: Type.STRING },
              platform: { type: Type.STRING },
            },
            required: ['title', 'outlet', 'url', 'handleOrTag', 'usageNote'],
          },
        },
        editingAssets: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              assetType: { type: Type.STRING },
              overlayLabel: { type: Type.STRING },
              searchQueryOrClip: { type: Type.STRING },
              timingCue: { type: Type.STRING },
            },
            required: ['assetType', 'overlayLabel', 'searchQueryOrClip', 'timingCue'],
          },
        },
      },
      required: [
        'title',
        'resolvedMode',
        'resolvedVibe',
        'recommendedDurationSeconds',
        'durationRationale',
        'hook',
        'scriptBeats',
        'hashtags',
        'captions',
        'sources',
        'editingAssets',
      ],
    };

    const scriptPrompt = `${today.directive}

Build a complete TikTok News Studio production deck for this story.

STORY INPUT:
${storyInput}
${factCheckGuardrail}
CONFIGURATION:
- Requested Mode(s): ${modeString} (blend these modes naturally if multiple are listed)
- Requested Vibe(s): ${Array.isArray(vibe) ? vibe.join(' + ') : (vibe || 'Investigative')}
- Target Duration: ${
      isAutoDuration
        ? 'AI AUTO-SIZED — Analyze all facts, consequence chains, creator answers, and selected modes/vibes, and choose the ideal video duration (between 25 and 150 seconds, ~2.5 spoken words per second) so the story hits hard with zero fluff and zero rushing.'
        : `${targetSeconds} seconds (~${targetWords} spoken words total — stay tightly near this word count!). Also evaluate what ideal length fits this story best and report it in recommendedDurationSeconds.`
    }
- Target Audience: ${audience || 'Global'} (${
      audience === 'Uganda'
        ? 'Focus directly on the Ugandan context and why Ugandan viewers care.'
        : audience === 'Both'
          ? 'Keep the framing relatable globally and in Uganda ONLY if the story actually touches Uganda or the creator explicitly asked for a Ugandan link in their answers — NEVER force a fake "Ugandan family" or awkward local comparison into a foreign story.'
          : 'Write for a sharp global TikTok audience. Never force unrelated regional comparisons.'
    })
- Selected Angle: ${selectedAngle || 'Strongest narrative angle'}
- Chosen Opening Hook: ${chosenHook || 'Write a short, blunt 2–5 second human creator hook (under 18 words, zero essay fluff)'}
- Beat Layout: ${
      isCaptionBreaks
        ? 'FAST TIKTOK CAPTION BEATS: Break scriptBeats into snappy 2-to-5 second beats (6–14 words each, NEVER 10+ second paragraphs in one beat!). Beat 1 (00:00-00:04) opens directly with the exact spoken hook (or splits a 2-part hook across Beat 1 and Beat 2) and flows straight into the next beat without repeating the hook. Wrap 3–7 word punchlines or key stats in **double asterisks**.'
        : 'CONCISE PARAGRAPH BEATS: Break scriptBeats into 4-7 crisp spoken paragraphs with timeRange markers. Beat 1 opens directly with the hook. Wrap 3–7 word punchlines or key stats in **double asterisks**.'
    }

VOICE & PACING DISCIPLINE:
- Write like a real creator talking straight to camera (Dylan Page / Rayan style): plain, sharp spoken English, natural connectors ("You see,", "But here's the crazy part,", "Not only did...", "Honestly,", "Still,"), concrete facts/quotes, and zero robotic transitions.
- NEVER write stiff editorial prose ("an army of artists", "establishing the fictional narrative", "sparked widespread debate", "amid growing backlash", "Three seconds is a lifetime").
- NEVER end with "Tell me in the comments" or "Let me know what you think below." End on a tight ironic line, a sharp unresolved question, or the real human/industry stake.
- If the story involves real deaths, victims, or tragedies, strip ALL slang/jokes/memes immediately — keep it serious, direct, and human without melodrama.

${briefing ? `VERIFIED RESEARCH BRIEFING:\n${JSON.stringify(briefing)}` : `LIVE VERIFICATION SUMMARY:\n${JSON.stringify(activeVerification)}\nUse live Google Search details and verified facts above; NEVER invent facts or fake URLs.`}

${answers && answers.length > 0 ? `CREATOR'S 5 VOICE/TEXT INTERVIEW ANSWERS (treat their perspective as the backbone of the script):\n${JSON.stringify(answers)}` : ''}
${formatBrainPromptBlock(brainMemories)}

Return a single JSON object with these exact keys:
{
  "title": "short working title",
  "resolvedMode": "mode(s) used",
  "resolvedVibe": "vibe(s) used",
  "recommendedDurationSeconds": 55,
  "durationRationale": "1 crisp sentence explaining why this duration suits the story's pacing and facts",
  "hook": "${chosenHook ? 'use the Chosen Opening Hook verbatim' : 'short, punchy 2-5 second creator hook'}",
  "scriptBeats": [
    {
      "timeRange": "00:00-00:04",
      "text": "Spoken line (6-14 words for Caption Lines) with optional **key phrase** highlighted in double asterisks",
      "cue": "NONE | PAUSE | FAST JUMP | CUT",
      "brollCue": "optional short visual cue like 'B-ROLL — headline screenshot of statement' or empty string"
    }
  ],
  "hashtags": ["EXACTLY 5 TikTok hashtags starting with #, mixing broad discovery and niche story tags for ${audience || 'Global'}"],
  "captions": ["EXACTLY 10 distinct TikTok post captions (hot takes, questions, curiosity gaps, contrast lines)"],
  "sources": [
    {
      "title": "article, YouTube video, X thread, or Instagram post title",
      "outlet": "outlet, YouTube channel, X account, or IG page name",
      "platform": "Article | YouTube | X | Instagram | TikTok",
      "url": "real verified https:// URL from research (or leave empty string if only handle is known — NEVER invent fake URLs)",
      "handleOrTag": "@handle or outlet tag",
      "usageNote": "exactly how to screenshot or clip this for News-Daddy-style top-of-screen proof"
    }
  ],
  "editingAssets": [
    {
      "assetType": "Headline Screenshot | X Post | Instagram Reel | YouTube Clip | Map Graphic | B-Roll",
      "overlayLabel": "what goes on top of screen",
      "searchQueryOrClip": "exact short search phrase (3-6 words) to find real footage or B-roll clips immediately",
      "timingCue": "00:00-00:06"
    }
  ]
}
Provide 7-10 rich sources (spanning Articles, YouTube videos, X posts, Instagram pages, and official statements) and 7-9 concrete editingAssets so the editor has abundant footage options.`;

    let generated: {
      title: string;
      resolvedMode: string;
      resolvedVibe: string;
      recommendedDurationSeconds?: number;
      durationRationale?: string;
      hook: string;
      scriptBeats: RawScriptBeat[];
      hashtags: string[];
      captions: string[];
      sources: Array<{
        title: string;
        outlet: string;
        url: string;
        handleOrTag: string;
        usageNote: string;
        platform?: string;
      }>;
      editingAssets: Array<{
        assetType: string;
        overlayLabel: string;
        searchQueryOrClip: string;
        timingCue: string;
      }>;
    };

    if (!briefing) {
      const grounded = await generateGroundedJsonSingleCall<typeof generated>(
        ai,
        scriptPrompt,
        schema,
        CREATOR_VOICE_EXAMPLES,
        false,
        false,
        undefined,
        ThinkingLevel.MEDIUM
      );
      generated = grounded.data;
      searchUsed = searchUsed || grounded.searchUsed;
      if (grounded.sources.length > 0) {
        const existingUrls = new Set(groundingSources.map((s) => s.url));
        for (const s of grounded.sources) {
          if (!existingUrls.has(s.url)) groundingSources.push(s);
        }
      }
    } else {
      generated = await generateStructuredJson<typeof generated>(
        ai,
        scriptPrompt,
        schema,
        CREATOR_VOICE_EXAMPLES,
        undefined,
        ThinkingLevel.MEDIUM
      );
    }

    // Combine AI sources with real verified grounding URLs
    const seenUrls = new Set<string>();
    const combinedSources = [...(generated.sources || [])].map((s) => {
      if (s.url) seenUrls.add(s.url);
      return {
        ...s,
        platform: s.platform || 'Article',
      };
    });

    for (const gs of groundingSources) {
      if (!seenUrls.has(gs.url)) {
        seenUrls.add(gs.url);
        combinedSources.push({
          title: gs.title,
          outlet: gs.title,
          url: gs.url,
          handleOrTag: '',
          usageNote: 'Verified web source from live search for top-of-video citation',
          platform: gs.url.includes('youtube.com')
            ? 'YouTube'
            : gs.url.includes('x.com') || gs.url.includes('twitter.com')
            ? 'X'
            : gs.url.includes('instagram.com')
            ? 'Instagram'
            : gs.url.includes('tiktok.com')
            ? 'TikTok'
            : 'Article',
        });
      }
    }

    const enrichedAssets = (generated.editingAssets || []).map((asset) => ({
      ...asset,
      quickLinks: buildQuickFootageLinks(asset.searchQueryOrClip || asset.overlayLabel),
    }));

    const topicQuery = encodeURIComponent(generated.title || storyInput.slice(0, 60));
    const footageSearchLinks = [
      {
        platform: 'YouTube Clips',
        label: 'Search Video News & Footage',
        url: `https://www.youtube.com/results?search_query=${topicQuery}&sp=CAI%253D`,
      },
      {
        platform: 'X (Latest)',
        label: 'Live X Posts & Eyewitness Clips',
        url: `https://x.com/search?q=${topicQuery}&f=live`,
      },
      {
        platform: 'Instagram',
        label: 'Instagram Reels & Posts',
        url: `https://www.instagram.com/explore/search/keyword/?q=${topicQuery}`,
      },
      {
        platform: 'TikTok',
        label: 'TikTok Trending Clips',
        url: `https://www.tiktok.com/search?q=${topicQuery}`,
      },
      {
        platform: 'Google News',
        label: 'Latest Headlines for Screenshots',
        url: `https://news.google.com/search?q=${topicQuery}`,
      },
    ];

    const scriptBeats = (generated.scriptBeats || []).map((b) => ({
      timeRange: b.timeRange || '00:00',
      text: b.text || '',
      cue: (['PAUSE', 'FAST JUMP', 'CUT', 'NONE'].includes(String(b.cue))
        ? b.cue
        : 'NONE') as RawScriptBeat['cue'],
      brollCue: b.brollCue?.trim() || '',
    }));

    const scriptLines = buildLinesFromBeats(scriptBeats);
    const fullScript = scriptLines.join('\n');
    const cleanWordCount = fullScript.trim().split(/\s+/).filter(Boolean).length;
    const estimatedSeconds = Math.max(10, Math.round(cleanWordCount / 2.5));

    const normalizedHashtags = (generated.hashtags || [])
      .slice(0, 5)
      .map((tag) => (tag.startsWith('#') ? tag : `#${tag.replace(/\s+/g, '')}`));

    const recommendedDurationSeconds = Math.max(
      15,
      Math.min(180, Math.round(Number(generated.recommendedDurationSeconds) || estimatedSeconds))
    );

    res.json({
      id: `deck_${Date.now()}`,
      title: generated.title,
      resolvedMode: generated.resolvedMode,
      resolvedVibe: generated.resolvedVibe,
      audience: (audience as 'Global' | 'Uganda' | 'Both') || 'Global',
      hook: generated.hook,
      scriptBeats,
      scriptLines,
      fullScript,
      wordCount: cleanWordCount,
      estimatedSeconds,
      recommendedDurationSeconds,
      durationRationale: generated.durationRationale || '',
      hashtags: normalizedHashtags,
      captions: (generated.captions || []).slice(0, 10),
      sources: combinedSources,
      editingAssets: enrichedAssets,
      footageSearchLinks,
      searchUsed,
      verification: activeVerification,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 4. Conversational Script Edit Chat
app.post('/api/edit-script', async (req: Request, res: Response) => {
  try {
    const { currentDeck, editInstruction, formatStyle } = req.body as {
      currentDeck?: {
        title: string;
        hook: string;
        scriptBeats?: RawScriptBeat[];
        scriptLines: string[];
        resolvedMode: string;
        resolvedVibe: string;
      };
      editInstruction?: string;
      formatStyle?: string;
    };

    if (!currentDeck || !editInstruction?.trim()) {
      res.status(400).json({ error: 'Current script and edit instruction are required.' });
      return;
    }

    const ai = getAiClient();
    const isCaptionBreaks = formatStyle !== 'paragraphs';

    const schema: Schema = {
      type: Type.OBJECT,
      properties: {
        hook: { type: Type.STRING },
        scriptBeats: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              timeRange: { type: Type.STRING },
              text: { type: Type.STRING },
              cue: { type: Type.STRING },
              brollCue: { type: Type.STRING },
            },
            required: ['timeRange', 'text'],
          },
        },
        changeNote: { type: Type.STRING },
      },
      required: ['hook', 'scriptBeats', 'changeNote'],
    };

    const currentTextForPrompt =
      currentDeck.scriptBeats && currentDeck.scriptBeats.length > 0
        ? JSON.stringify(currentDeck.scriptBeats)
        : currentDeck.scriptLines.join('\n');

    const updated = await generateStructuredJson<{
      hook: string;
      scriptBeats: RawScriptBeat[];
      changeNote: string;
    }>(
      ai,
      `Apply the creator's exact edit request to this TikTok script while keeping sharp spoken creator voice (Dylan Page / Rayan cadence — never stiff essay prose or "Tell me in the comments") and all verified facts.

Current Hook:
${currentDeck.hook}

Current Script Beats:
${currentTextForPrompt}

Mode/Vibe: ${currentDeck.resolvedMode} · ${currentDeck.resolvedVibe}
Format Style: ${
        isCaptionBreaks
          ? 'Keep snappy 2–5 second caption beats (6–14 words per beat) with **highlighted** punchlines and optional PAUSE/FAST JUMP/brollCue.'
          : 'Keep concise teleprompter paragraph beats with **highlighted** punchlines and optional cues.'
      }

Creator's Edit Request:
"${editInstruction}"

Update what the creator asked to change (tightening timestamps smoothly) and write a brief 1-sentence changeNote confirming what changed.`,
      schema,
      CREATOR_VOICE_EXAMPLES,
      undefined,
      ThinkingLevel.MEDIUM
    );

    const scriptBeats = (updated.scriptBeats || []).map((b) => ({
      timeRange: b.timeRange || '00:00',
      text: b.text || '',
      cue: (['PAUSE', 'FAST JUMP', 'CUT', 'NONE'].includes(String(b.cue))
        ? b.cue
        : 'NONE') as RawScriptBeat['cue'],
      brollCue: b.brollCue?.trim() || '',
    }));
    const scriptLines = buildLinesFromBeats(scriptBeats);
    const fullScript = scriptLines.join('\n');
    const wordCount = fullScript.trim().split(/\s+/).filter(Boolean).length;
    const estimatedSeconds = Math.max(10, Math.round(wordCount / 2.5));

    res.json({
      hook: updated.hook,
      scriptBeats,
      scriptLines,
      fullScript,
      wordCount,
      estimatedSeconds,
      changeNote: updated.changeNote,
    });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 5. Story Discovery Scout (2-Stage Search + Live Fact-Check & Freshness Gate)
app.post('/api/scout-stories', async (req: Request, res: Response) => {
  try {
    const { localRegion, localCount, globalCount, nicheTopic, nicheCount, selectedCategories } =
      req.body as {
        localRegion?: string;
        localCount?: number;
        globalCount?: number;
        nicheTopic?: string;
        nicheCount?: number;
        selectedCategories?: string[];
      };

    const today = getTodayContext();
    const region = localRegion?.trim() || 'Uganda';
    const lCount = Math.max(0, Math.min(6, Number(localCount ?? 4)));
    const gCount = Math.max(1, Math.min(8, Number(globalCount ?? 6)));
    const nTopic = nicheTopic?.trim() || 'Crazy But True & Real-Story Deep Dives';
    const nCount = Math.max(0, Math.min(6, Number(nicheCount ?? 4)));
    const activeCats =
      Array.isArray(selectedCategories) && selectedCategories.length > 0
        ? selectedCategories
        : [
            'Business & Money',
            'AI & Tech Shocks',
            'Crazy But True',
            'Real-Story Deep Dives',
            'Sports & Celebrity Drama',
            'Creator & Internet Drama',
            'Africa & Uganda Stories',
            'Big World Events',
          ];

    const ai = getAiClient();
    const stage1Schema: Schema = {
      type: Type.OBJECT,
      properties: {
        stories: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              category: { type: Type.STRING },
              headline: { type: Type.STRING },
              summary: { type: Type.STRING },
              strongestAngle: { type: Type.STRING },
              scrollStopperReason: { type: Type.STRING },
              verificationSource: { type: Type.STRING },
              publishedDate: { type: Type.STRING },
              url: { type: Type.STRING },
            },
            required: [
              'id',
              'category',
              'headline',
              'summary',
              'strongestAngle',
              'scrollStopperReason',
              'verificationSource',
              'publishedDate',
              'url',
            ],
          },
        },
      },
      required: ['stories'],
    };

    interface CandidateScoutStory {
      id: string;
      category: string;
      headline: string;
      summary: string;
      strongestAngle: string;
      scrollStopperReason: string;
      verificationSource: string;
      publishedDate: string;
      url: string;
    }

    const stage1 = await generateGroundedJsonSingleCall<{ stories: CandidateScoutStory[] }>(
      ai,
      `${today.directive}
${SCOUT_METHODOLOGY_PROMPT}

Use live Google Search right now to find 100% VERIFIED, REAL stories matching these targets:
1. ${lCount} CURRENT stories (published within the last 14 days of ${today.isoDate}) local to ${region} / Africa.
2. ${gCount} CURRENT global stories (published within the last 14 days of ${today.isoDate}) across the active news categories.
3. ${nCount} stories focused on "${nTopic}" (for "Crazy But True" and "Real-Story Deep Dives", verified timeless/evergreen true stories are allowed, otherwise strictly last 14 days).

PRIORITY CREATOR CATEGORIES TO COVER:
${activeCats.map((c) => `- ${c}`).join('\n')}

STRICT ANTI-FAKE & RECENCY RULES:
- NEVER include satirical memes, parody accounts, fake athlete contracts, clickbait TikTok rumors, or unverified gossip.
- NEVER pad news categories with old 2023/2024/2025 stories! Include the REAL publishedDate for every single story.
- Only cite real outlets/URLs found during your Google Search.

Return ONLY a JSON object:
{
  "stories": [
    {
      "id": "story_1",
      "category": "one of the active categories above",
      "headline": "factual one-line headline",
      "summary": "2-3 sentence summary with verified numbers, names, and exact date",
      "strongestAngle": "the single strongest framing angle",
      "scrollStopperReason": "why this stops someone mid-scroll",
      "verificationSource": "reputable outlet or verified record name",
      "publishedDate": "e.g. Dec 11, 2026 or Evergreen (1998/documented)",
      "url": "https://..."
    }
  ]
}`,
      stage1Schema,
      `${SCOUT_METHODOLOGY_PROMPT} ${today.directive}`,
      false,
      false,
      undefined,
      ThinkingLevel.MEDIUM
    );

    const candidates = stage1.data.stories || [];
    if (candidates.length === 0) {
      res.json({
        stories: [],
        meta: {
          rejectedCount: 0,
          rejectedNotes: [],
          verifiedAt: today.readable,
          searchUsed: stage1.searchUsed,
        },
      });
      return;
    }

    // Stage 2: Dedicated Live Google Search Fact-Check & Freshness Gate
    const auditSchema: Schema = {
      type: Type.OBJECT,
      properties: {
        audits: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              keep: { type: Type.BOOLEAN },
              reasonIfRejected: { type: Type.STRING },
              verifiedHeadline: { type: Type.STRING },
              verifiedSummary: { type: Type.STRING },
              publishedDate: { type: Type.STRING },
              freshnessTag: { type: Type.STRING },
              factCheckNote: { type: Type.STRING },
              verifiedOutlet: { type: Type.STRING },
              verifiedUrl: { type: Type.STRING },
            },
            required: [
              'id',
              'keep',
              'reasonIfRejected',
              'publishedDate',
              'freshnessTag',
              'factCheckNote',
            ],
          },
        },
      },
      required: ['audits'],
    };

    const stage2 = await generateGroundedJsonSingleCall<{
      audits: Array<{
        id: string;
        keep: boolean;
        reasonIfRejected: string;
        verifiedHeadline?: string;
        verifiedSummary?: string;
        publishedDate: string;
        freshnessTag: string;
        factCheckNote: string;
        verifiedOutlet?: string;
        verifiedUrl?: string;
      }>;
    }>(
      ai,
      `${today.directive}

You are the Newsroom Fact-Check & Freshness Gate. Audit EVERY candidate story below using live Google Search BEFORE it is shown to the creator.

CANDIDATE STORIES TO VERIFY:
${JSON.stringify(
  candidates.map((c) => ({
    id: c.id,
    category: c.category,
    headline: c.headline,
    summary: c.summary,
    publishedDate: c.publishedDate,
    verificationSource: c.verificationSource,
    url: c.url,
  }))
)}

AUDIT RULES (BE RUTHLESS):
1. REJECT FABRICATION / SATIRE / HOAXES:
   - Search each headline/claim on Google. If it is satirical, a parody tweet, an AI clickbait meme, or uncorroborated by reputable news outlets or documented historical records -> set "keep": false and explain why in "reasonIfRejected".
2. REJECT OLD NEWS MASQUERADING AS CURRENT:
   - Check the ACTUAL publication/event date.
   - Unless category is "Crazy But True" or "Real-Story Deep Dives", if the story is OLDER than ~21 days before ${today.isoDate} (e.g., 2023, 2024, 2025, or earlier months of 2026) -> set "keep": false ("reasonIfRejected": "Outdated story from [date]").
   - If category IS "Crazy But True" or "Real-Story Deep Dives", keep it ONLY if it is 100% true and documented, and set freshnessTag = "Evergreen (Non-News)".
3. FIX SLIGHTLY EXAGGERATED DETAILS:
   - If a real story has any slightly off date or number, supply "verifiedHeadline" and "verifiedSummary" with accurate facts, and set a crisp 1-sentence "factCheckNote".
4. Set "freshnessTag" to one of: "Breaking / Recent" | "This Month" | "Evergreen (Non-News)".

Return ONLY valid JSON:
{
  "audits": [
    {
      "id": "story_1",
      "keep": true,
      "reasonIfRejected": "",
      "verifiedHeadline": "corrected or confirmed headline",
      "verifiedSummary": "corrected or confirmed summary",
      "publishedDate": "Dec 12, 2026",
      "freshnessTag": "Breaking / Recent | This Month | Evergreen (Non-News)",
      "factCheckNote": "Confirmed by Reuters & BBC on Dec 12, 2026",
      "verifiedOutlet": "Reuters",
      "verifiedUrl": "https://..."
    }
  ]
}`,
      auditSchema,
      `You are a strict fact-checker. Drop ALL fake rumors, clickbait satire, and outdated news. Today is ${today.readable} (${today.isoDate}). Output JSON only.`,
      false,
      false,
      undefined,
      ThinkingLevel.MEDIUM
    );

    const auditMap = new Map((stage2.data.audits || []).map((a) => [a.id, a]));
    const rejectedNotes: string[] = [];
    const verifiedStories = candidates
      .filter((c) => {
        const audit = auditMap.get(c.id);
        if (!audit) {
          rejectedNotes.push(`Skipped unverified: ${c.headline}`);
          return false;
        }
        if (!audit.keep) {
          rejectedNotes.push(
            `${audit.reasonIfRejected || 'Unverified/Outdated'}: ${c.headline}`
          );
          return false;
        }
        return true;
      })
      .map((c) => {
        const audit = auditMap.get(c.id)!;
        const tag =
          audit.freshnessTag === 'Evergreen (Non-News)' ||
          audit.freshnessTag === 'This Month' ||
          audit.freshnessTag === 'Breaking / Recent'
            ? audit.freshnessTag
            : 'Breaking / Recent';
        return {
          ...c,
          headline: audit.verifiedHeadline?.trim() || c.headline,
          summary: audit.verifiedSummary?.trim() || c.summary,
          publishedDate: audit.publishedDate || c.publishedDate,
          freshnessTag: tag as 'Breaking / Recent' | 'This Month' | 'Evergreen (Non-News)',
          verificationStatus: 'verified' as const,
          factCheckNote: audit.factCheckNote || 'Verified via Google Search',
          verificationSource: audit.verifiedOutlet?.trim() || c.verificationSource,
          url: audit.verifiedUrl?.trim() || c.url,
        };
      });

    res.json({
      stories: verifiedStories,
      meta: {
        rejectedCount: candidates.length - verifiedStories.length,
        rejectedNotes: rejectedNotes.slice(0, 6),
        verifiedAt: today.readable,
        searchUsed: stage1.searchUsed || stage2.searchUsed,
      },
    });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// Brain AI Provider capabilities (without exposing keys)
app.get('/api/brain/providers', (_req: Request, res: Response) => {
  res.json({
    hasGemini: Boolean(process.env.GEMINI_API_KEY),
    hasOpenRouter: Boolean(process.env.OPENROUTER_API_KEY),
  });
});

// 6. Creator Brain — Ingest Creator Handle Search, Batch Video Links, or Transcripts
app.post('/api/brain/ingest', async (req: Request, res: Response) => {
  try {
    const { mode, queryOrInput, aiProvider, customModel } = req.body as {
      mode?: 'creator-search' | 'batch-links' | 'transcripts';
      queryOrInput?: string;
      aiProvider?: string;
      customModel?: string;
    };

    if (!queryOrInput?.trim()) {
      res.status(400).json({ error: 'Enter a creator name/handle, video links, or transcripts.' });
      return;
    }

    const today = getTodayContext();
    const inputMode = mode || 'batch-links';

    // Extract any URLs from batch input and fetch public TikTok/YouTube oEmbed metadata cleanly
    const urlMatches = queryOrInput.match(/https?:\/\/[^\s]+/gi) || [];
    const oembedResults = await Promise.all(
      urlMatches.slice(0, 10).map((u) => fetchPublicOembedMetadata(u))
    );

    const schema: Schema = {
      type: Type.OBJECT,
      properties: {
        ingestedVideos: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              url: { type: Type.STRING },
              creator: { type: Type.STRING },
              title: { type: Type.STRING },
              extractedText: { type: Type.STRING },
              learnedTakeaway: { type: Type.STRING },
            },
            required: ['creator', 'title', 'extractedText', 'learnedTakeaway'],
          },
        },
        newMemories: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              title: { type: Type.STRING },
              insight: { type: Type.STRING },
              exampleSnippet: { type: Type.STRING },
              sourceName: { type: Type.STRING },
            },
            required: ['category', 'title', 'insight', 'exampleSnippet', 'sourceName'],
          },
        },
        journalSummary: { type: Type.STRING },
        discoveredTrend: { type: Type.STRING },
      },
      required: ['ingestedVideos', 'newMemories', 'journalSummary', 'discoveredTrend'],
    };

    const promptByMode =
      inputMode === 'creator-search'
        ? `${today.directive}
Search TikTok, YouTube Shorts, and the web for creator "${queryOrInput.trim()}" (find their profile, recent viral news videos, links, captions, hooks, and transcripts/summaries).
Extract up to 5 real videos/scripts from this creator and synthesize 2-3 concrete Creator Brain instincts about HOW they hook viewers, layer consequences, contrast facts, and close videos.`
        : inputMode === 'batch-links'
        ? `${today.directive}
Analyze these video links and metadata for a TikTok news creator's Brain:
Raw Input:
${queryOrInput}

Fetched Public oEmbed Metadata:
${JSON.stringify(oembedResults)}

Use search/URL context to inspect each video's caption, spoken hook, story structure, and creator style, then synthesize 2-3 new Creator Brain instincts.`
        : `Dissect these creator transcripts/scripts in depth and extract 2-4 reusable storytelling instincts (NOT rigid rules—actual voice/rhythm/contrast instincts):
${queryOrInput}`;

    const useLiveTools = inputMode !== 'transcripts';

    const result = await generateBrainJson<{
      ingestedVideos: Array<{
        url?: string;
        creator: string;
        title: string;
        extractedText: string;
        learnedTakeaway: string;
      }>;
      newMemories: Array<{
        category: string;
        title: string;
        insight: string;
        exampleSnippet: string;
        sourceName: string;
      }>;
      journalSummary: string;
      discoveredTrend: string;
    }>({
      aiProvider,
      customModel,
      prompt: useLiveTools
        ? `${promptByMode}

Return ONLY a JSON object matching:
{
  "ingestedVideos": [
    { "url": "https://...", "creator": "Creator name/@handle", "title": "Video title/topic", "extractedText": "extracted caption, hook, or spoken script breakdown", "learnedTakeaway": "key storytelling move used" }
  ],
  "newMemories": [
    { "category": "Hook Instinct | Consequence Chain | Contrast & Scale | Tone & Humor | Pacing & Rhythm | Creator Voice", "title": "Short memorable title", "insight": "Specific human storytelling instinct", "exampleSnippet": "Concrete 1-2 sentence example line", "sourceName": "Creator or video source" }
  ],
  "journalSummary": "1-2 sentence learning log of what the Brain just absorbed",
  "discoveredTrend": "Key viral framing or format pattern noticed"
}`
        : promptByMode,
      schema,
      systemInstruction:
        'You are the fast learning engine of a creator newsroom Brain. Extract real human storytelling instincts concisely, never robotic checklists.',
      useLiveTools,
      useUrlContext: urlMatches.length > 0,
    });

    const nowIso = new Date().toISOString();
    res.json({
      ingestedVideos: (result.ingestedVideos || []).map((v, i) => ({
        id: `vid_${Date.now()}_${i}`,
        url: v.url || oembedResults[i]?.url || '',
        creator: v.creator,
        title: v.title,
        extractedText: v.extractedText,
        learnedTakeaway: v.learnedTakeaway,
        ingestedAt: nowIso,
      })),
      newMemories: (result.newMemories || []).map((m, i) => ({
        id: `mem_${Date.now()}_${i}`,
        category: m.category,
        title: m.title,
        insight: m.insight,
        exampleSnippet: m.exampleSnippet,
        sourceName: m.sourceName,
        pinned: false,
        createdAt: nowIso,
      })),
      journalEntry: {
        id: `journal_${Date.now()}`,
        summary: result.journalSummary,
        discoveredTrend: result.discoveredTrend,
        newPatternTitle: result.newMemories?.[0]?.title || 'Creator Style Ingested',
        timestamp: nowIso,
      },
    });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 6b. Creator Brain — Direct Video Upload Analysis (TikTok / YouTube / MP4 / MOV)
app.post(
  '/api/brain/ingest-video',
  express.raw({ type: ['video/*', 'application/octet-stream'], limit: '80mb' }),
  async (req: Request, res: Response) => {
    let tempFilePath: string | null = null;
    let uploadedGeminiFileName: string | null = null;
    const ai = getAiClient();

    try {
      const videoBuffer = req.body as Buffer;
      if (!Buffer.isBuffer(videoBuffer) || videoBuffer.length === 0) {
        res.status(400).json({ error: 'Please select a video file (.mp4, .mov, or .webm) to analyze.' });
        return;
      }

      const rawMime = String(req.headers['content-type'] || 'video/mp4').split(';')[0].trim();
      const mimeType = rawMime.startsWith('video/') ? rawMime : 'video/mp4';
      const fileNameHeader = String(req.headers['x-file-name'] || 'creator_video.mp4');
      let fileName = 'creator_video.mp4';
      try {
        fileName = decodeURIComponent(fileNameHeader);
      } catch {
        fileName = fileNameHeader;
      }

      const creatorHint = String(req.headers['x-creator-name'] || '').trim() || 'Uploaded Creator';
      const platformHint = String(req.headers['x-platform'] || 'TikTok / YouTube').trim();

      const schema: Schema = {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          creator: { type: Type.STRING },
          spokenTranscriptSummary: { type: Type.STRING },
          vocalAndDeliveryBreakdown: { type: Type.STRING },
          newMemories: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING },
                title: { type: Type.STRING },
                insight: { type: Type.STRING },
                exampleSnippet: { type: Type.STRING },
                sourceName: { type: Type.STRING },
              },
              required: ['category', 'title', 'insight', 'exampleSnippet', 'sourceName'],
            },
          },
          journalSummary: { type: Type.STRING },
          discoveredTrend: { type: Type.STRING },
        },
        required: [
          'title',
          'creator',
          'spokenTranscriptSummary',
          'vocalAndDeliveryBreakdown',
          'newMemories',
          'journalSummary',
          'discoveredTrend',
        ],
      };

      const videoPrompt = `Watch and listen closely to this ${platformHint} video (file: "${fileName}", creator hint: "${creatorHint}").
Dissect HOW the creator actually speaks, hooks the viewer, shifts tone, uses pauses/facial/hand emphasis, bridges stories, and writes spoken lines.

Extract:
1. A clean summary of what they said & their opening hook ("spokenTranscriptSummary").
2. How they deliver it vocally & visually ("vocalAndDeliveryBreakdown"): pacing, emphasis words, pauses, sarcasm vs seriousness shifts, editing rhythm.
3. 2 to 4 reusable Creator Brain instincts across these exact categories:
   "Hook Instinct" | "Consequence Chain" | "Contrast & Scale" | "Tone & Humor" | "Pacing & Rhythm" | "Creator Voice"`;

      let mediaPart:
        | { inlineData: { mimeType: string; data: string } }
        | { fileData: { fileUri: string; mimeType: string } };

      if (videoBuffer.length <= 8 * 1024 * 1024) {
        mediaPart = {
          inlineData: {
            mimeType,
            data: videoBuffer.toString('base64'),
          },
        };
      } else {
        const ext = path.extname(fileName) || '.mp4';
        tempFilePath = path.join(os.tmpdir(), `gali_brain_${Date.now()}${ext}`);
        await fs.promises.writeFile(tempFilePath, videoBuffer);

        const uploaded = await ai.files.upload({
          file: tempFilePath,
          config: { mimeType },
        });
        uploadedGeminiFileName = uploaded.name || null;

        let activeFile = uploaded;
        const deadline = Date.now() + 45000;
        while (activeFile.state === 'PROCESSING' && Date.now() < deadline) {
          await sleep(1500);
          if (activeFile.name) {
            activeFile = await ai.files.get({ name: activeFile.name });
          }
        }
        if (activeFile.state === 'FAILED' || !activeFile.uri) {
          throw new Error('Video processing failed on Gemini Files API.');
        }

        mediaPart = {
          fileData: {
            fileUri: activeFile.uri,
            mimeType: activeFile.mimeType || mimeType,
          },
        };
      }

      let responseText = '{}';
      const videoModels = [PRIMARY_MODEL, LITE_FALLBACK_MODEL];
      let lastVideoErr: unknown;

      for (let i = 0; i < videoModels.length; i++) {
        const model = videoModels[i];
        try {
          const isGemini4 = model.startsWith('gemini-4');
          const response = await ai.models.generateContent({
            model,
            contents: [{ role: 'user', parts: [mediaPart, { text: videoPrompt }] }],
            config: {
              systemInstruction:
                'You are the video-listening engine of a creator newsroom Brain. Study real vocal delivery, spoken cadence, pauses, and hook structure.',
              responseMimeType: 'application/json',
              responseSchema: schema,
              ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            },
          });
          responseText = (response.text ?? '{}').trim();
          lastVideoErr = null;
          break;
        } catch (err) {
          lastVideoErr = err;
          if (isHardQuotaError(err) || !isRateLimitError(err)) {
            throw err;
          }
          await sleep(1200);
        }
      }

      if (lastVideoErr) {
        throw lastVideoErr;
      }

      const parsed = JSON.parse(responseText) as {
        title: string;
        creator: string;
        spokenTranscriptSummary: string;
        vocalAndDeliveryBreakdown: string;
        newMemories: Array<{
          category: string;
          title: string;
          insight: string;
          exampleSnippet: string;
          sourceName: string;
        }>;
        journalSummary: string;
        discoveredTrend: string;
      };

      const nowIso = new Date().toISOString();
      res.json({
        ingestedVideos: [
          {
            id: `vid_${Date.now()}`,
            creator: parsed.creator || creatorHint,
            title: parsed.title || fileName,
            extractedText: parsed.spokenTranscriptSummary,
            learnedTakeaway: parsed.vocalAndDeliveryBreakdown,
            ingestedAt: nowIso,
          },
        ],
        newMemories: (parsed.newMemories || []).map((m, i) => ({
          id: `mem_${Date.now()}_${i}`,
          category: m.category,
          title: m.title,
          insight: m.insight,
          exampleSnippet: m.exampleSnippet,
          sourceName: m.sourceName || `${parsed.creator || creatorHint} (${platformHint})`,
          pinned: false,
          createdAt: nowIso,
        })),
        journalEntry: {
          id: `journal_${Date.now()}`,
          summary: parsed.journalSummary,
          discoveredTrend: parsed.discoveredTrend,
          newPatternTitle: parsed.newMemories?.[0]?.title || `Watched ${fileName}`,
          timestamp: nowIso,
        },
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      res.status(status).json({ error: message });
    } finally {
      if (tempFilePath) {
        fs.promises.unlink(tempFilePath).catch(() => {});
      }
      if (uploadedGeminiFileName) {
        ai.files.delete({ name: uploadedGeminiFileName }).catch(() => {});
      }
    }
  }
);

// 7. Creator Brain — Lightweight Autonomous Learning Cycle (Token-Safe & Provider-Selectable)
app.post('/api/brain/learn-cycle', async (req: Request, res: Response) => {
  try {
    const { existingTitles, recentStoryTopics, aiProvider, customModel } = req.body as {
      existingTitles?: string[];
      recentStoryTopics?: string[];
      aiProvider?: string;
      customModel?: string;
    };

    const today = getTodayContext();
    const schema: Schema = {
      type: Type.OBJECT,
      properties: {
        newMemory: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING },
            title: { type: Type.STRING },
            insight: { type: Type.STRING },
            exampleSnippet: { type: Type.STRING },
            sourceName: { type: Type.STRING },
          },
          required: ['category', 'title', 'insight', 'exampleSnippet', 'sourceName'],
        },
        journalSummary: { type: Type.STRING },
        discoveredTrend: { type: Type.STRING },
      },
      required: ['newMemory', 'journalSummary', 'discoveredTrend'],
    };

    const data = await generateBrainJson<{
      newMemory: {
        category: string;
        title: string;
        insight: string;
        exampleSnippet: string;
        sourceName: string;
      };
      journalSummary: string;
      discoveredTrend: string;
    }>({
      aiProvider,
      customModel,
      prompt: `${today.directive}
Run ONE focused, lightweight learning cycle for the Creator Brain.
Research what short-form TikTok news creators (News Daddy / Dylan Page style, viral news commentary) are doing effectively RIGHT NOW in ${today.year}, and produce ONE genuinely new storytelling instinct that is NOT already in this list:
Existing Brain Nodes: ${JSON.stringify(existingTitles || [])}
Creator's Recent Topics: ${JSON.stringify(recentStoryTopics || [])}

Return ONLY a JSON object:
{
  "newMemory": {
    "category": "Hook Instinct | Consequence Chain | Contrast & Scale | Tone & Humor | Pacing & Rhythm | Creator Voice",
    "title": "Crisp unique title",
    "insight": "Specific, actionable creator instinct learned from current viral news formats",
    "exampleSnippet": "Concrete 1-2 sentence spoken line demonstrating it",
    "sourceName": "Live Creator Trend (${today.isoDate})"
  },
  "journalSummary": "1-2 sentences describing what the Brain researched and added today",
  "discoveredTrend": "Short label of the current viral storytelling trend"
}`,
      schema,
      systemInstruction:
        'You are an autonomous creator research agent keeping a newsroom Brain sharp without repeating existing lessons.',
      useLiveTools: true,
    });

    const nowIso = new Date().toISOString();
    res.json({
      newMemory: {
        id: `mem_${Date.now()}`,
        ...data.newMemory,
        pinned: false,
        createdAt: nowIso,
      },
      journalEntry: {
        id: `journal_${Date.now()}`,
        summary: data.journalSummary,
        discoveredTrend: data.discoveredTrend,
        newPatternTitle: data.newMemory.title,
        timestamp: nowIso,
      },
    });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// 8. Vocal Tone Tuner — Expressive Gemini TTS Audio Delivery Coach
const VIBE_DELIVERY_GUIDES: Record<
  string,
  { defaultVoice: 'Puck' | 'Fenrir' | 'Kore' | 'Charon' | 'Zephyr'; style: string }
> = {
  Hype: {
    defaultVoice: 'Puck',
    style:
      'High-energy, punchy short-form news creator speaking fast and excitedly straight to camera, sharp upward lift on key reveals',
  },
  Shocked: {
    defaultVoice: 'Puck',
    style:
      'Wide-eyed disbelief and genuine shock, crisp micro-pauses before wild numbers, incredulous rising tone on plot twists',
  },
  Serious: {
    defaultVoice: 'Fenrir',
    style:
      'Grounded, urgent, authoritative news storyteller with heavy gravity, deliberate pauses before serious consequences',
  },
  Funny: {
    defaultVoice: 'Puck',
    style:
      'Wry, playful TikTok commentator with sharp comedic timing, eyebrow-raise inflection, quick snap on punchlines',
  },
  Emotional: {
    defaultVoice: 'Zephyr',
    style:
      'Warm, heartfelt, human-centered storyteller speaking with genuine empathy and tender pacing on personal stakes',
  },
  Unhinged: {
    defaultVoice: 'Puck',
    style:
      'Wild, animated, chaotic internet storyteller leaning into disbelief with rapid-fire momentum and sudden dramatic stops',
  },
  Calm: {
    defaultVoice: 'Zephyr',
    style:
      'Relaxed, clear, conversational explainer with effortless poise, steady breathing, and crisp articulation',
  },
  Angry: {
    defaultVoice: 'Fenrir',
    style:
      'Sharp, indignant, fired-up commentator calling out absurdity or injustice with strong consonant punch and conviction',
  },
  Deadpan: {
    defaultVoice: 'Charon',
    style:
      'Dry, understated, deadpan commentator delivering wild facts completely straight-faced with razor-sharp comedic pauses',
  },
  Disbelief: {
    defaultVoice: 'Kore',
    style:
      'Skeptical, wait-what-did-you-just-say storyteller leaning into irony and shaking head at unbelievable details',
  },
  Investigative: {
    defaultVoice: 'Charon',
    style:
      'Sharp, lean-in investigative creator pulling back the curtain on receipts and hidden connections, focused and gripping',
  },
  Haunted: {
    defaultVoice: 'Fenrir',
    style:
      'Hushed, chilling, tense late-night narrator letting heavy facts linger in the air with unsettling quiet intensity',
  },
};

function buildTtsCoachingScript(params: {
  beats?: RawScriptBeat[];
  rawText?: string;
  useBreathTags: boolean;
}): { spokenText: string; emphasisPhrases: string[] } {
  const emphasisPhrases: string[] = [];
  const collectEmphasis = (input: string) => {
    const matches = input.matchAll(/\*\*([^*]+)\*\*/g);
    for (const m of matches) {
      const phrase = m[1]?.trim();
      if (phrase && !emphasisPhrases.includes(phrase) && emphasisPhrases.length < 10) {
        emphasisPhrases.push(phrase);
      }
    }
  };

  const cleanLine = (input: string): string => {
    collectEmphasis(input);
    return input
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\[PAUSE\]/gi, params.useBreathTags ? '... <breath> ' : '... ')
      .replace(/\[(FAST JUMP|CUT|ZOOM|BEAT)\]/gi, ' — ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  if (params.beats && params.beats.length > 0) {
    const segments: string[] = [];
    for (let i = 0; i < params.beats.length; i++) {
      const beat = params.beats[i];
      const text = cleanLine(beat.text || '');
      if (!text) continue;
      segments.push(text);
      if (i < params.beats.length - 1) {
        if (beat.cue === 'PAUSE') {
          segments.push(params.useBreathTags ? '<breath>' : '...');
        } else if (beat.cue === 'FAST JUMP') {
          segments.push('—');
        }
      }
    }
    return {
      spokenText: segments.join(' ').replace(/\s+/g, ' ').trim(),
      emphasisPhrases,
    };
  }

  return {
    spokenText: cleanLine(params.rawText || ''),
    emphasisPhrases,
  };
}

function detectStoryMoodDirection(spokenText: string): string {
  const lower = spokenText.toLowerCase();
  const hasTragedy =
    /\b(died|killed|death|victims|crash|explosion|tragic|war|casualties|hospital|fatal|disaster|attack)\b/.test(
      lower
    );
  const hasIronicOrWild =
    /\b(insane|crazy|unbelievable|meme|batman|gta|billion|million|lawsuit|banned|fired|affair|robot|ai)\b/.test(
      lower
    );

  if (hasTragedy && hasIronicOrWild) {
    return 'Adapt dynamically to the story mood: deliver tech/wildcard beats fast and sharp, then immediately slow down with genuine solemn respect and zero smirk on tragic or fatal details.';
  }
  if (hasTragedy) {
    return 'Adapt to the serious human gravity of this story: keep a grounded, steady, respectful pace, let heavy numbers breathe, and drop all playful tone.';
  }
  if (hasIronicOrWild) {
    return 'Lean into sharp, wide-eyed disbelief and fast conversational momentum, punching wild numbers and landing ironic payoffs cleanly.';
  }
  return 'Adapt pacing naturally to the emotional curve of each sentence — brisk on setup, crisp pause before the reveal, strong conviction on the closer.';
}

app.post('/api/tone-coach', async (req: Request, res: Response) => {
  try {
    const { beats, text, vibe, mode, voiceName, intensity, customStyleNotes } = req.body as {
      beats?: RawScriptBeat[];
      text?: string;
      vibe?: string;
      mode?: string;
      voiceName?: 'DylanStyle' | 'Puck' | 'Fenrir' | 'Kore' | 'Charon' | 'Zephyr';
      intensity?: 'subtle' | 'natural' | 'full-send';
      customStyleNotes?: string;
    };

    const hasBeats = Array.isArray(beats) && beats.length > 0;
    if (!hasBeats && !text?.trim()) {
      res.status(400).json({ error: 'Provide script beats or text to generate tone coaching audio.' });
      return;
    }

    const vibeGuide =
      VIBE_DELIVERY_GUIDES[vibe || 'Investigative'] || VIBE_DELIVERY_GUIDES.Investigative;
    const requestedVoice = voiceName || 'DylanStyle';
    const prebuiltVoice: 'Puck' | 'Fenrir' | 'Kore' | 'Charon' | 'Zephyr' =
      requestedVoice === 'DylanStyle' ? 'Puck' : requestedVoice;
    const chosenIntensity = intensity || 'natural';

    const dylanCadenceGuide =
      requestedVoice === 'DylanStyle'
        ? 'Speak in a crisp, rapid-fire young British-accented TikTok news storyteller cadence: conversational warm-up energy, quick rhythmic bridges between points, tight finger-point emphasis on key numbers, brief breath pauses before punchlines, and instant emotional tonal shifts matching the story.'
        : '';

    const intensityNote =
      chosenIntensity === 'subtle'
        ? 'Keep vocal contrast measured, natural, and understated rather than theatrical.'
        : chosenIntensity === 'full-send'
          ? 'Push vocal contrast boldly: punch emphasized phrases clearly, lean into dramatic pauses, and project full creator energy.'
          : 'Use strong, natural short-form creator cadence with clear dynamic contrast between setup and payoff lines.';

    const ai = getAiClient('v1beta');
    const ttsAttempts: Array<{
      model: string;
      useBreathTags: boolean;
      useSpeechMetadata: boolean;
      delayMs: number;
    }> = [
      { model: 'gemini-3.8-flash-tts', useBreathTags: true, useSpeechMetadata: true, delayMs: 0 },
      { model: 'gemini-3.8-flash-lite-tts', useBreathTags: false, useSpeechMetadata: true, delayMs: 1000 },
      { model: 'gemini-3.8-flash-lite-tts', useBreathTags: false, useSpeechMetadata: false, delayMs: 400 },
    ];

    let lastErr: unknown;
    for (const attempt of ttsAttempts) {
      if (attempt.delayMs > 0) {
        await sleep(attempt.delayMs);
      }

      const { spokenText, emphasisPhrases } = buildTtsCoachingScript({
        beats,
        rawText: text,
        useBreathTags: attempt.useBreathTags,
      });

      if (!spokenText) {
        res.status(400).json({ error: 'No speakable script lines found.' });
        return;
      }

      const moodDirection = detectStoryMoodDirection(spokenText);
      const emphasisInstruction =
        emphasisPhrases.length > 0
          ? ` Stress and punch these exact phrases with extra vocal weight and clarity: ${emphasisPhrases
              .map((p) => `"${p}"`)
              .join(', ')}.`
          : '';
      const learnedNote = customStyleNotes?.trim()
        ? ` Follow this learned creator delivery profile from uploaded video: ${customStyleNotes.trim()}.`
        : '';

      const styleDirection = [
        dylanCadenceGuide,
        vibeGuide.style,
        `Mode context: ${mode || 'Short-form news'}.`,
        moodDirection,
        intensityNote,
        learnedNote,
        emphasisInstruction,
      ]
        .filter(Boolean)
        .join(' ');

      try {
        const partPayload = attempt.useSpeechMetadata
          ? {
              text: spokenText,
              speechMetadata: {
                style: styleDirection,
              },
            }
          : {
              text: `Read the following script out loud in this exact vocal delivery (${styleDirection}):\n\n${spokenText}`,
            };

        const response = await ai.models.generateContent({
          model: attempt.model,
          contents: [
            {
              role: 'user',
              parts: [partPayload],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: prebuiltVoice },
              },
            },
          },
        });

        const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (!base64Audio) {
          throw new Error('TTS model returned empty audio output.');
        }

        res.json({
          audioBase64: base64Audio,
          mimeType: 'audio/wav',
          voiceName: requestedVoice,
          modelUsed: attempt.model,
          styleSummary: `${requestedVoice === 'DylanStyle' ? 'Dylan Style' : requestedVoice} · ${
            vibe || 'Investigative'
          } · Story-adaptive`,
        });
        return;
      } catch (err) {
        lastErr = err;
        if (isHardQuotaError(err)) {
          throw err;
        }
      }
    }

    throw lastErr;
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Gali News Studio running on http://localhost:${PORT}`);
  });
}

startServer();
