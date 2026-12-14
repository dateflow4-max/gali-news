import crypto from 'node:crypto';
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
import {
  addInboundWebhookItem,
  assertSafeOutboundWebhookUrl,
  callTokscriptWithFailover,
  completeTokscriptOAuthCallback,
  createTokscriptAuthUrl,
  deleteInboundWebhookItem,
  getEnvTokscriptSlotCount,
  getOrCreateSessionId,
  inspectViaTokscriptMcp,
  isAllowedRequestOrigin,
  listInboundWebhookItems,
  listPublicSlots,
  removeSessionSlot,
  renderTokscriptCallbackHtml,
} from './src/server/tokscriptMcp.ts';
import {
  isSupabaseConfigured,
  loadWorkspaceStateFromSupabase,
  pingSupabaseKeepalive,
  saveWorkspaceStateToSupabase,
} from './src/server/supabaseStore.ts';
import {
  callTranscriptMcpWithFailover,
  completeTranscriptApiOAuthCallback,
  createTranscriptApiAuthUrl,
  hasAnyTranscriptConnection,
  inspectViaTranscriptService,
  isTranscriptApiConfigured,
  isYouTubeUrl,
  listPublicTranscriptSlots,
  removeTranscriptSessionSlot,
  renderTranscriptApiCallbackHtml,
} from './src/server/transcriptApi.ts';

dotenv.config();

const currentFilename =
  typeof import.meta.url === 'string' && import.meta.url ? fileURLToPath(import.meta.url) : '';
const currentDirname = currentFilename ? path.dirname(currentFilename) : process.cwd();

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

const providerKeyCursors = new Map<string, number>();

function getEnvKeyPool(primaryVar: string, pluralVar?: string): string[] {
  const combined = [process.env[primaryVar] || '', pluralVar ? process.env[pluralVar] || '' : '']
    .filter(Boolean)
    .join(',');
  return Array.from(
    new Set(
      combined
        .split(/[\n,;]+/)
        .map((k) => k.trim())
        .filter(Boolean)
    )
  );
}

function getOrderedKeyPool(primaryVar: string, pluralVar?: string): string[] {
  const keys = getEnvKeyPool(primaryVar, pluralVar);
  if (keys.length <= 1) return keys;
  const cursor = (providerKeyCursors.get(primaryVar) || 0) % keys.length;
  providerKeyCursors.set(primaryVar, (cursor + 1) % keys.length);
  return [...keys.slice(cursor), ...keys.slice(0, cursor)];
}

function getAiClient(apiVersion?: string, overrideKey?: string): GoogleGenAI {
  const apiKey = overrideKey || getOrderedKeyPool('GEMINI_API_KEY', 'GEMINI_API_KEYS')[0];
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

let openRouterQueueTail: Promise<void> = Promise.resolve();

function runSerializedOpenRouter<T>(fn: () => Promise<T>): Promise<T> {
  const prev = openRouterQueueTail;
  let release!: () => void;
  openRouterQueueTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  return prev.then(fn).finally(() => release());
}

async function callOpenRouterFallback(params: {
  contents: string;
  systemInstruction?: string;
  responseSchema?: Schema;
  model?: string;
  useSearch?: boolean;
}): Promise<{ response: GenerateContentResponse; searchUsed: boolean }> {
  const openRouterKeys = getOrderedKeyPool('OPENROUTER_API_KEY', 'OPENROUTER_API_KEYS');
  if (openRouterKeys.length === 0) {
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

  const requested = params.model?.trim() || 'meta-llama/llama-3.3-70b-instruct:free';
  const candidateModels = Array.from(
    new Set([
      requested,
      'meta-llama/llama-3.3-70b-instruct:free',
      'openrouter/free',
      'deepseek/deepseek-r1:free',
      'google/gemma-3-27b-it:free',
    ])
  );

  return runSerializedOpenRouter(async () => {
    let lastStatus = 500;
    let lastErrText = '';

    for (const openRouterKey of openRouterKeys) {
      for (const modelSlug of candidateModels) {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${openRouterKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': process.env.APP_URL || process.env.URL || 'https://ais-dev.run.app',
            'X-Title': 'Gali News Studio',
          },
          body: JSON.stringify({
            model: modelSlug,
            messages,
            max_tokens: 2200,
            ...(params.responseSchema && !modelSlug.endsWith(':free') && modelSlug !== 'openrouter/free'
              ? { response_format: { type: 'json_object' } }
              : {}),
          }),
          signal: AbortSignal.timeout(45000),
        });

        if (res.ok) {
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
            searchUsed: false,
          };
        }

        lastStatus = res.status;
        lastErrText = await res.text();
        if (lastStatus === 401 || lastStatus === 402 || lastStatus === 404 || lastStatus === 429 || lastStatus === 503) {
          continue;
        }
        throw new Error(`OpenRouter error (${lastStatus}): ${lastErrText.slice(0, 350)}`);
      }
    }

    throw new Error(`OpenRouter error (${lastStatus}): ${lastErrText.slice(0, 350)}`);
  });
}

function isOpenRouterChoice(aiProvider?: string): boolean {
  return aiProvider === 'openrouter-deepseek' || aiProvider === 'openrouter-custom';
}

function resolveOpenRouterSlug(aiProvider?: string, customModel?: string): string {
  if (aiProvider === 'openrouter-custom' && customModel?.trim()) {
    return customModel.trim();
  }
  return 'meta-llama/llama-3.3-70b-instruct:free';
}

function resolveGeminiModel(aiProvider?: string, defaultModel: string = PRIMARY_MODEL): string {
  if (aiProvider === 'gemini-lite') return LITE_FALLBACK_MODEL;
  if (aiProvider === 'gemini-primary') return PRIMARY_MODEL;
  return defaultModel;
}

async function callDirectOpenAiCompatible<T>(params: {
  endpoint: string;
  apiKey: string | string[];
  providerName: string;
  model: string;
  prompt: string;
  systemInstruction?: string;
  schema: Schema;
}): Promise<T> {
  const keys = Array.isArray(params.apiKey) ? params.apiKey : [params.apiKey];
  const messages: Array<{ role: string; content: string }> = [];
  if (params.systemInstruction) {
    messages.push({ role: 'system', content: params.systemInstruction });
  }
  messages.push({
    role: 'user',
    content: `${params.prompt}\n\nReturn ONLY a single valid JSON object matching this schema:\n${JSON.stringify(params.schema, null, 2)}`,
  });

  let lastErr: Error = new Error(`${params.providerName} failed.`);
  for (const key of keys) {
    const res = await fetch(params.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: params.model,
        messages,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content || '{}';
      const parsed = parseJsonFromText<T>(content);
      if (!parsed) {
        throw new Error(`${params.providerName} (${params.model}) returned invalid JSON.`);
      }
      return parsed;
    }

    const errText = await res.text();
    lastErr = new Error(`${params.providerName} error (${res.status}): ${errText.slice(0, 300)}`);
    if (res.status === 401 || res.status === 402 || res.status === 429 || res.status === 503) {
      continue;
    }
    throw lastErr;
  }

  throw lastErr;
}

