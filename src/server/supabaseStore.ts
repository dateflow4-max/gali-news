import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface WorkspaceCloudState {
  savedScripts?: unknown[];
  savedScoutStories?: unknown[];
  brainMemories?: unknown[];
  brainJournal?: unknown[];
  ingestedVideos?: unknown[];
  learnedToneProfiles?: unknown[];
  updatedAt?: string;
}

let cachedClient: SupabaseClient | null = null;
let cachedCredKey = '';

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!url || !serviceKey) return null;

  const credKey = `${url}|${serviceKey.slice(0, 12)}`;
  if (!cachedClient || cachedCredKey !== credKey) {
    cachedClient = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedCredKey = credKey;
  }
  return cachedClient;
}

export async function pingSupabaseKeepalive(
  source = 'manual'
): Promise<{ configured: boolean; ok: boolean; pingedAt?: string; error?: string }> {
  const client = getSupabaseAdmin();
  if (!client) {
    return {
      configured: false,
      ok: false,
      error: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set yet.',
    };
  }

  const nowIso = new Date().toISOString();
  const { error } = await client.from('studio_keepalive').upsert(
    {
      id: 1,
      last_ping_at: nowIso,
      ping_source: source.slice(0, 60),
      note: 'Automated daily ping keeping Supabase active',
    },
    { onConflict: 'id' }
  );

  if (error) {
    return {
      configured: true,
      ok: false,
      error: error.message,
    };
  }

  return {
    configured: true,
    ok: true,
    pingedAt: nowIso,
  };
}

const DEFAULT_WORKSPACE_ROW_ID = 'default_workspace';

export async function loadWorkspaceStateFromSupabase(): Promise<{
  configured: boolean;
  state: WorkspaceCloudState | null;
  error?: string;
}> {
  const client = getSupabaseAdmin();
  if (!client) {
    return { configured: false, state: null };
  }

  const { data, error } = await client
    .from('studio_state')
    .select(
      'saved_scripts, saved_scout_stories, brain_memories, brain_journal, ingested_videos, tone_profiles, updated_at'
    )
    .eq('id', DEFAULT_WORKSPACE_ROW_ID)
    .maybeSingle();

  if (error) {
    return { configured: true, state: null, error: error.message };
  }

  if (!data) {
    return { configured: true, state: null };
  }

  return {
    configured: true,
    state: {
      savedScripts: Array.isArray(data.saved_scripts) ? data.saved_scripts : undefined,
      savedScoutStories: Array.isArray(data.saved_scout_stories)
        ? data.saved_scout_stories
        : undefined,
      brainMemories: Array.isArray(data.brain_memories) ? data.brain_memories : undefined,
      brainJournal: Array.isArray(data.brain_journal) ? data.brain_journal : undefined,
      ingestedVideos: Array.isArray(data.ingested_videos) ? data.ingested_videos : undefined,
      learnedToneProfiles: Array.isArray(data.tone_profiles) ? data.tone_profiles : undefined,
      updatedAt: typeof data.updated_at === 'string' ? data.updated_at : undefined,
    },
  };
}

export async function saveWorkspaceStateToSupabase(
  payload: WorkspaceCloudState
): Promise<{ configured: boolean; ok: boolean; updatedAt?: string; error?: string }> {
  const client = getSupabaseAdmin();
  if (!client) {
    return { configured: false, ok: false };
  }

  const nowIso = new Date().toISOString();
  const { error } = await client.from('studio_state').upsert(
    {
      id: DEFAULT_WORKSPACE_ROW_ID,
      saved_scripts: Array.isArray(payload.savedScripts) ? payload.savedScripts.slice(0, 120) : [],
      saved_scout_stories: Array.isArray(payload.savedScoutStories)
        ? payload.savedScoutStories.slice(0, 150)
        : [],
      brain_memories: Array.isArray(payload.brainMemories)
        ? payload.brainMemories.slice(0, 150)
        : [],
      brain_journal: Array.isArray(payload.brainJournal) ? payload.brainJournal.slice(0, 80) : [],
      ingested_videos: Array.isArray(payload.ingestedVideos)
        ? payload.ingestedVideos.slice(0, 150)
        : [],
      tone_profiles: Array.isArray(payload.learnedToneProfiles)
        ? payload.learnedToneProfiles.slice(0, 40)
        : [],
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error) {
    return { configured: true, ok: false, error: error.message };
  }

  return { configured: true, ok: true, updatedAt: nowIso };
}
