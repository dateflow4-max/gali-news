import { isSupabaseConfigured, pingSupabaseKeepalive } from '../../src/server/supabaseStore.ts';

export const config = {
  schedule: '0 8 * * *',
};

export default async function handler(): Promise<Response> {
  if (!isSupabaseConfigured()) {
    return new Response(
      JSON.stringify({
        ok: false,
        skipped: true,
        reason: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not configured.',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const res = await pingSupabaseKeepalive('netlify-daily-cron');
  return new Response(JSON.stringify(res), {
    status: res.ok ? 200 : 500,
    headers: { 'Content-Type': 'application/json' },
  });
}