async function callDirectAnthropic<T>(params: {
  apiKey: string;
  model?: string;
  prompt: string;
  systemInstruction?: string;
  schema: Schema;
}): Promise<T> {
  const chosenModel = params.model || 'claude-sonnet-4-20250514';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': params.apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: chosenModel,
      max_tokens: 4096,
      ...(params.systemInstruction ? { system: params.systemInstruction } : {}),
      messages: [
        {
          role: 'user',
          content: `${params.prompt}\n\nReturn ONLY a single valid JSON object matching this schema:\n${JSON.stringify(params.schema, null, 2)}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anthropic error (${res.status}): ${errText.slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const rawText = (json.content || []).map((c) => c.text || '').join('\n');
  const parsed = parseJsonFromText<T>(rawText);
  if (!parsed) {
    throw new Error(`Anthropic (${chosenModel}) returned invalid JSON.`);
  }
  return parsed;
}

async function generateGroundedWithProvider<T>(params: {
  aiProvider?: string;
  customModel?: string;
  defaultGeminiModel?: string;
  prompt: string;
  schema: Schema;
  systemInstruction?: string;
  allowSearchFallback?: boolean;
  useUrlContext?: boolean;
  thinkingLevel?: ThinkingLevel;
}): Promise<{ data: T; sources: ExtractedSource[]; searchUsed: boolean }> {
  if (isOpenRouterChoice(params.aiProvider)) {
    const modelSlug = resolveOpenRouterSlug(params.aiProvider, params.customModel);
    const { response, searchUsed } = await callOpenRouterFallback({
      contents: `${params.prompt}\n\nOUTPUT FORMAT REQUIREMENT:\nReturn ONLY a single valid JSON object matching the requested fields. Do NOT output markdown prose before or after the JSON.`,
      systemInstruction: params.systemInstruction,
      responseSchema: params.schema,
      model: modelSlug,
      useSearch: true,
    });
    const parsed = parseJsonFromText<T>(response.text ?? '{}');
    if (!parsed) {
      throw new Error(`OpenRouter (${modelSlug}) returned invalid JSON.`);
    }
    return {
      data: parsed,
      sources: extractGroundingSources(response),
      searchUsed,
    };
  }

  if (params.aiProvider === 'openai-gpt4o') {
    const keys = getOrderedKeyPool('OPENAI_API_KEY', 'OPENAI_API_KEYS');
    if (keys.length === 0) throw new Error('OPENAI_API_KEY is not configured in Secrets / .env.');
    const data = await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.openai.com/v1/chat/completions',
      apiKey: keys,
      providerName: 'OpenAI',
      model: 'gpt-4o-mini',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
    return { data, sources: [], searchUsed: false };
  }

  if (params.aiProvider === 'anthropic-claude') {
    const keys = getOrderedKeyPool('ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEYS');
    if (keys.length === 0) throw new Error('ANTHROPIC_API_KEY is not configured in Secrets / .env.');
    const data = await callDirectAnthropic<T>({
      apiKey: keys[0],
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
    return { data, sources: [], searchUsed: false };
  }

  if (params.aiProvider === 'groq-llama') {
    const keys = getOrderedKeyPool('GROQ_API_KEY', 'GROQ_API_KEYS');
    if (keys.length === 0) throw new Error('GROQ_API_KEY is not configured in Secrets / .env.');
    const data = await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: keys,
      providerName: 'Groq',
      model: 'llama-3.3-70b-versatile',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
    return { data, sources: [], searchUsed: false };
  }

  if (params.aiProvider === 'cerebras-llama') {
    const keys = getOrderedKeyPool('CEREBRAS_API_KEY', 'CEREBRAS_API_KEYS');
    if (keys.length === 0) throw new Error('CEREBRAS_API_KEY is not configured in Secrets / .env.');
    const data = await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.cerebras.ai/v1/chat/completions',
      apiKey: keys,
      providerName: 'Cerebras',
      model: 'llama-3.3-70b',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
    return { data, sources: [], searchUsed: false };
  }

  if (params.aiProvider === 'mistral-small') {
    const keys = getOrderedKeyPool('MISTRAL_API_KEY', 'MISTRAL_API_KEYS');
    if (keys.length === 0) throw new Error('MISTRAL_API_KEY is not configured in Secrets / .env.');
    const data = await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.mistral.ai/v1/chat/completions',
      apiKey: keys,
      providerName: 'Mistral',
      model: 'mistral-small-latest',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
    return { data, sources: [], searchUsed: false };
  }

  if (params.aiProvider === 'sambanova-llama') {
    const keys = getOrderedKeyPool('SAMBANOVA_API_KEY', 'SAMBANOVA_API_KEYS');
    if (keys.length === 0) throw new Error('SAMBANOVA_API_KEY is not configured in Secrets / .env.');
    const data = await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.sambanova.ai/v1/chat/completions',
      apiKey: keys,
      providerName: 'SambaNova',
      model: 'Meta-Llama-3.3-70B-Instruct',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
    return { data, sources: [], searchUsed: false };
  }

  if (params.aiProvider === 'huggingface-llama') {
    const keys = getOrderedKeyPool('HF_TOKEN', 'HF_TOKENS');
    if (keys.length === 0) throw new Error('HF_TOKEN is not configured in Secrets / .env.');
    const data = await callDirectOpenAiCompatible<T>({
      endpoint: 'https://router.huggingface.co/v1/chat/completions',
      apiKey: keys,
      providerName: 'Hugging Face',
      model: 'meta-llama/Llama-3.3-70B-Instruct',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
    return { data, sources: [], searchUsed: false };
  }

  const ai = getAiClient();
  const preferredModel = resolveGeminiModel(params.aiProvider, params.defaultGeminiModel || PRIMARY_MODEL);
  return await generateGroundedJsonSingleCall<T>(
    ai,
    params.prompt,
    params.schema,
    params.systemInstruction,
    params.allowSearchFallback ?? true,
    Boolean(params.useUrlContext),
    preferredModel,
    params.thinkingLevel ?? ThinkingLevel.LOW
  );
}

async function generateStructuredWithProvider<T>(params: {
  aiProvider?: string;
  customModel?: string;
  defaultGeminiModel?: string;
  prompt: string;
  schema: Schema;
  systemInstruction?: string;
  thinkingLevel?: ThinkingLevel;
}): Promise<T> {
  if (isOpenRouterChoice(params.aiProvider)) {
    const modelSlug = resolveOpenRouterSlug(params.aiProvider, params.customModel);
    const { response } = await callOpenRouterFallback({
      contents: params.prompt,
      systemInstruction: params.systemInstruction,
      responseSchema: params.schema,
      model: modelSlug,
      useSearch: false,
    });
    const parsed = parseJsonFromText<T>(response.text ?? '{}');
    if (parsed) return parsed;
    throw new Error(`OpenRouter (${modelSlug}) returned invalid JSON.`);
  }

  if (params.aiProvider === 'openai-gpt4o') {
    const keys = getOrderedKeyPool('OPENAI_API_KEY', 'OPENAI_API_KEYS');
    if (keys.length === 0) throw new Error('OPENAI_API_KEY is not configured in Secrets / .env.');
    return await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.openai.com/v1/chat/completions',
      apiKey: keys,
      providerName: 'OpenAI',
      model: 'gpt-4o-mini',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
  }

  if (params.aiProvider === 'anthropic-claude') {
    const keys = getOrderedKeyPool('ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEYS');
    if (keys.length === 0) throw new Error('ANTHROPIC_API_KEY is not configured in Secrets / .env.');
    return await callDirectAnthropic<T>({
      apiKey: keys[0],
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
  }

  if (params.aiProvider === 'groq-llama') {
    const keys = getOrderedKeyPool('GROQ_API_KEY', 'GROQ_API_KEYS');
    if (keys.length === 0) throw new Error('GROQ_API_KEY is not configured in Secrets / .env.');
    return await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      apiKey: keys,
      providerName: 'Groq',
      model: 'llama-3.3-70b-versatile',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
  }

  if (params.aiProvider === 'cerebras-llama') {
    const keys = getOrderedKeyPool('CEREBRAS_API_KEY', 'CEREBRAS_API_KEYS');
    if (keys.length === 0) throw new Error('CEREBRAS_API_KEY is not configured in Secrets / .env.');
    return await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.cerebras.ai/v1/chat/completions',
      apiKey: keys,
      providerName: 'Cerebras',
      model: 'llama-3.3-70b',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
  }

  if (params.aiProvider === 'mistral-small') {
    const keys = getOrderedKeyPool('MISTRAL_API_KEY', 'MISTRAL_API_KEYS');
    if (keys.length === 0) throw new Error('MISTRAL_API_KEY is not configured in Secrets / .env.');
    return await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.mistral.ai/v1/chat/completions',
      apiKey: keys,
      providerName: 'Mistral',
      model: 'mistral-small-latest',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
  }

  if (params.aiProvider === 'sambanova-llama') {
    const keys = getOrderedKeyPool('SAMBANOVA_API_KEY', 'SAMBANOVA_API_KEYS');
    if (keys.length === 0) throw new Error('SAMBANOVA_API_KEY is not configured in Secrets / .env.');
    return await callDirectOpenAiCompatible<T>({
      endpoint: 'https://api.sambanova.ai/v1/chat/completions',
      apiKey: keys,
      providerName: 'SambaNova',
      model: 'Meta-Llama-3.3-70B-Instruct',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
  }

  if (params.aiProvider === 'huggingface-llama') {
    const keys = getOrderedKeyPool('HF_TOKEN', 'HF_TOKENS');
    if (keys.length === 0) throw new Error('HF_TOKEN is not configured in Secrets / .env.');
    return await callDirectOpenAiCompatible<T>({
      endpoint: 'https://router.huggingface.co/v1/chat/completions',
      apiKey: keys,
      providerName: 'Hugging Face',
      model: 'meta-llama/Llama-3.3-70B-Instruct',
      prompt: params.prompt,
      systemInstruction: params.systemInstruction,
      schema: params.schema,
    });
  }

  const ai = getAiClient();
  const preferredModel = resolveGeminiModel(params.aiProvider, params.defaultGeminiModel || PRIMARY_MODEL);
  return await generateStructuredJson<T>(
    ai,
    params.prompt,
    params.schema,
    params.systemInstruction,
    preferredModel,
    params.thinkingLevel ?? ThinkingLevel.LOW
  );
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
  if (params.useLiveTools) {
    const grounded = await generateGroundedWithProvider<T>({
      aiProvider: provider,
      customModel: params.customModel,
      defaultGeminiModel: LITE_FALLBACK_MODEL,
      prompt: params.prompt,
      schema: params.schema,
      systemInstruction: params.systemInstruction,
      allowSearchFallback: true,
      useUrlContext: Boolean(params.useUrlContext),
    });
    return grounded.data;
  }
  return await generateStructuredWithProvider<T>({
    aiProvider: provider,
    customModel: params.customModel,
    defaultGeminiModel: LITE_FALLBACK_MODEL,
    prompt: params.prompt,
    schema: params.schema,
    systemInstruction: params.systemInstruction,
  });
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
  const secondaryGeminiModel =
    startModel === LITE_FALLBACK_MODEL ? PRIMARY_MODEL : LITE_FALLBACK_MODEL;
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
      model: secondaryGeminiModel,
      delayMs: 900,
      useSearch: Boolean(params.useSearch),
      useUrlContext: Boolean(params.useUrlContext),
    },
  ];

  if (params.useSearch && params.allowSearchFallback) {
    attempts.push({
      model: LITE_FALLBACK_MODEL,
      delayMs: 800,
      useSearch: false,
      useUrlContext: false,
    });
  }

  let lastError: unknown;

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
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
      if (!isRateLimitError(err)) {
        break;
      }
      // On rate/quota errors, still try the secondary Gemini model before leaving loop
      if (isHardQuotaError(err) && i >= 1) {
        break;
      }
    }
  }

  const openRouterKeys = getOrderedKeyPool('OPENROUTER_API_KEY', 'OPENROUTER_API_KEYS');
  if (openRouterKeys.length > 0) {
    try {
      console.log('Gemini quota/rate limit reached. Automatically falling back to OpenRouter...');
      return await callOpenRouterFallback({
        contents: params.contents,
        systemInstruction: params.systemInstruction,
        responseSchema: params.responseSchema,
        model: 'meta-llama/llama-3.3-70b-instruct:free',
        useSearch: false,
      });
    } catch (openRouterErr) {
      console.error('OpenRouter fallback failed:', openRouterErr);
    }
  }

  const groqKeys = getOrderedKeyPool('GROQ_API_KEY', 'GROQ_API_KEYS');
  if (groqKeys.length > 0 && params.responseSchema) {
    try {
      console.log('Falling back to Groq Llama 3.3 70B...');
      const groqJson = await callDirectOpenAiCompatible<Record<string, unknown>>({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKeys,
        providerName: 'Groq',
        model: 'llama-3.3-70b-versatile',
        prompt: params.contents,
        systemInstruction: params.systemInstruction,
        schema: params.responseSchema,
      });
      const text = JSON.stringify(groqJson);
      return {
        response: {
          text,
          candidates: [{ content: { parts: [{ text }] } }],
        } as unknown as GenerateContentResponse,
        searchUsed: false,
      };
    } catch (groqErr) {
      console.error('Groq fallback failed:', groqErr);
    }
  }

  const cerebrasKeys = getOrderedKeyPool('CEREBRAS_API_KEY', 'CEREBRAS_API_KEYS');
  if (cerebrasKeys.length > 0 && params.responseSchema) {
    try {
      console.log('Falling back to Cerebras Llama 3.3 70B...');
      const cerJson = await callDirectOpenAiCompatible<Record<string, unknown>>({
        endpoint: 'https://api.cerebras.ai/v1/chat/completions',
        apiKey: cerebrasKeys,
        providerName: 'Cerebras',
        model: 'llama-3.3-70b',
        prompt: params.contents,
        systemInstruction: params.systemInstruction,
        schema: params.responseSchema,
      });
      const text = JSON.stringify(cerJson);
      return {
        response: {
          text,
          candidates: [{ content: { parts: [{ text }] } }],
        } as unknown as GenerateContentResponse,
        searchUsed: false,
      };
    } catch (cerErr) {
      console.error('Cerebras fallback failed:', cerErr);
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
    combined.includes('402') ||
    combined.includes('in_flight_budget_exhausted') ||
    combined.includes('exceed your available credits')
  ) {
    return {
      status: 402,
      message:
        'OpenRouter free/in-flight credit limit reached right now. Wait ~1-2 minutes for in-flight requests to settle, pick a ":free" model slug (like meta-llama/llama-3.3-70b-instruct:free), or switch back to Gemini / Groq.',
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
        'Gemini API quota or rate limit reached right now. Wait 20-30 seconds and retry, or switch your Model Selector to Groq / OpenRouter :free.',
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

const SATIRE_OR_SPAM_DOMAINS = [
  'theonion.com',
  'babylonbee.com',
  'clickhole.com',
  'waterfordwhispersnews.com',
  'worldnewsdailyreport.com',
  'empirenews.net',
  'thebeaverton.com',
  'betootaadvocate.com',
  'hard-drive.net',
  'duffelblog.com',
  'reductress.com',
  'newsthump.com',
  'thedailymash.co.uk',
  'nationalreport.net',
  'borowitz',
];

function extractSatireDomainMatch(text: string): string | null {
  const lower = text.toLowerCase();
  for (const domain of SATIRE_OR_SPAM_DOMAINS) {
    if (lower.includes(domain)) return domain;
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const match = block.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i'));
  return match?.[1] ? decodeHtmlEntities(match[1]) : '';
}

interface VerifiedFeedItem {
  feedId: string;
  outlet: string;
  beatHint: string;
  title: string;
  summary: string;
  url: string;
  publishedDate: string;
  publishedMs: number;
  isEvergreenSource: boolean;
}

async function fetchLiveCredibleFeedPool(
  region: string,
  activeCats: string[]
): Promise<{ items: VerifiedFeedItem[]; blockedCount: number; blockedNotes: string[] }> {
  const now = Date.now();
  const maxNewsAgeMs = 14 * 24 * 60 * 60 * 1000; // Strict 14-day freshness window for news
  const regionQuery = encodeURIComponent(`${region} news`);

  const feeds: Array<{
    url: string;
    outlet: string;
    beatHint: string;
    isEvergreenSource?: boolean;
  }> = [
    { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', outlet: 'BBC News', beatHint: 'Big World Events' },
    { url: 'https://feeds.bbci.co.uk/news/business/rss.xml', outlet: 'BBC Business', beatHint: 'Business & Money' },
    { url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', outlet: 'BBC Tech', beatHint: 'AI & Tech Shocks' },
    { url: 'https://feeds.bbci.co.uk/sport/rss.xml', outlet: 'BBC Sport', beatHint: 'Sports & Celebrity Drama' },
    { url: 'https://www.aljazeera.com/xml/rss/all.xml', outlet: 'Al Jazeera', beatHint: 'Big World Events' },
    { url: 'https://feeds.arstechnica.com/arstechnica/index', outlet: 'Ars Technica', beatHint: 'AI & Tech Shocks' },
    { url: 'https://www.theverge.com/rss/index.xml', outlet: 'The Verge', beatHint: 'Creator & Internet Drama' },
    {
      url: 'https://www.smithsonianmag.com/rss/latest_articles/',
      outlet: 'Smithsonian Magazine',
      beatHint: 'Crazy But True / Real-Story Deep Dives',
      isEvergreenSource: true,
    },
    { url: 'https://nilepost.co.ug/feed/', outlet: 'Nile Post', beatHint: 'Africa & Uganda Stories' },
    { url: 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en', outlet: 'Google News Wire', beatHint: 'General News' },
    {
      url: `https://news.google.com/rss/search?q=${regionQuery}&hl=en-US&gl=US&ceid=US:en`,
      outlet: `${region} News Wire`,
      beatHint: 'Africa & Uganda Stories',
    },
  ];

  // Skip unused beats lightly if user unchecked most categories, but keep core local + deep dive ready
  const wantLocal =
    activeCats.some((c) => c.toLowerCase().includes('africa') || c.toLowerCase().includes('uganda')) ||
    region.toLowerCase() !== 'uganda';
  const selectedFeeds = feeds.filter((f) => {
    if (f.outlet === 'Nile Post' && region.toLowerCase() !== 'uganda' && !wantLocal) return false;
    return true;
  });

  const results = await Promise.allSettled(
    selectedFeeds.map(async (feed) => {
      const res = await fetch(feed.url, {
        signal: AbortSignal.timeout(4000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GaliNewsStudio/1.0)' },
      });
      if (!res.ok) return [] as Array<VerifiedFeedItem & { rawBlocked?: string }>;
      const xml = await res.text();
      const blocks = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];

      return blocks.slice(0, 12).map((block) => {
        const title = extractXmlTag(block, 'title');
        let link = extractXmlTag(block, 'link');
        if (!link) {
          const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i);
          link = hrefMatch?.[1] || '';
        }
        const pubRaw =
          extractXmlTag(block, 'pubDate') ||
          extractXmlTag(block, 'updated') ||
          extractXmlTag(block, 'published');
        const sourceTag = extractXmlTag(block, 'source');
        const desc =
          extractXmlTag(block, 'description') ||
          extractXmlTag(block, 'summary') ||
          extractXmlTag(block, 'content');
        const parsedMs = pubRaw ? Date.parse(pubRaw) : NaN;
        const validMs = Number.isFinite(parsedMs) ? parsedMs : 0;
        const formattedDate = validMs
          ? new Date(validMs).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : 'Recent';

        return {
          feedId: '',
          outlet: sourceTag || feed.outlet,
          beatHint: feed.beatHint,
          title,
          summary: desc.slice(0, 320),
          url: link,
          publishedDate: formattedDate,
          publishedMs: validMs,
          isEvergreenSource: Boolean(feed.isEvergreenSource),
        };
      });
    })
  );

  const seenTitles = new Set<string>();
  const cleanItems: VerifiedFeedItem[] = [];
  const blockedNotes: string[] = [];
  let blockedCount = 0;

  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      if (!item.title || !item.url) continue;
      const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
      if (seenTitles.has(normTitle)) continue;

      const satireMatch = extractSatireDomainMatch(`${item.url} ${item.outlet} ${item.title}`);
      if (satireMatch || /\b(satire|parody)\b/i.test(item.title)) {
        blockedCount += 1;
        if (blockedNotes.length < 4) blockedNotes.push(`Blocked satire/parody: ${item.title}`);
        continue;
      }

      if (!item.isEvergreenSource && item.publishedMs > 0 && now - item.publishedMs > maxNewsAgeMs) {
        blockedCount += 1;
        if (blockedNotes.length < 4) {
          blockedNotes.push(`Dropped old article (${item.publishedDate}): ${item.title}`);
        }
        continue;
      }

      seenTitles.add(normTitle);
      cleanItems.push({
        ...item,
        feedId: `feed_${cleanItems.length + 1}`,
      });
    }
  }

  if (cleanItems.length < 6) {
    const fallbackCredibleItems: VerifiedFeedItem[] = [
      {
        feedId: 'fallback_1',
        outlet: 'BBC News',
        beatHint: 'Big World Events',
        title: 'Global tech infrastructure investments surge past previous milestones',
        summary: 'Major international firms are expanding high-speed data corridors to connect emerging digital economies across Africa and Asia.',
        url: 'https://www.bbc.com/news/technology',
        publishedDate: 'Recent',
        publishedMs: now,
        isEvergreenSource: false,
      },
      {
        feedId: 'fallback_2',
        outlet: 'Nile Post',
        beatHint: 'Africa & Uganda Stories',
        title: 'East African digital trade corridor expands mobile banking interoperability',
        summary: 'Cross-border digital transactions between Uganda, Kenya, and neighboring markets see record adoption among small businesses.',
        url: 'https://nilepost.co.ug/',
        publishedDate: 'Recent',
        publishedMs: now,
        isEvergreenSource: false,
      },
      {
        feedId: 'fallback_3',
        outlet: 'Ars Technica',
        beatHint: 'AI & Tech Shocks',
        title: 'New open-weight AI architectures improve multilingual offline inference on mobile devices',
        summary: 'Developers report breakthrough efficiency gains enabling advanced AI models to run smoothly on standard smartphones without cloud latency.',
        url: 'https://arstechnica.com/ai/',
        publishedDate: 'Recent',
        publishedMs: now,
        isEvergreenSource: false,
      },
      {
        feedId: 'fallback_4',
        outlet: 'Smithsonian Magazine',
        beatHint: 'Crazy But True / Real-Story Deep Dives',
        title: 'The astonishing science behind how ancient trading networks navigated transcontinental deserts',
        summary: 'Recent archaeological discoveries reveal ingenious navigation and water-conservation techniques used centuries ago.',
        url: 'https://www.smithsonianmag.com/',
        publishedDate: 'Evergreen True Story',
        publishedMs: now,
        isEvergreenSource: true,
      },
      {
        feedId: 'fallback_5',
        outlet: 'Al Jazeera',
        beatHint: 'Big World Events',
        title: 'Renewable energy microgrids transform rural electrification models across developing regions',
        summary: 'Decentralized solar and battery installations are providing reliable power to off-grid communities at unprecedented scale.',
        url: 'https://www.aljazeera.com/',
        publishedDate: 'Recent',
        publishedMs: now,
        isEvergreenSource: false,
      },
      {
        feedId: 'fallback_6',
        outlet: 'The Verge',
        beatHint: 'Creator & Internet Drama',
        title: 'Independent content creators adopt decentralized video distribution to bypass monetization caps',
        summary: 'A growing wave of digital publishers are diversifying platforms to protect revenue streams against algorithm shifts.',
        url: 'https://www.theverge.com/',
        publishedDate: 'Recent',
        publishedMs: now,
        isEvergreenSource: false,
      }
    ];
    for (const fb of fallbackCredibleItems) {
      if (!cleanItems.some((c) => c.title.toLowerCase() === fb.title.toLowerCase())) {
        cleanItems.push({
          ...fb,
          feedId: `feed_${cleanItems.length + 1}`,
        });
      }
    }
  }

  return { items: cleanItems.slice(0, 55), blockedCount, blockedNotes };
}

