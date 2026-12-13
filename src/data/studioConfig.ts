import type { ScriptModeId, ScriptVibeId } from '../types/studio';

export interface ScriptModeMeta {
  id: ScriptModeId;
  label: string;
  shortDesc: string;
  defaultVibe: ScriptVibeId;
  accentHex: string;
}

export const SCRIPT_MODES: ScriptModeMeta[] = [
  {
    id: 'smart-mode',
    label: 'Smart Mode',
    shortDesc: 'Adapts tone & framing to the story automatically',
    defaultVibe: 'Investigative',
    accentHex: '#F59E0B',
  },
  {
    id: 'breaking-news',
    label: 'Breaking News',
    shortDesc: 'Urgent facts, immediate stakes, tight timeline',
    defaultVibe: 'Shocked',
    accentHex: '#EF4444',
  },
  {
    id: 'rapid-fire',
    label: 'Rapid Fire',
    shortDesc: 'Fast multi-beat rundown with punchy transitions',
    defaultVibe: 'Hype',
    accentHex: '#F97316',
  },
  {
    id: 'dot-connect',
    label: 'Dot Connect',
    shortDesc: 'Links separate events into one honest pattern',
    defaultVibe: 'Investigative',
    accentHex: '#38BDF8',
  },
  {
    id: 'world-gone-wild',
    label: 'World Gone Wild',
    shortDesc: 'Absurd, offbeat, unbelievable-but-true moments',
    defaultVibe: 'Funny',
    accentHex: '#A855F7',
  },
  {
    id: 'crisis-ground',
    label: 'Crisis Ground',
    shortDesc: 'High-stakes human reality with controlled tone',
    defaultVibe: 'Serious',
    accentHex: '#DC2626',
  },
  {
    id: 'scale-story',
    label: 'Scale Story',
    shortDesc: 'Massive numbers and mega-projects made visceral',
    defaultVibe: 'Disbelief',
    accentHex: '#10B981',
  },
  {
    id: 'record-breaker',
    label: 'Record Breaker',
    shortDesc: 'Historic firsts, milestones, and extreme feats',
    defaultVibe: 'Hype',
    accentHex: '#EAB308',
  },
  {
    id: 'political-chess',
    label: 'Political Chess',
    shortDesc: 'Elections, leverage, tariffs, and power moves',
    defaultVibe: 'Deadpan',
    accentHex: '#6366F1',
  },
  {
    id: 'story-discovery',
    label: 'Story Discovery',
    shortDesc: 'Overlooked angle beneath the surface headline',
    defaultVibe: 'Investigative',
    accentHex: '#14B8A6',
  },
];

export const SCRIPT_VIBES: ScriptVibeId[] = [
  'Hype',
  'Shocked',
  'Serious',
  'Funny',
  'Emotional',
  'Unhinged',
  'Calm',
  'Angry',
  'Deadpan',
  'Disbelief',
  'Investigative',
  'Haunted',
];

export interface StarterStory {
  label: string;
  mode: ScriptModeId;
  story: string;
}

export const STARTER_STORIES: StarterStory[] = [
  {
    label: 'London Anonymous Batman',
    mode: 'world-gone-wild',
    story:
      'An anonymous person dressed as Batman in London has been filling potholes, handing out free handheld fans on the hot London Underground, and paying hospital parking tickets for strangers while claiming Londoners have been forgotten by politicians.',
  },
  {
    label: 'Ethiopia $5B Mega Dam',
    mode: 'scale-story',
    story:
      'Ethiopia officially opened the Grand Ethiopian Renaissance Dam across the Blue Nile after 14 years of construction and $5 billion — standing 145 meters high and 2 kilometers wide, reshaping energy and Nile geopolitics across East Africa.',
  },
  {
    label: 'Global Election Dominoes',
    mode: 'dot-connect',
    story:
      'In a single week, a student-led movement unseated Serbia’s 14-year government, Brazil halted Latin America’s right-wing wave, Israel entered a high-stakes election fight, and US midterms put foreign policy on the ballot.',
  },
];

export interface ScoutCategoryPreset {
  id: string;
  label: string;
  examples: string;
  nonNewsFriendly?: boolean;
}

export const SCOUT_CATEGORY_PRESETS: ScoutCategoryPreset[] = [
  {
    id: 'Business & Money',
    label: 'Business & Money',
    examples: 'Chegg, McDonald’s AI pricing, cities running out of cash',
  },
  {
    id: 'AI & Tech Shocks',
    label: 'AI & Tech Shocks',
    examples: 'AI voice models, Google data policy, Bitcoin & quantum fears',
  },
  {
    id: 'Crazy But True',
    label: 'Crazy But True',
    examples: 'Punch the monkey, Singapore AI crocodile, monk’s 12-year isolation, Brazil reading for shorter sentences',
    nonNewsFriendly: true,
  },
  {
    id: 'Real-Story Deep Dives',
    label: 'Real-Story Deep Dives',
    examples: 'Sentinel Island missionary story, compelling human storytelling',
    nonNewsFriendly: true,
  },
  {
    id: 'Sports & Celebrity Drama',
    label: 'Sports & Celebrity Drama',
    examples: 'Ronaldo & Messi, Ronaldo’s #7 jersey',
  },
  {
    id: 'Creator & Internet Drama',
    label: 'Creator & Internet Drama',
    examples: 'Speed, Kai Cenat (careful sourcing only)',
  },
  {
    id: 'Africa & Uganda Stories',
    label: 'Africa & Uganda Stories',
    examples: 'Uganda, Kampala, Johannesburg, Ethiopia',
  },
  {
    id: 'Big World Events',
    label: 'Big World Events',
    examples: 'Major global shifts, Serbia, viral geopolitical shockwaves',
  },
];

