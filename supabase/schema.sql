-- Run this SQL once in your Supabase Dashboard -> SQL Editor -> New Query
-- Creates cloud tables with strict Row Level Security AND pre-loads everything learned so far
-- (all Creator Brain instincts, Dylan Page tone profile, learning journal, and 8-category scout blueprint).

create table if not exists public.studio_keepalive (
  id integer primary key,
  last_ping_at timestamptz not null default now(),
  ping_source text not null default 'manual',
  note text not null default 'Keeps free-tier Supabase project active daily'
);

insert into public.studio_keepalive (id, ping_source, note)
values (1, 'initial-setup', 'Initial keep-alive row created')
on conflict (id) do nothing;

create table if not exists public.studio_state (
  id text primary key,
  saved_scripts jsonb not null default '[]'::jsonb,
  saved_scout_stories jsonb not null default '[]'::jsonb,
  brain_memories jsonb not null default '[]'::jsonb,
  brain_journal jsonb not null default '[]'::jsonb,
  ingested_videos jsonb not null default '[]'::jsonb,
  tone_profiles jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.studio_keepalive enable row level security;
alter table public.studio_state enable row level security;

-- Intentionally no anon policies: only the server backend / Netlify Functions
-- using SUPABASE_SERVICE_ROLE_KEY can read or write these tables.

insert into public.studio_state (
  id,
  saved_scripts,
  saved_scout_stories,
  brain_memories,
  brain_journal,
  ingested_videos,
  tone_profiles,
  updated_at
)
values (
  'default_workspace',
  '[]'::jsonb,
  '[]'::jsonb,
  $gali_memories$[
    {
      "id": "mem_hook_warning",
      "category": "Hook Instinct",
      "title": "Targeted Group Warning Hook",
      "insight": "Call out a specific subgroup directly in the first 2 seconds before revealing the wild fact so viewers self-select immediately.",
      "exampleSnippet": "Warning vegans look away now, because this is the world’s biggest chicken amusement park.",
      "sourceName": "Rayan / News Daddy Batch",
      "pinned": true,
      "createdAt": "2026-11-27T00:00:00.000Z"
    },
    {
      "id": "mem_consequence_chain",
      "category": "Consequence Chain",
      "title": "Trace Every Fallout Step Instead of Summarizing Backlash",
      "insight": "Never write \"he faced backlash.\" List the exact escalating chain: apology, outlet takedown, league distancing, sponsors pulling out, game removal, account suspension.",
      "exampleSnippet": "Not only has he apologized, the French outlet pulled the video, the league distanced itself, brands terminated ties, and his accounts were suspended.",
      "sourceName": "Mbappe Dictator Meme Script",
      "pinned": true,
      "createdAt": "2026-11-27T00:00:00.000Z"
    },
    {
      "id": "mem_scale_visceral",
      "category": "Contrast & Scale",
      "title": "Translate Big Numbers Into Physical Reality",
      "insight": "Anchor abstract stats (Gs, billions, megawatts) to something visceral the viewer can picture—a theme park ride breaking bones, a country’s entire GDP, or homes turning on lights for the first time.",
      "exampleSnippet": "3.4 Gs of forward push—a roller coaster in Japan launched at 3.3 Gs and shut down after riders fractured spines.",
      "sourceName": "Tesla Roadster & Ethiopia Dam",
      "pinned": true,
      "createdAt": "2026-11-27T00:00:00.000Z"
    },
    {
      "id": "mem_tone_control",
      "category": "Tone & Humor",
      "title": "Deadpan Payoff vs. Strict Respect on Tragedies",
      "insight": "On absurd or ironic stories, drop a dry punchline (\"comes as a shock to absolutely nobody\"). On deaths or real victims, strip ALL jokes and slang completely.",
      "exampleSnippet": "Shut down in August after health inspectors found undercooked chicken—which comes as a huge shock to nobody.",
      "sourceName": "Oman Chicken Park & Sir Patrick Stewart",
      "pinned": true,
      "createdAt": "2026-11-27T00:00:00.000Z"
    },
    {
      "id": "mem_pacing_beats",
      "category": "Pacing & Rhythm",
      "title": "Short Caption-Ready Beats With Clear Escalation",
      "insight": "Deliver one concrete visual detail per 2–6 second beat so the editor can stack headline screenshots, X posts, and B-roll right above the camera frame.",
      "exampleSnippet": "London’s Batman has started filling potholes, handing out free fans on the Underground, and paying hospital parking tickets.",
      "sourceName": "London Anonymous Batman",
      "pinned": true,
      "createdAt": "2026-11-27T00:00:00.000Z"
    },
    {
      "id": "mem_voice_opinion",
      "category": "Creator Voice",
      "title": "Human Commentary Woven Between Verified Facts",
      "insight": "Sound like a sharp friend reacting on camera, not a wire anchor reading a teleprompter. Never narrate AI uncertainty or end with \"Tell me in the comments.\"",
      "exampleSnippet": "AI companies are turning to religion to teach right from wrong—and honestly, it’s kind of scary but also kind of smart.",
      "sourceName": "AI Moral Compass Script",
      "pinned": true,
      "createdAt": "2026-11-27T00:00:00.000Z"
    },
    {
      "id": "mem_dylan_bridges",
      "category": "Pacing & Rhythm",
      "title": "Rapid-Fire Bridge Connectors & Personal Warm-Up",
      "insight": "Open multi-story news drops with a quick relatable breath (\"Okay, I can get back to telling you what the hell is going on\"), then glue unrelated stories together with punchy bridges (\"First up...\", \"Also happening right now...\", \"And finally...\").",
      "exampleSnippet": "Okay, the marathon is over, meaning I can get back to telling you what the hell is going on in the world. First up, Elon Musk has been crazy busy...",
      "sourceName": "Dylan Page Video Analysis",
      "pinned": true,
      "createdAt": "2026-11-27T13:28:00.000Z"
    },
    {
      "id": "mem_dylan_micro_asides",
      "category": "Tone & Humor",
      "title": "Dry 2-Second Micro-Asides Before Instant Gravity Shifts",
      "insight": "Drop a sharp 1-second smirk or dry reaction on absurd tech/corporate news (\"Brain chips before GTA 7\", \"Great.\"), then immediately strip all sarcasm when switching to human tragedy (\"There was a very tragic incident...\").",
      "exampleSnippet": "And even they don’t know how to control them. Great. Also, for the first time since the Cold War...",
      "sourceName": "Dylan Page Video Analysis",
      "pinned": true,
      "createdAt": "2026-11-27T13:28:00.000Z"
    },
    {
      "id": "mem_8_story_categories",
      "category": "Editorial Compass",
      "title": "Core 8 Creator Story Categories & Non-News Deep Dives",
      "insight": "Balance breaking news with evergreen storytelling across 8 core beats: Business & Money (Chegg, McDonald's AI pricing, Johannesburg), AI & Tech Shocks (voice clones, Bitcoin/quantum), Crazy But True (Punch the monkey, Singapore AI crocodile, monk's 12 years isolation, Brazil reading sentences), Real-Story Deep Dives (Sentinel Island missionary), Sports & Celebrity (Ronaldo/Messi), Creator Drama (Speed/Kai Cenat strictly verified), Africa & Uganda, and Big World Events.",
      "exampleSnippet": "Mix verified live breaking news with evergreen Crazy But True and Real-Story Deep Dives told in a sharp human storytelling voice.",
      "sourceName": "Creator Channel Blueprint",
      "pinned": true,
      "createdAt": "2026-12-14T00:00:00.000Z"
    }
  ]$gali_memories$::jsonb,
  $gali_journal$[
    {
      "id": "journal_dylan_video_1",
      "summary": "Watched and dissected Dylan Page’s 2-minute rapid-fire roundup clip: absorbed casual opener cadence, finger-point emphasis on key numbers, dry 2-second micro-asides, and instant respectful tone shifts on tragedy.",
      "discoveredTrend": "Split-screen headline receipts + conversational bridge connectors",
      "newPatternTitle": "Dylan Page Video Cadence Absorbed",
      "timestamp": "2026-11-27T13:28:00.000Z"
    },
    {
      "id": "journal_init_1",
      "summary": "Loaded 6 foundational creator instincts covering targeted warning hooks, step-by-step consequence chains, physical scale comparisons, and respectful crisis tone control.",
      "discoveredTrend": "Top-of-screen proof stacking + 2–6s beat pacing",
      "newPatternTitle": "Creator Voice Core Initialized",
      "timestamp": "2026-11-27T00:00:00.000Z"
    }
  ]$gali_journal$::jsonb,
  '[]'::jsonb,
  $gali_tones$[
    {
      "id": "tone_dylan_gta6",
      "name": "Dylan Page (Video Cadence)",
      "platform": "TikTok",
      "baseVoice": "DylanStyle",
      "styleNotes": "Crisp British-inflected rapid-fire creator pacing; start with energetic breath launch, punch key numbers with finger-point rhythm, drop wry 1-second micro-asides on absurd tech/corporate news, and shift instantly to solemn grounded respect on tragedy.",
      "createdAt": "2026-11-27T13:28:00.000Z"
    }
  ]$gali_tones$::jsonb,
  now()
)
on conflict (id) do nothing;