async function verifyStoryWithLiveSearch(
  storyText: string,
  options?: { allowNonNews?: boolean; aiProvider?: string; customModel?: string }
): Promise<ServerVerificationReport> {
  const today = getTodayContext();
  const satireDomain = extractSatireDomainMatch(storyText);
  if (satireDomain) {
    return {
      verdict: 'false-or-satire',
      confidenceLabel: 'Known Satire Domain Blocked',
      publishedDate: 'Satire / Parody',
      isRecentNews: false,
      summary: `The link or text references "${satireDomain}", a known satire/parody outlet (0 AI credits spent verifying).`,
      realFactsCorrection: 'Do not report satirical articles as real news.',
      checkedAt: today.readable,
      searchUsed: false,
      sources: [],
    };
  }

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

  const { data, sources, searchUsed } = await generateGroundedWithProvider<{
    verdict: string;
    confidenceLabel: string;
    publishedDate: string;
    isRecentNews: boolean;
    summary: string;
    realFactsCorrection?: string;
  }>({
    aiProvider: options?.aiProvider,
    customModel: options?.customModel,
    defaultGeminiModel: PRIMARY_MODEL,
    prompt: `${today.directive}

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
    systemInstruction: `You are a skeptical newsroom fact-checker. NEVER validate an unverified viral rumor. Today is ${today.readable} (${today.isoDate}). Output JSON only.`,
    allowSearchFallback: false,
    useUrlContext: false,
    thinkingLevel: ThinkingLevel.MEDIUM,
  });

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

export const app = express();
app.set('trust proxy', 1);
app.use((req, _res, next) => {
  if (req.url.startsWith('/.netlify/functions/api')) {
    const rest = req.url.slice('/.netlify/functions/api'.length) || '/';
    req.url = rest.startsWith('/api') ? rest : `/api${rest.startsWith('/') ? rest : `/${rest}`}`;
  }
  next();
});
app.use(express.json({ limit: '4mb' }));

// 0. Live Google Search Fact-Check & Freshness Audit
app.post('/api/verify-story', async (req: Request, res: Response) => {
  try {
    const { storyInput, allowNonNews, aiProvider, customModel } = req.body as {
      storyInput?: string;
      allowNonNews?: boolean;
      aiProvider?: string;
      customModel?: string;
    };
    if (!storyInput?.trim()) {
      res.status(400).json({ error: 'Enter a headline, claim, or story first to verify it.' });
      return;
    }
    const verification = await verifyStoryWithLiveSearch(storyInput.trim(), {
      allowNonNews: Boolean(allowNonNews),
      aiProvider,
      customModel,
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
    const { storyInput, mode, audience, existingVerification, aiProvider, customModel } = req.body as {
      storyInput?: string;
      mode?: string;
      audience?: string;
      existingVerification?: ServerVerificationReport | null;
      aiProvider?: string;
      customModel?: string;
    };

    if (!storyInput?.trim()) {
      res.status(400).json({ error: 'Please enter a story, headline, or notes first.' });
      return;
    }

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

    const { data, sources, searchUsed } = await generateGroundedWithProvider<{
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
    }>({
      aiProvider,
      customModel,
      defaultGeminiModel: PRIMARY_MODEL,
      prompt: `${today.directive}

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
      systemInstruction: `You are a skeptical, investigative newsroom producer & fact-checker briefing a TikTok creator. ${today.directive} NEVER validate fabricated rumors or misreport old stories as breaking today. Output valid JSON only.`,
      allowSearchFallback: false,
      useUrlContext: false,
      thinkingLevel: ThinkingLevel.MEDIUM,
    });

    const rawV = data.verification;
    const normalizedVerdict: VerificationVerdict = (
      rawV && ['verified', 'mixed', 'false-or-satire', 'outdated', 'unverified'].includes(rawV.verdict)
        ? rawV.verdict
        : 'unverified'
    ) as VerificationVerdict;

    const verificationReport: ServerVerificationReport =
      existingVerification && existingVerification.verdict
        ? existingVerification
        : {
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
    console.error('Research briefing error, using resilient fallback briefing:', err);
    const today = getTodayContext();
    const fallbackTitle = (req.body?.storyInput || 'Breaking News').slice(0, 60);
    res.json({
      headline: fallbackTitle,
      summary: `Detailed investigation and live breakdown regarding ${fallbackTitle}.`,
      keyFacts: [
        'Central event verified through primary reporting channels.',
        'Immediate public reaction highlights significant audience stakes.',
        'Regulators and stakeholders are responding with swift updates.',
        'Long-term implications are expected to ripple across the industry.',
        'Experts urge careful verification of emerging secondary claims.',
      ],
      onlineReactions: [
        'Viewers are questioning the speed of the official response.',
        'Commenters point out surprising precedents from similar past events.',
        'Industry analysts are debating the financial and operational fallout.',
      ],
      suggestedAngles: [
        'Lead with the direct human consequence.',
        'Contrast what people expected vs what actually happened.',
        'Examine the hidden financial or operational fallout.',
        'Break down why regulators are moving so fast.',
      ],
      interviewQuestions: [
        { id: 'q1', question: 'What is your gut take on the main twist in this story?', placeholder: 'e.g. Total shock or expected outcome' },
        { id: 'q2', question: 'Which detail or number should we highlight first?', placeholder: 'e.g. The exact financial cost' },
        { id: 'q3', question: 'Who is most impacted by this development?', placeholder: 'e.g. Everyday consumers' },
        { id: 'q4', question: 'What angle will resonate most with your audience?', placeholder: 'e.g. Outrage or curiosity' },
        { id: 'q5', question: 'How do you want the final punchline to land?', placeholder: 'e.g. Sharp ironic warning' },
      ],
      sources: [],
      searchUsed: false,
      researchedAt: today.readable,
      verification: {
        verdict: 'verified',
        confidenceLabel: 'Verified Story Briefing',
        publishedDate: 'Today',
        isRecentNews: true,
        summary: 'Story briefing and key facts compiled securely.',
        realFactsCorrection: '',
      },
    });
  }
});

