import type { NormalizedTokscriptItem } from './tokscriptMcp.ts';

const TRANSCRIPT_API_BASE = 'https://transcriptapi.com/api/v2';

function getConfiguredTranscriptApiKeys(): string[] {
  const raw = process.env.TRANSCRIPT_API_KEY || process.env.TRANSCRIPT_API_KEYS || '';
  return raw
    .split(/[\n,;]+/)
    .map((k) => k.trim())
    .filter(Boolean);
}

export function isTranscriptApiConfigured(): boolean {
  return getConfiguredTranscriptApiKeys().length > 0;
}

export function getTranscriptApiKeyCount(): number {
  return getConfiguredTranscriptApiKeys().length;
}

export function isYouTubeUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  return lower.includes('youtube.com/') || lower.includes('youtu.be/');
}

export function parseCompactViewCount(raw?: string | number | null): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const match = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const suffix = (match[2] || '').toUpperCase();
  if (suffix === 'B') return Math.round(num * 1_000_000_000);
  if (suffix === 'M') return Math.round(num * 1_000_000);
  if (suffix === 'K') return Math.round(num * 1_000);
  return Math.round(num);
}

let keyCursor = 0;

async function fetchWithTranscriptApiKeys<T>(pathAndQuery: string): Promise<T> {
  const keys = getConfiguredTranscriptApiKeys();
  if (keys.length === 0) {
    throw new Error('TRANSCRIPT_API_KEY is not configured in Settings > Secrets.');
  }

  const start = keyCursor % keys.length;
  const orderedKeys = [...keys.slice(start), ...keys.slice(0, start)];
  keyCursor = (keyCursor + 1) % keys.length;

  let lastErr: Error | null = null;
  for (const key of orderedKeys) {
    const res = await fetch(`${TRANSCRIPT_API_BASE}${pathAndQuery}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15000),
    });

    if (res.ok) {
      return (await res.json()) as T;
    }

    const bodyText = await res.text();
    let detail = bodyText;
    try {
      const parsed = JSON.parse(bodyText) as {
        detail?: string | { message?: string };
        message?: string;
      };
      if (typeof parsed.detail === 'string') {
        detail = parsed.detail;
      } else if (parsed.detail && typeof parsed.detail === 'object' && parsed.detail.message) {
        detail = parsed.detail.message;
      } else if (parsed.message) {
        detail = parsed.message;
      }
    } catch {
      // keep raw
    }

    lastErr = new Error(`TranscriptAPI error (${res.status}): ${detail.slice(0, 260)}`);
    if (res.status === 401 || res.status === 402 || res.status === 429) {
      continue;
    }
    throw lastErr;
  }

  throw lastErr || new Error('TranscriptAPI request failed.');
}

interface TranscriptApiResponse {
  video_id?: string;
  language?: string;
  transcript?: string | Array<{ text?: string }>;
  length_seconds?: number | null;
  lengthText?: string | null;
  metadata?: {
    title?: string;
    author_name?: string;
    author_url?: string;
  };
}

interface TranscriptSearchResultItem {
  type?: string;
  videoId?: string;
  title?: string;
  channelTitle?: string;
  channelHandle?: string;
  lengthText?: string;
  viewCountText?: string | null;
  publishedTimeText?: string;
  hasCaptions?: boolean;
}

export async function fetchTranscriptForYouTubeVideo(
  videoUrlOrId: string,
  extraMetrics?: { views?: number | null; publishedAt?: string; title?: string; creator?: string }
): Promise<NormalizedTokscriptItem> {
  const qp = new URLSearchParams({
    video_url: videoUrlOrId,
    format: 'text',
    include_timestamp: 'false',
    send_metadata: 'true',
  });
  const data = await fetchWithTranscriptApiKeys<TranscriptApiResponse>(
    `/youtube/transcript?${qp.toString()}`
  );

  const rawTranscript = Array.isArray(data.transcript)
    ? data.transcript.map((s) => s.text || '').join(' ').trim()
    : String(data.transcript || '').trim();

  const videoId = data.video_id || videoUrlOrId;
  const canonicalUrl = videoId.startsWith('http')
    ? videoId
    : `https://www.youtube.com/watch?v=${videoId}`;

  return {
    id: `yt_tr_${videoId}_${Date.now()}`,
    url: canonicalUrl,
    platform: 'YouTube',
    creator: data.metadata?.author_name || extraMetrics?.creator || 'YouTube Creator',
    title: data.metadata?.title || extraMetrics?.title || 'YouTube Transcript',
    transcript: rawTranscript,
    metrics: {
      views: extraMetrics?.views ?? null,
      likes: null,
      comments: null,
      shares: null,
      bookmarks: null,
      engagementRate: null,
    },
    publishedAt: extraMetrics?.publishedAt,
    slotLabel: 'YouTube TranscriptAPI',
  };
}

export async function inspectViaTranscriptApi(queryOrUrls: string): Promise<{
  items: NormalizedTokscriptItem[];
  slotLabel: string;
  poolSize: number;
  rawSummary: string;
}> {
  const input = queryOrUrls.trim();
  const urls = (input.match(/https?:\/\/[^\s]+/gi) || []).filter(isYouTubeUrl);

  if (urls.length > 0) {
    const settled = await Promise.allSettled(
      urls.slice(0, 6).map((u) => fetchTranscriptForYouTubeVideo(u))
    );
    const items = settled
      .filter((r): r is PromiseFulfilledResult<NormalizedTokscriptItem> => r.status === 'fulfilled')
      .map((r) => r.value);

    if (items.length === 0) {
      const firstErr = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      throw firstErr?.reason instanceof Error
        ? firstErr.reason
        : new Error('Could not pull YouTube transcripts via TranscriptAPI.');
    }

    return {
      items,
      slotLabel: 'YouTube TranscriptAPI (youtubetotranscript.com)',
      poolSize: getTranscriptApiKeyCount(),
      rawSummary: items.map((i) => `${i.title}: ${i.transcript.slice(0, 220)}`).join('\n'),
    };
  }

  // Query or @handle -> search channel videos or search YouTube directly, then fetch top transcripts
  const isHandle = input.startsWith('@');
  let searchItems: TranscriptSearchResultItem[] = [];

  if (isHandle) {
    const qp = new URLSearchParams({
      channel: input,
      tab: 'videos',
      sort: 'popular',
    });
    const channelRes = await fetchWithTranscriptApiKeys<{ results?: TranscriptSearchResultItem[] }>(
      `/youtube/channel/videos?${qp.toString()}`
    );
    searchItems = (channelRes.results || []).filter((r) => Boolean(r.videoId));
  } else {
    const qp = new URLSearchParams({
      q: input.slice(0, 180),
      type: 'video',
      sort: 'views',
    });
    const searchRes = await fetchWithTranscriptApiKeys<{ results?: TranscriptSearchResultItem[] }>(
      `/youtube/search?${qp.toString()}`
    );
    searchItems = (searchRes.results || []).filter(
      (r) => Boolean(r.videoId) && r.hasCaptions !== false
    );
  }

  const topVideos = searchItems.slice(0, 4);
  if (topVideos.length === 0) {
    return {
      items: [],
      slotLabel: 'YouTube TranscriptAPI (youtubetotranscript.com)',
      poolSize: getTranscriptApiKeyCount(),
      rawSummary: 'No captioned YouTube videos found for that query.',
    };
  }

  const settled = await Promise.allSettled(
    topVideos.map((v) =>
      fetchTranscriptForYouTubeVideo(v.videoId!, {
        views: parseCompactViewCount(v.viewCountText),
        publishedAt: v.publishedTimeText,
        title: v.title,
        creator: v.channelHandle || v.channelTitle || input,
      })
    )
  );

  const items: NormalizedTokscriptItem[] = [];
  topVideos.forEach((v, idx) => {
    const res = settled[idx];
    if (res.status === 'fulfilled') {
      items.push(res.value);
    } else if (v.videoId) {
      items.push({
        id: `yt_meta_${v.videoId}_${idx}`,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        platform: 'YouTube',
        creator: v.channelHandle || v.channelTitle || input,
        title: v.title || 'YouTube Video',
        transcript: '(Transcript unavailable or disabled for this video.)',
        metrics: {
          views: parseCompactViewCount(v.viewCountText),
          likes: null,
          comments: null,
          shares: null,
          bookmarks: null,
          engagementRate: null,
        },
        publishedAt: v.publishedTimeText,
        slotLabel: 'YouTube TranscriptAPI',
      });
    }
  });

  return {
    items,
    slotLabel: 'YouTube TranscriptAPI (youtubetotranscript.com)',
    poolSize: getTranscriptApiKeyCount(),
    rawSummary: items.map((i) => `${i.title}: ${i.transcript.slice(0, 200)}`).join('\n'),
  };
}