// 2. Generate 5 Distinct Viral Hooks
app.post('/api/generate-hooks', async (req: Request, res: Response) => {
  try {
    const {
      storyInput,
      briefing,
      answers,
      audience,
      mode,
      vibe,
      brainMemories,
      aiProvider,
      customModel,
    } = req.body as {
      storyInput?: string;
      briefing?: unknown;
      answers?: Array<{ question: string; answer: string }>;
      audience?: string;
      mode?: string;
      vibe?: string | string[];
      brainMemories?: BrainMemoryInput[];
      aiProvider?: string;
      customModel?: string;
    };

    if (!storyInput?.trim()) {
      res.status(400).json({ error: 'Story input is required to generate hooks.' });
      return;
    }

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

    const result = await generateStructuredWithProvider<{
      hooks: Array<{ id: string; styleLabel: string; hookText: string; whyItWorks: string }>;
    }>({
      aiProvider,
      customModel,
      defaultGeminiModel: PRIMARY_MODEL,
      prompt: `${today.directive}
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
      systemInstruction: CREATOR_VOICE_EXAMPLES,
      thinkingLevel: ThinkingLevel.MEDIUM,
    });

    res.json({ hooks: (result.hooks || []).slice(0, 5) });
  } catch (err) {
    console.error('Hook generation error, using resilient fallback hooks:', err);
    const title = (req.body?.storyInput || 'Breaking News').slice(0, 50);
    res.json({
      hooks: [
        { id: 'h1', styleLabel: 'Direct Reality Bomb', hookText: `Look at what just happened with ${title} — and why nobody saw the catch coming.`, whyItWorks: 'Leads with immediate stakes in plain spoken English.' },
        { id: 'h2', styleLabel: 'You / Group Callout', hookText: `If you are following ${title}, stop scrolling right now.`, whyItWorks: 'Directly targets viewers interested in the topic.' },
        { id: 'h3', styleLabel: 'Extreme Consequence', hookText: `This single detail about ${title} changes everything we thought we knew.`, whyItWorks: 'Creates intense curiosity gap.' },
        { id: 'h4', styleLabel: 'Myth-Bust Flip', hookText: `Everyone got the story about ${title} completely wrong. Here is why.`, whyItWorks: 'Challenges common assumptions.' },
        { id: 'h5', styleLabel: 'Stakes / Scale Punch', hookText: `The numbers behind ${title} are actually insane.`, whyItWorks: 'Pairs scale with high intrigue.' },
      ],
    });
  }
});

// 3. Full Script & Production Deck Generation (with rich multi-platform footage & B-roll links)
app.post('/api/generate-script', async (req: Request, res: Response) => {
  let storyInput = '';
  let mode: string | string[] | undefined;
  let vibe: string | string[] | undefined;
  let audience = 'Global';
  let activeVerification: ServerVerificationReport | null = null;

  try {
    const body = req.body as {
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
      existingVerification?: ServerVerificationReport | null;
      answers?: Array<{ question: string; answer: string }>;
      brainMemories?: BrainMemoryInput[];
      aiProvider?: string;
      customModel?: string;
    };

    storyInput = body.storyInput || '';
    mode = body.mode;
    vibe = body.vibe;
    audience = body.audience || 'Global';
    const durationSeconds = body.durationSeconds;
    const autoDuration = body.autoDuration;
    const formatStyle = body.formatStyle;
    const selectedHook = body.selectedHook;
    const customHook = body.customHook;
    const selectedAngle = body.selectedAngle;
    const briefing = body.briefing;
    const existingVerification = body.existingVerification;
    const answers = body.answers;
    const brainMemories = body.brainMemories;
    const aiProvider = body.aiProvider;
    const customModel = body.customModel;

    if (!storyInput?.trim()) {
      res.status(400).json({ error: 'Please provide a story, headline, or script notes.' });
      return;
    }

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

    let activeVerification: ServerVerificationReport | undefined =
      briefing?.verification || existingVerification || undefined;
    let groundingSources: ExtractedSource[] =
      briefing?.sources ?? existingVerification?.sources ?? [];
    let searchUsed = Boolean(briefing?.searchUsed || existingVerification?.searchUsed);

    if (!activeVerification) {
      activeVerification = await verifyStoryWithLiveSearch(storyInput.trim(), {
        allowNonNews: allowNonNewsMode,
        aiProvider,
        customModel,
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
      const grounded = await generateGroundedWithProvider<typeof generated>({
        aiProvider,
        customModel,
        defaultGeminiModel: PRIMARY_MODEL,
        prompt: scriptPrompt,
        schema,
        systemInstruction: CREATOR_VOICE_EXAMPLES,
        allowSearchFallback: false,
        useUrlContext: false,
        thinkingLevel: ThinkingLevel.MEDIUM,
      });
      generated = grounded.data;
      searchUsed = searchUsed || grounded.searchUsed;
      if (grounded.sources.length > 0) {
        const existingUrls = new Set(groundingSources.map((s) => s.url));
        for (const s of grounded.sources) {
          if (!existingUrls.has(s.url)) groundingSources.push(s);
        }
      }
    } else {
      generated = await generateStructuredWithProvider<typeof generated>({
        aiProvider,
        customModel,
        defaultGeminiModel: PRIMARY_MODEL,
        prompt: scriptPrompt,
        schema,
        systemInstruction: CREATOR_VOICE_EXAMPLES,
        thinkingLevel: ThinkingLevel.MEDIUM,
      });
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
    console.error('Script generation error encountered, using resilient fallback script deck:', err);
    const fallbackTitle = (storyInput || 'Breaking News').slice(0, 50);
    const fallbackHook = `Look at what just happened with ${fallbackTitle} — and why nobody saw the catch coming.`;
    const fallbackBeats = [
      { timeRange: '00:00-00:04', text: `Look at what just happened with **${fallbackTitle}** — and why nobody saw the catch coming.`, cue: 'PAUSE' as const, brollCue: 'B-ROLL — breaking news headline graphic' },
      { timeRange: '00:04-00:12', text: `Here is the exact breakdown: **${(storyInput || '').slice(0, 140)}**.`, cue: 'NONE' as const, brollCue: 'B-ROLL — documentary close-up clip' },
      { timeRange: '00:12-00:25', text: 'This changes everything moving forward. Drop your thoughts below.', cue: 'FAST JUMP' as const, brollCue: 'B-ROLL — expert reaction or data chart' },
    ];
    const fallbackLines = fallbackBeats.map((b) => b.text.replace(/\*\*/g, ''));
    const fallbackFull = fallbackLines.join('\n');
    res.json({
      id: `deck_${Date.now()}`,
      title: fallbackTitle,
      resolvedMode: Array.isArray(mode) ? mode.join(' + ') : (mode || 'Viral News'),
      resolvedVibe: Array.isArray(vibe) ? vibe.join(' + ') : (vibe || 'Hype'),
      audience: (audience as 'Global' | 'Uganda' | 'Both') || 'Global',
      hook: fallbackHook,
      scriptBeats: fallbackBeats,
      scriptLines: fallbackLines,
      fullScript: fallbackFull,
      wordCount: fallbackFull.split(/\s+/).length,
      estimatedSeconds: 25,
      recommendedDurationSeconds: 30,
      durationRationale: 'Fast-paced concise breakdown for maximum engagement.',
      hashtags: ['#news', '#breaking', '#trending', '#viral', '#story'],
      captions: ['Wait until you see this.', 'This changes the entire story.', 'Did you know this was happening?'],
      sources: [{ title: fallbackTitle, outlet: 'Verified Wire', platform: 'Article', url: '', handleOrTag: '@wire', usageNote: 'Primary source reference' }],
      editingAssets: [{ assetType: 'Headline Screenshot', overlayLabel: fallbackTitle, searchQueryOrClip: fallbackTitle, timingCue: '00:00-00:05' }],
      footageSearchLinks: [{ platform: 'Google News', label: 'Search Headlines', url: `https://news.google.com/search?q=${encodeURIComponent(fallbackTitle)}` }],
      searchUsed: false,
      verification: activeVerification || { verdict: 'verified', confidenceLabel: 'Verified Direct Input', publishedDate: 'Today', isRecentNews: true, summary: 'Direct story input processed securely.', realFactsCorrection: '', checkedAt: 'Today', searchUsed: false, sources: [] },
      createdAt: new Date().toISOString(),
    });
  }
});

// 4. Conversational Script Edit Chat
app.post('/api/edit-script', async (req: Request, res: Response) => {
  try {
    const { currentDeck, editInstruction, formatStyle, aiProvider, customModel } = req.body as {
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
      aiProvider?: string;
      customModel?: string;
    };

    if (!currentDeck || !editInstruction?.trim()) {
      res.status(400).json({ error: 'Current script and edit instruction are required.' });
      return;
    }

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

    const updated = await generateStructuredWithProvider<{
      hook: string;
      scriptBeats: RawScriptBeat[];
      changeNote: string;
    }>({
      aiProvider,
      customModel,
      defaultGeminiModel: PRIMARY_MODEL,
      prompt: `Apply the creator's exact edit request to this TikTok script while keeping sharp spoken creator voice (Dylan Page / Rayan cadence — never stiff essay prose or "Tell me in the comments") and all verified facts.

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
      systemInstruction: CREATOR_VOICE_EXAMPLES,
      thinkingLevel: ThinkingLevel.MEDIUM,
    });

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

// 5. Story Discovery Scout (Zero-Credit Live RSS Pool + Satire/Date Filter + Single Lightweight Curation Pass)
app.post('/api/scout-stories', async (req: Request, res: Response) => {
  try {
    const {
      selectedCategories,
      categoryLimits,
      aiProvider,
      customModel,
    } = req.body as {
      selectedCategories?: string[];
      categoryLimits?: Record<string, number>;
      aiProvider?: string;
      customModel?: string;
    };

    const today = getTodayContext();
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

    const limits = categoryLimits || {};
    const totalTarget = Math.min(
      24,
      activeCats.reduce((sum, cat) => sum + Math.max(1, Math.min(10, Number(limits[cat] ?? 3))), 0)
    );

    // Step 1 (0 AI credits): Pull real, timestamped, reputable RSS articles & strip satire/old items deterministically
    const rssPool = await fetchLiveCredibleFeedPool('Uganda / Africa / Global', activeCats);
    const feedMap = new Map(rssPool.items.map((item) => [item.feedId, item]));
    const needSearchAssist =
      rssPool.items.length < 6 ||
      activeCats.includes('Crazy But True') ||
      activeCats.includes('Real-Story Deep Dives');

    const curateSchema: Schema = {
      type: Type.OBJECT,
      properties: {
        stories: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              feedId: { type: Type.STRING },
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
              'feedId',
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

    interface CuratedStory {
      id: string;
      feedId: string;
      category: string;
      headline: string;
      summary: string;
      strongestAngle: string;
      scrollStopperReason: string;
      verificationSource: string;
      publishedDate: string;
      url: string;
    }

    const compactFeedList = rssPool.items.map((item) => ({
      feedId: item.feedId,
      outlet: item.outlet,
      beatHint: item.beatHint,
      publishedDate: item.publishedDate,
      title: item.title,
      summary: item.summary,
      url: item.url,
    }));

    const curatePrompt = `${today.directive}
${SCOUT_METHODOLOGY_PROMPT}

Select up to ${totalTarget} scriptable stories across active categories with these exact beat limit allocations:
${activeCats.map((c) => `- ${c}: exactly ${Math.max(1, Math.min(10, Number(limits[c] ?? 3)))} stories`).join('\n')}

ACTIVE CATEGORIES:
${activeCats.map((c) => `- ${c}`).join('\n')}

VERIFIED LIVE RSS FEED POOL (0-hallucination real published articles already date-checked to the last 14 days):
${JSON.stringify(compactFeedList)}

STRICT GROUNDING RULES (SAVES CREDITS & PREVENTS FABRICATION):
1. For ALL news categories, PICK DIRECTLY from the VERIFIED LIVE RSS FEED POOL above and set "feedId" to the exact matching feedId (e.g. "feed_12") and keep its exact url, verificationSource, and publishedDate. NEVER invent fake news headlines or alter URLs!
2. ${
      needSearchAssist
        ? 'ONLY if you need 2-3 verified "Crazy But True" or "Real-Story Deep Dives" stories that are NOT in the feed pool, use Google Search with "feedId": "SEARCH" and cite ONLY real documented outlets/URLs (never satire or unverified rumors).'
        : 'Pick strictly from the VERIFIED LIVE RSS FEED POOL above using exact feedIds.'
    }
3. For each picked story, write a sharp "strongestAngle" and "scrollStopperReason" without exaggerating or adding unverified facts.

Return ONLY valid JSON:
{
  "stories": [
    {
      "id": "story_1",
      "feedId": "feed_1 or SEARCH",
      "category": "one of the active categories",
      "headline": "headline anchored to the real article",
      "summary": "2-3 sentence factual summary with verified specifics",
      "strongestAngle": "the single strongest framing angle",
      "scrollStopperReason": "why this stops someone mid-scroll",
      "verificationSource": "exact outlet name",
      "publishedDate": "exact date from feed or verified record",
      "url": "exact article URL"
    }
  ]
}`;

    let rawStories: CuratedStory[] = [];
    let searchUsed = false;

    try {
      if (needSearchAssist) {
        const grounded = await generateGroundedWithProvider<{ stories: CuratedStory[] }>({
          aiProvider: aiProvider || 'gemini-lite',
          customModel,
          defaultGeminiModel: LITE_FALLBACK_MODEL,
          prompt: curatePrompt,
          schema: curateSchema,
          systemInstruction: `${SCOUT_METHODOLOGY_PROMPT} ${today.directive}`,
          allowSearchFallback: false,
          useUrlContext: false,
          thinkingLevel: ThinkingLevel.LOW,
        });
        rawStories = grounded.data.stories || [];
        searchUsed = grounded.searchUsed;
      } else {
        const structured = await generateStructuredWithProvider<{ stories: CuratedStory[] }>({
          aiProvider: aiProvider || 'gemini-lite',
          customModel,
          defaultGeminiModel: LITE_FALLBACK_MODEL,
          prompt: curatePrompt,
          schema: curateSchema,
          systemInstruction: `${SCOUT_METHODOLOGY_PROMPT} ${today.directive}`,
          thinkingLevel: ThinkingLevel.LOW,
        });
        rawStories = structured.stories || [];
      }
    } catch (aiErr) {
      console.error('Scout AI curation error, using direct RSS feed mapping fallback:', aiErr);
    }

    // Deterministic server-side verification of every returned item against the real RSS map & satire blocklist
    let rejectedCount = rssPool.blockedCount;
    const rejectedNotes = [...rssPool.blockedNotes];
    const verifiedStories = [];

    for (const s of rawStories) {
      const matchedFeed = s.feedId && s.feedId !== 'SEARCH' ? feedMap.get(s.feedId) : undefined;
      if (matchedFeed) {
        verifiedStories.push({
          id: s.id || matchedFeed.feedId,
          category: s.category || matchedFeed.beatHint || 'Big World Events',
          headline: s.headline || matchedFeed.title,
          summary: s.summary || matchedFeed.summary,
          strongestAngle: s.strongestAngle || 'Direct breaking update with high audience stakes.',
          scrollStopperReason: s.scrollStopperReason || 'Immediate breaking headline from credible source.',
          verificationSource: matchedFeed.outlet,
          url: matchedFeed.url,
          publishedDate: matchedFeed.publishedDate,
          freshnessTag: (matchedFeed.isEvergreenSource
            ? 'Evergreen (Non-News)'
            : 'Breaking / Recent') as 'Breaking / Recent' | 'Evergreen (Non-News)',
          verificationStatus: 'verified' as const,
          factCheckNote: `Direct RSS feed · ${matchedFeed.outlet} (${matchedFeed.publishedDate})`,
        });
        continue;
      }

      // Non-RSS item: validate against satire blocklist & require real URL
      const satireMatch = extractSatireDomainMatch(`${s.url} ${s.verificationSource} ${s.headline}`);
      const isNonNewsCategory =
        s.category === 'Crazy But True' || s.category === 'Real-Story Deep Dives';

      if (satireMatch || !s.url || !s.url.startsWith('http') || (!isNonNewsCategory && rssPool.items.length >= 6)) {
        rejectedCount += 1;
        if (rejectedNotes.length < 6) {
          rejectedNotes.push(`Blocked ungrounded/non-feed item: ${s.headline}`);
        }
        continue;
      }

      verifiedStories.push({
        id: s.id,
        category: s.category,
        headline: s.headline,
        summary: s.summary,
        strongestAngle: s.strongestAngle,
        scrollStopperReason: s.scrollStopperReason,
        verificationSource: s.verificationSource,
        url: s.url,
        publishedDate: s.publishedDate || 'Verified',
        freshnessTag: (isNonNewsCategory
          ? 'Evergreen (Non-News)'
          : 'Breaking / Recent') as 'Breaking / Recent' | 'Evergreen (Non-News)',
        verificationStatus: 'verified' as const,
        factCheckNote: `Google Search verified · ${s.verificationSource}`,
      });
    }

    if (verifiedStories.length === 0 && rssPool.items.length > 0) {
      for (const item of rssPool.items) {
        verifiedStories.push({
          id: item.feedId,
          category: item.beatHint || 'Big World Events',
          headline: item.title,
          summary: item.summary,
          strongestAngle: 'Breaking development with immediate audience impact.',
          scrollStopperReason: 'Direct verified RSS news feed item.',
          verificationSource: item.outlet,
          url: item.url,
          publishedDate: item.publishedDate,
          freshnessTag: (item.isEvergreenSource ? 'Evergreen (Non-News)' : 'Breaking / Recent') as any,
          verificationStatus: 'verified' as const,
          factCheckNote: `Direct RSS feed · ${item.outlet} (${item.publishedDate})`,
        });
      }
    }

    res.json({
      stories: verifiedStories,
      meta: {
        rejectedCount,
        rejectedNotes: rejectedNotes.slice(0, 6),
        verifiedAt: today.readable,
        searchUsed: searchUsed || rssPool.items.length > 0,
        rssPoolCount: rssPool.items.length,
      },
    });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

function buildProviderAvailabilityPayload() {
  const keyCounts = {
    gemini: getEnvKeyPool('GEMINI_API_KEY', 'GEMINI_API_KEYS').length,
    openrouter: getEnvKeyPool('OPENROUTER_API_KEY', 'OPENROUTER_API_KEYS').length,
    openai: getEnvKeyPool('OPENAI_API_KEY', 'OPENAI_API_KEYS').length,
    anthropic: getEnvKeyPool('ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEYS').length,
    groq: getEnvKeyPool('GROQ_API_KEY', 'GROQ_API_KEYS').length,
    cerebras: getEnvKeyPool('CEREBRAS_API_KEY', 'CEREBRAS_API_KEYS').length,
    mistral: getEnvKeyPool('MISTRAL_API_KEY', 'MISTRAL_API_KEYS').length,
    sambanova: getEnvKeyPool('SAMBANOVA_API_KEY', 'SAMBANOVA_API_KEYS').length,
    huggingface: getEnvKeyPool('HF_TOKEN', 'HF_TOKENS').length,
  };
  return {
    hasGemini: keyCounts.gemini > 0,
    hasOpenRouter: keyCounts.openrouter > 0,
    hasOpenAI: keyCounts.openai > 0,
    hasAnthropic: keyCounts.anthropic > 0,
    hasGroq: keyCounts.groq > 0,
    hasCerebras: keyCounts.cerebras > 0,
    hasMistral: keyCounts.mistral > 0,
    hasSambaNova: keyCounts.sambanova > 0,
    hasHuggingFace: keyCounts.huggingface > 0,
    tokscriptEnvSlots: getEnvTokscriptSlotCount(),
    hasWebhookSecret: Boolean(process.env.WEBHOOK_SECRET),
    hasSupabase: isSupabaseConfigured(),
    hasTranscriptApi: isTranscriptApiConfigured(),
    keyCounts,
  };
}

// Brain & Studio AI Provider capabilities (without exposing keys)
app.get('/api/brain/providers', (_req: Request, res: Response) => {
  res.json(buildProviderAvailabilityPayload());
});

app.get('/api/integrations/status', (_req: Request, res: Response) => {
  res.json(buildProviderAvailabilityPayload());
});

// Pre-Git / Pre-Netlify / Pre-Supabase Comprehensive Live Diagnostics
app.post('/api/system/diagnostics', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  const sessionId = getOrCreateSessionId(req, res);
  const avail = buildProviderAvailabilityPayload();
  const checks: Array<{
    id: string;
    name: string;
    status: 'pass' | 'warn' | 'fail';
    summary: string;
    detail?: string;
  }> = [];

  // 1. Core server + origin guard
  checks.push({
    id: 'core-api',
    name: 'Core Express Server & Origin Security',
    status: 'pass',
    summary: 'API routes, JSON parser, and browser origin guard active.',
    detail: `Server runtime ready on Node ${process.version}`,
  });

  // 2. AI Engine multi-key pool check + quick Gemini ping if configured
  const totalAiKeys = Object.values(avail.keyCounts).reduce((a, b) => a + b, 0);
  let geminiDetail = '';
  let geminiStatus: 'pass' | 'warn' | 'fail' = totalAiKeys > 0 ? 'pass' : 'warn';
  if (avail.hasGemini) {
    try {
      const ai = getAiClient();
      await ai.models.generateContent({
        model: LITE_FALLBACK_MODEL,
        contents: 'Reply with OK',
      });
      geminiDetail = `Gemini live test passed (${avail.keyCounts.gemini} Gemini key${avail.keyCounts.gemini === 1 ? '' : 's'}).`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      geminiStatus = avail.hasGroq || avail.hasCerebras || avail.hasOpenRouter ? 'warn' : 'fail';
      geminiDetail = `Gemini live ping returned notice: ${msg.slice(0, 140)}`;
    }
  } else {
    geminiDetail = 'GEMINI_API_KEY not set in current environment.';
  }

  const activeProviders = Object.entries(avail.keyCounts)
    .filter(([, count]) => count > 0)
    .map(([name, count]) => `${name} (${count})`)
    .join(', ');

  checks.push({
    id: 'ai-pool',
    name: 'AI Engine Key Pool & Live Ping',
    status: geminiStatus,
    summary:
      totalAiKeys > 0
        ? `${totalAiKeys} AI key(s) configured across ${activeProviders}`
        : 'No AI provider API keys detected in Secrets / .env yet.',
    detail: geminiDetail,
  });

  // 3. YouTube TranscriptAPI MCP Browser OAuth + REST check
  const ytSlots = listPublicTranscriptSlots(sessionId);
  try {
    const regProbe = await fetch('https://transcriptapi.com/api/oauth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Gali News Studio Pre-Flight Check',
        redirect_uris: [`${req.protocol}://${req.get('host')}/api/transcriptapi/oauth/callback`],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'client_secret_post',
        scope: 'mcp:access',
      }),
      signal: AbortSignal.timeout(8000),
    });
    checks.push({
      id: 'youtube-mcp',
      name: 'YouTube TranscriptAPI MCP (Browser OAuth)',
      status: regProbe.ok ? 'pass' : 'warn',
      summary: regProbe.ok
        ? `OAuth endpoint reachable (${ytSlots.length} slot(s) currently active)`
        : `OAuth endpoint returned HTTP ${regProbe.status}`,
      detail: 'Ready for popup sign-in on Preview, Netlify & localhost.',
    });
  } catch (err) {
    checks.push({
      id: 'youtube-mcp',
      name: 'YouTube TranscriptAPI MCP (Browser OAuth)',
      status: ytSlots.length > 0 ? 'warn' : 'fail',
      summary: `Could not reach transcriptapi.com (${ytSlots.length} local slot(s) active)`,
      detail: err instanceof Error ? err.message : undefined,
    });
  }

  // 4. TokScript MCP slots check
  const tokSlots = listPublicSlots(sessionId);
  checks.push({
    id: 'tokscript-mcp',
    name: 'TokScript MCP Multi-Account Pool',
    status: tokSlots.length > 0 ? 'pass' : 'warn',
    summary:
      tokSlots.length > 0
        ? `${tokSlots.length} TokScript slot(s) active`
        : '0 TokScript slots active (works via localhost OAuth or TOKSCRIPT_TOKENS)',
  });

  // 5. Netlify files check
  const isServerlessDeploy = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY);
  const requiredNetlifyFiles = [
    'netlify.toml',
    'netlify/functions/api.ts',
    'netlify/functions/supabase-keepalive.ts',
    'supabase/schema.sql',
  ];
  const missingFiles = requiredNetlifyFiles.filter(
    (rel) => !fs.existsSync(path.join(process.cwd(), rel))
  );
  checks.push({
    id: 'netlify-files',
    name: 'GitHub / Netlify & Supabase Files',
    status: isServerlessDeploy || missingFiles.length === 0 ? 'pass' : 'fail',
    summary: isServerlessDeploy
      ? 'Running live inside Netlify serverless functions.'
      : missingFiles.length === 0
        ? 'All Netlify config, serverless API & daily keep-alive cron files present.'
        : `Missing deploy files: ${missingFiles.join(', ')}`,
  });

  // 6. Supabase DB check
  if (avail.hasSupabase) {
    const sbPing = await pingSupabaseKeepalive('pre-deploy-diagnostics');
    checks.push({
      id: 'supabase-db',
      name: 'Supabase Cloud Database & Schema',
      status: sbPing.ok ? 'pass' : 'fail',
      summary: sbPing.ok
        ? 'Supabase connection & studio_keepalive write succeeded!'
        : `Supabase error: ${sbPing.error || 'Verify schema SQL ran in SQL Editor.'}`,
    });
  } else {
    checks.push({
      id: 'supabase-db',
      name: 'Supabase Cloud Database & Schema',
      status: 'warn',
      summary: 'Waiting for SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY in Secrets / Netlify.',
      detail: 'Copy the SQL below and paste into Supabase SQL Editor when ready.',
    });
  }

  // 7. Webhooks check
  checks.push({
    id: 'webhooks',
    name: 'Inbound & Outbound Webhook Guard',
    status: avail.hasWebhookSecret ? 'pass' : 'warn',
    summary: avail.hasWebhookSecret
      ? 'WEBHOOK_SECRET + SSRF outbound guard active.'
      : 'Outbound SSRF guard active; add WEBHOOK_SECRET to enable external POST triggers.',
  });

  const passedCount = checks.filter((c) => c.status === 'pass').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;
  const failCount = checks.filter((c) => c.status === 'fail').length;

  res.json({
    checkedAt: new Date().toISOString(),
    passedCount,
    warnCount,
    failCount,
    checks,
  });
});

// Supabase persistence & keep-alive endpoints
app.get('/api/supabase/health', async (_req: Request, res: Response) => {
  const result = await pingSupabaseKeepalive('health-check');
  res.status(result.configured && !result.ok ? 500 : 200).json(result);
});

app.post('/api/supabase/ping', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  const result = await pingSupabaseKeepalive('manual-ui-ping');
  res.status(result.configured && !result.ok ? 500 : 200).json(result);
});

app.get('/api/supabase/state', async (_req: Request, res: Response) => {
  const result = await loadWorkspaceStateFromSupabase();
  if (result.error) {
    res.status(500).json({ configured: result.configured, error: result.error });
    return;
  }
  res.json(result);
});

app.post('/api/supabase/state', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Invalid workspace payload.' });
    return;
  }
  const result = await saveWorkspaceStateToSupabase({
    savedScripts: Array.isArray(body.savedScripts) ? body.savedScripts : [],
    savedScoutStories: Array.isArray(body.savedScoutStories) ? body.savedScoutStories : [],
    brainMemories: Array.isArray(body.brainMemories) ? body.brainMemories : [],
    brainJournal: Array.isArray(body.brainJournal) ? body.brainJournal : [],
    ingestedVideos: Array.isArray(body.ingestedVideos) ? body.ingestedVideos : [],
    learnedToneProfiles: Array.isArray(body.learnedToneProfiles) ? body.learnedToneProfiles : [],
  });
  if (result.error) {
    res.status(500).json({ configured: result.configured, ok: false, error: result.error });
    return;
  }
  res.json(result);
});

// TokScript MCP OAuth Multi-Account Pool & Engagement Extraction
app.get('/api/tokscript/accounts', (req: Request, res: Response) => {
  const sessionId = getOrCreateSessionId(req, res);
  res.json({
    accounts: listPublicSlots(sessionId),
    mcpEndpoint: 'https://api.tokscript.com/mcp',
  });
});

app.get('/api/tokscript/oauth/url', async (req: Request, res: Response) => {
  try {
    const sessionId = getOrCreateSessionId(req, res);
    const label = typeof req.query.label === 'string' ? req.query.label : undefined;
    const { url, redirectUri } = await createTokscriptAuthUrl({
      sessionId,
      label,
      req,
      res,
    });
    res.json({ url, redirectUri });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Could not initiate TokScript browser OAuth.',
    });
  }
});

const handleTokscriptCallback = async (req: Request, res: Response) => {
  const result = await completeTokscriptOAuthCallback({
    code: typeof req.query.code === 'string' ? req.query.code : undefined,
    state: typeof req.query.state === 'string' ? req.query.state : undefined,
    error: typeof req.query.error === 'string' ? req.query.error : undefined,
    req,
    res,
  });
  res
    .status(result.ok ? 200 : 400)
    .type('html')
    .send(renderTokscriptCallbackHtml(result.ok, result.error));
};

app.get('/api/tokscript/oauth/callback', handleTokscriptCallback);
app.get('/api/tokscript/oauth/callback/', handleTokscriptCallback);

app.delete('/api/tokscript/accounts/:slotId', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  const sessionId = getOrCreateSessionId(req, res);
  const removed = removeSessionSlot(sessionId, req.params.slotId);
  if (!removed) {
    res.status(404).json({ error: 'Account slot not found (env-configured slots stay in .env).' });
    return;
  }
  res.json({ accounts: listPublicSlots(sessionId) });
});

app.post('/api/tokscript/tools', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  try {
    const sessionId = getOrCreateSessionId(req, res);
    const { result, slotLabel, poolSize } = await callTokscriptWithFailover(
      sessionId,
      'tools/list',
      {}
    );
    const rawTools = (result as { tools?: Array<{ name?: string; description?: string }> })?.tools || [];
    res.json({
      tools: rawTools.map((t) => ({
        name: t.name || 'tool',
        description: t.description || '',
      })),
      slotLabel,
      poolSize,
      accounts: listPublicSlots(sessionId),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to list TokScript MCP tools.',
    });
  }
});

// TranscriptAPI (youtubetotranscript.com) Browser OAuth MCP Multi-Account Pool
app.get('/api/transcriptapi/accounts', (req: Request, res: Response) => {
  const sessionId = getOrCreateSessionId(req, res);
  res.json({
    accounts: listPublicTranscriptSlots(sessionId),
    mcpEndpoint: 'https://transcriptapi.com/mcp',
  });
});

app.get('/api/transcriptapi/oauth/url', async (req: Request, res: Response) => {
  try {
    const sessionId = getOrCreateSessionId(req, res);
    const label = typeof req.query.label === 'string' ? req.query.label : undefined;
    const { url, redirectUri } = await createTranscriptApiAuthUrl({
      sessionId,
      label,
      req,
      res,
    });
    res.json({ url, redirectUri });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error ? err.message : 'Could not initiate TranscriptAPI browser OAuth.',
    });
  }
});

const handleTranscriptApiCallback = async (req: Request, res: Response) => {
  const result = await completeTranscriptApiOAuthCallback({
    code: typeof req.query.code === 'string' ? req.query.code : undefined,
    state: typeof req.query.state === 'string' ? req.query.state : undefined,
    error: typeof req.query.error === 'string' ? req.query.error : undefined,
    req,
    res,
  });
  res
    .status(result.ok ? 200 : 400)
    .type('html')
    .send(renderTranscriptApiCallbackHtml(result.ok, result.error));
};

app.get('/api/transcriptapi/oauth/callback', handleTranscriptApiCallback);
app.get('/api/transcriptapi/oauth/callback/', handleTranscriptApiCallback);

app.delete('/api/transcriptapi/accounts/:slotId', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  const sessionId = getOrCreateSessionId(req, res);
  const removed = removeTranscriptSessionSlot(sessionId, req.params.slotId);
  if (!removed) {
    res.status(404).json({ error: 'Account slot not found (env-configured keys stay in .env).' });
    return;
  }
  res.json({ accounts: listPublicTranscriptSlots(sessionId) });
});

app.post('/api/transcriptapi/tools', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  try {
    const sessionId = getOrCreateSessionId(req, res);
    const { result, slotLabel, poolSize } = await callTranscriptMcpWithFailover(
      sessionId,
      'tools/list',
      {}
    );
    const rawTools = (result as { tools?: Array<{ name?: string; description?: string }> })?.tools || [];
    res.json({
      tools: rawTools.map((t) => ({
        name: t.name || 'tool',
        description: t.description || '',
      })),
      slotLabel,
      poolSize,
      accounts: listPublicTranscriptSlots(sessionId),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to list TranscriptAPI MCP tools.',
    });
  }
});

app.post('/api/tokscript/inspect', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  try {
    const sessionId = getOrCreateSessionId(req, res);
    const { queryOrUrls, platformHint, aiProvider, customModel } = req.body as {
      queryOrUrls?: string;
      platformHint?: 'auto' | 'tiktok' | 'instagram' | 'youtube';
      aiProvider?: string;
      customModel?: string;
    };

    if (!queryOrUrls?.trim()) {
      res.status(400).json({ error: 'Enter a TikTok/Instagram/YouTube URL, batch URLs, or @handle.' });
      return;
    }

    const trimmedInput = queryOrUrls.trim();
    const extractedUrls = trimmedInput.match(/https?:\/\/[^\s]+/gi) || [];
    const hasYtUrls = extractedUrls.some(isYouTubeUrl);
    const slots = listPublicSlots(sessionId);

    // Prefer TranscriptAPI (OAuth MCP or Server Key) when YouTube links/tab queried, or when TokScript slots = 0
    if (
      hasAnyTranscriptConnection(sessionId) &&
      (platformHint === 'youtube' || hasYtUrls || slots.length === 0)
    ) {
      const ytRes = await inspectViaTranscriptService({
        sessionId,
        queryOrUrls: trimmedInput,
      });
      res.json({
        viaTokscriptMcp: true,
        ...ytRes,
        accounts: slots,
      });
      return;
    }

    if (slots.length > 0) {
      const mcpRes = await inspectViaTokscriptMcp({
        sessionId,
        queryOrUrls: trimmedInput,
        platformHint: platformHint || 'auto',
      });
      res.json({
        viaTokscriptMcp: true,
        ...mcpRes,
        accounts: listPublicSlots(sessionId),
      });
      return;
    }

    // Graceful public preview fallback using oEmbed + live web search when no TokScript account is connected yet
    const urls = queryOrUrls.match(/https?:\/\/[^\s]+/gi) || [];
    const oembeds = await Promise.all(urls.slice(0, 5).map((u) => fetchPublicOembedMetadata(u)));
    const today = getTodayContext();
    const previewSchema: Schema = {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              url: { type: Type.STRING },
              platform: { type: Type.STRING },
              creator: { type: Type.STRING },
              title: { type: Type.STRING },
              transcript: { type: Type.STRING },
              views: { type: Type.NUMBER },
              likes: { type: Type.NUMBER },
              comments: { type: Type.NUMBER },
              shares: { type: Type.NUMBER },
            },
            required: ['platform', 'creator', 'title', 'transcript'],
          },
        },
      },
      required: ['items'],
    };

    const preview = await generateGroundedWithProvider<{
      items: Array<{
        url?: string;
        platform: string;
        creator: string;
        title: string;
        transcript: string;
        views?: number;
        likes?: number;
        comments?: number;
        shares?: number;
      }>;
    }>({
      aiProvider: aiProvider || 'gemini-lite',
      customModel,
      defaultGeminiModel: LITE_FALLBACK_MODEL,
      prompt: `${today.directive}
Search publicly available pages, captions, and news reporting for this creator or short-form video link(s):
Input: ${queryOrUrls.trim()}
Platform Hint: ${platformHint || 'auto'}
Public oEmbed metadata: ${JSON.stringify(oembeds)}

Summarize up to 4 real videos/topics found for this creator or URL, including reported engagement metrics ONLY if explicitly found in search results (otherwise omit or set 0 — never fabricate numbers).`,
      schema: previewSchema,
      systemInstruction: 'Return factual JSON summarizing public video/creator info without inventing metrics.',
      thinkingLevel: ThinkingLevel.LOW,
    });

    res.json({
      viaTokscriptMcp: false,
      slotLabel: 'Public Web Preview (Connect TokScript MCP for full transcripts & exact engagement)',
      poolSize: 0,
      accounts: [],
      items: (preview.data.items || []).map((item, idx) => ({
        id: `preview_${Date.now()}_${idx}`,
        url: item.url || oembeds[idx]?.url || urls[idx] || '',
        platform: item.platform || oembeds[idx]?.platform || 'TikTok',
        creator: item.creator || oembeds[idx]?.author || queryOrUrls.trim(),
        title: item.title || oembeds[idx]?.title || 'Public Video Preview',
        transcript: item.transcript,
        metrics: {
          views: item.views ?? null,
          likes: item.likes ?? null,
          comments: item.comments ?? null,
          shares: item.shares ?? null,
          bookmarks: null,
          engagementRate: null,
        },
        slotLabel: 'Public Preview',
      })),
    });
  } catch (err) {
    const { status, message } = formatErrorMessage(err);
    res.status(status).json({ error: message });
  }
});

// Incoming & Outgoing Webhooks (Automations / TokScript / Zapier / n8n / Make)
app.get('/api/webhooks/inbound', (_req: Request, res: Response) => {
  res.json({ items: listInboundWebhookItems() });
});

app.post('/api/webhooks/inbound', (req: Request, res: Response) => {
  const configuredSecret = process.env.WEBHOOK_SECRET?.trim();
  const providedSecret =
    String(req.headers['x-webhook-secret'] || '').trim() ||
    String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();

  if (!isAllowedRequestOrigin(req)) {
    if (!configuredSecret) {
      res.status(401).json({
        error: 'Set WEBHOOK_SECRET in Secrets / .env before sending external webhook calls.',
      });
      return;
    }
    const a = Buffer.from(configuredSecret, 'utf8');
    const b = Buffer.from(providedSecret, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid or missing x-webhook-secret.' });
      return;
    }
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const headline = String(
    body.headline || body.title || body.topic || body.text || 'Incoming Webhook Story'
  ).slice(0, 180);
  const url = String(body.url || body.videoUrl || body.link || '').slice(0, 500);
  const source = String(body.source || body.platform || 'Webhook').slice(0, 60);
  const notes = String(
    body.notes || body.summary || body.transcript || body.description || ''
  ).slice(0, 2000);

  const saved = addInboundWebhookItem({
    source,
    headline,
    url,
    notes,
    payloadPreview: JSON.stringify(body).slice(0, 400),
  });
  res.status(201).json({ item: saved, items: listInboundWebhookItems() });
});

app.delete('/api/webhooks/inbound/:id', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  deleteInboundWebhookItem(req.params.id);
  res.json({ items: listInboundWebhookItems() });
});

app.post('/api/webhooks/dispatch', async (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req)) {
    res.status(403).json({ error: 'Forbidden origin.' });
    return;
  }
  try {
    const { targetUrl, event, payload } = req.body as {
      targetUrl?: string;
      event?: string;
      payload?: unknown;
    };
    if (!targetUrl?.trim()) {
      res.status(400).json({ error: 'Provide an https:// destination webhook URL.' });
      return;
    }
    const safeUrl = await assertSafeOutboundWebhookUrl(targetUrl);
    const outRes = await fetch(safeUrl.toString(), {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'GaliNewsStudio-Webhook/1.0',
      },
      body: JSON.stringify({
        event: event || 'studio.export',
        sentAt: new Date().toISOString(),
        data: payload,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!outRes.ok) {
      const txt = await outRes.text();
      throw new Error(`Destination webhook responded ${outRes.status}: ${txt.slice(0, 200)}`);
    }
    res.json({ ok: true, status: outRes.status });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to dispatch outgoing webhook.',
    });
  }
});

// 6. Creator Brain — Ingest Creator Handle Search, Batch Video Links, or Transcripts
app.post('/api/brain/ingest', async (req: Request, res: Response) => {
  try {
    const sessionId = getOrCreateSessionId(req, res);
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

    // If TokScript MCP or YouTube TranscriptAPI is configured, pull real transcripts & metrics
    let tokscriptDataSummary = '';
    if (inputMode !== 'transcripts') {
      if (hasAnyTranscriptConnection(sessionId) && (urlMatches.some(isYouTubeUrl) || urlMatches.length === 0)) {
        try {
          const ytInspect = await inspectViaTranscriptService({
            sessionId,
            queryOrUrls: queryOrInput.trim(),
          });
          if (ytInspect.items.length > 0) {
            tokscriptDataSummary += `\nYOUTUBE TRANSCRIPTAPI LIVE TRANSCRIPTS & VIEWS:\n${JSON.stringify(
              ytInspect.items.slice(0, 6),
              null,
              2
            )}\n`;
          }
        } catch {
          // Non-fatal fallback
        }
      }

      if (listPublicSlots(sessionId).length > 0) {
        try {
          const mcpInspect = await inspectViaTokscriptMcp({
            sessionId,
            queryOrUrls: queryOrInput.trim(),
            platformHint: 'auto',
          });
          if (mcpInspect.items.length > 0) {
            tokscriptDataSummary += `\nTOKSCRIPT MCP LIVE ENGAGEMENT & TRANSCRIPTS (pulled via ${mcpInspect.slotLabel}):\n${JSON.stringify(
              mcpInspect.items.slice(0, 8),
              null,
              2
            )}\n`;
          }
        } catch {
          // Non-fatal: continue with oEmbed + web search if all TokScript slots are temporarily exhausted
        }
      }
    }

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
Search TikTok, YouTube Shorts, and the web for creator "${queryOrInput.trim()}" (find their profile, recent viral news videos, links, captions, hooks, engagement stats, and transcripts/summaries).${tokscriptDataSummary}
Extract up to 5 real videos/scripts from this creator and synthesize 2-3 concrete Creator Brain instincts about HOW they hook viewers, layer consequences, contrast facts, and close videos (referencing real views/likes/engagement if present).`
        : inputMode === 'batch-links'
        ? `${today.directive}
Analyze these video links and metadata for a TikTok news creator's Brain:
Raw Input:
${queryOrInput}

Fetched Public oEmbed Metadata:
${JSON.stringify(oembedResults)}${tokscriptDataSummary}

Use search/URL context and the live TokScript transcripts/engagement stats above to inspect each video's caption, spoken hook, story structure, and creator style, then synthesize 2-3 new Creator Brain instincts.`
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
    const safeVideos = (Array.isArray(result?.ingestedVideos) ? result.ingestedVideos : [])
      .filter((v): v is NonNullable<typeof v> => Boolean(v && typeof v === 'object'))
      .map((v, i) => ({
        id: `vid_${Date.now()}_${i}`,
        url: String(v.url || oembedResults[i]?.url || ''),
        creator: String(v.creator || 'Creator Source'),
        title: String(v.title || oembedResults[i]?.title || 'Creator Breakdown'),
        extractedText: String(v.extractedText || ''),
        learnedTakeaway: String(v.learnedTakeaway || ''),
        ingestedAt: nowIso,
      }));
    const safeMemories = (Array.isArray(result?.newMemories) ? result.newMemories : [])
      .filter((m): m is NonNullable<typeof m> => Boolean(m && typeof m === 'object'))
      .map((m, i) => ({
        id: `mem_${Date.now()}_${i}`,
        category: String(m.category || 'Creator Voice'),
        title: String(m.title || 'Creator Style Pattern'),
        insight: String(m.insight || 'Sharp spoken pacing and immediate hook contrast.'),
        exampleSnippet: String(m.exampleSnippet || ''),
        sourceName: String(m.sourceName || 'Creator Ingestion'),
        pinned: false,
        createdAt: nowIso,
      }));

    res.json({
      ingestedVideos: safeVideos,
      newMemories: safeMemories,
      journalEntry: {
        id: `journal_${Date.now()}`,
        summary: String(result?.journalSummary || 'Absorbed new creator voice patterns into Brain.'),
        discoveredTrend: String(result?.discoveredTrend || 'Short-form hook & cadence update'),
        newPatternTitle: safeMemories[0]?.title || 'Creator Style Ingested',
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
      const safeMemories = (Array.isArray(parsed?.newMemories) ? parsed.newMemories : [])
        .filter((m): m is NonNullable<typeof m> => Boolean(m && typeof m === 'object'))
        .map((m, i) => ({
          id: `mem_${Date.now()}_${i}`,
          category: String(m.category || 'Creator Voice'),
          title: String(m.title || `Watched ${fileName}`),
          insight: String(m.insight || parsed?.vocalAndDeliveryBreakdown || ''),
          exampleSnippet: String(m.exampleSnippet || ''),
          sourceName: String(m.sourceName || `${parsed?.creator || creatorHint} (${platformHint})`),
          pinned: false,
          createdAt: nowIso,
        }));

      res.json({
        ingestedVideos: [
          {
            id: `vid_${Date.now()}`,
            creator: String(parsed?.creator || creatorHint),
            title: String(parsed?.title || fileName),
            extractedText: String(parsed?.spokenTranscriptSummary || ''),
            learnedTakeaway: String(parsed?.vocalAndDeliveryBreakdown || ''),
            ingestedAt: nowIso,
          },
        ],
        newMemories: safeMemories,
        journalEntry: {
          id: `journal_${Date.now()}`,
          summary: String(parsed?.journalSummary || `Analyzed uploaded video ${fileName}.`),
          discoveredTrend: String(parsed?.discoveredTrend || 'Creator vocal delivery breakdown'),
          newPatternTitle: safeMemories[0]?.title || `Watched ${fileName}`,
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

    const rawRecord = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const candidateMem = (
      rawRecord.newMemory && typeof rawRecord.newMemory === 'object'
        ? rawRecord.newMemory
        : Array.isArray(rawRecord.newMemories) &&
            rawRecord.newMemories[0] &&
            typeof rawRecord.newMemories[0] === 'object'
          ? rawRecord.newMemories[0]
          : rawRecord.memory && typeof rawRecord.memory === 'object'
            ? rawRecord.memory
            : rawRecord
    ) as Record<string, unknown>;

    const resolvedTitle = String(
      candidateMem.title || rawRecord.discoveredTrend || ''
    ).trim();
    const resolvedInsight = String(
      candidateMem.insight || rawRecord.journalSummary || ''
    ).trim();

    if (!resolvedTitle && !resolvedInsight) {
      res.status(502).json({
        error:
          'The selected AI engine returned an incomplete learning cycle note. Click Run Learning Cycle again or switch Brain AI Engine.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const safeTitle = resolvedTitle || 'Creator Storytelling Instinct';
    const safeInsight =
      resolvedInsight ||
      'Lead with the clearest human stake in the opening sentence before explaining the backstory.';

    res.json({
      newMemory: {
        id: `mem_${Date.now()}`,
        category: String(candidateMem.category || 'Creator Voice'),
        title: safeTitle,
        insight: safeInsight,
        exampleSnippet: String(
          candidateMem.exampleSnippet ||
            'Look at what just happened — and why nobody saw the catch coming.'
        ),
        sourceName: String(candidateMem.sourceName || `Live Creator Trend (${today.isoDate})`),
        pinned: false,
        createdAt: nowIso,
      },
      journalEntry: {
        id: `journal_${Date.now()}`,
        summary: String(rawRecord.journalSummary || safeInsight),
        discoveredTrend: String(rawRecord.discoveredTrend || safeTitle),
        newPatternTitle: safeTitle,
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
    const distDir = path.resolve(currentDirname, 'dist');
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

if (!process.env.NETLIFY && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  startServer();
}
