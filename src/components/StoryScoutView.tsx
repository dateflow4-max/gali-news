import { useState } from 'react';
import { ArrowUpRight, Compass, ExternalLink, Search } from 'lucide-react';
import type { ScoutStory } from '../types/studio';

interface StoryScoutViewProps {
  stories: ScoutStory[];
  isLoading: boolean;
  error: string | null;
  onRunScout: (params: {
    localRegion: string;
    localCount: number;
    globalCount: number;
    nicheTopic: string;
    nicheCount: number;
  }) => Promise<void>;
  onLoadStoryIntoStudio: (story: ScoutStory) => void;
}

export function StoryScoutView({
  stories,
  isLoading,
  error,
  onRunScout,
  onLoadStoryIntoStudio,
}: StoryScoutViewProps) {
  const [localRegion, setLocalRegion] = useState('Uganda');
  const [localCount, setLocalCount] = useState(5);
  const [globalCount, setGlobalCount] = useState(8);
  const [nicheTopic, setNicheTopic] = useState('Tech, Culture & Offbeat');
  const [nicheCount, setNicheCount] = useState(5);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');

  const categories = ['All', ...Array.from(new Set(stories.map((s) => s.category)))];
  const filteredStories =
    categoryFilter === 'All' ? stories : stories.filter((s) => s.category === categoryFilter);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCategoryFilter('All');
    await onRunScout({ localRegion, localCount, globalCount, nicheTopic, nicheCount });
  };

  return (
    <div className="space-y-6">
      {/* Scout Configuration Bar */}
      <form
        onSubmit={handleSubmit}
        className="bg-[#16181D] border border-white/8 rounded-xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-display font-semibold text-zinc-100">
              Story Discovery Scout
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Searches live news wires, local outlets, Reddit, and social trends to pull scriptable
              angles with concrete facts — never dry headlines.
            </p>
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="px-4 py-2.5 rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-45 transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            {isLoading ? 'Scouting Live Stories...' : 'Scout Stories Now'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-4 border-t border-white/8">
          <label className="space-y-1">
            <span className="block text-xs text-zinc-400">Local Beat</span>
            <input
              type="text"
              value={localRegion}
              onChange={(e) => setLocalRegion(e.target.value)}
              className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-xs text-zinc-400">Local Count</span>
            <input
              type="number"
              min={0}
              max={10}
              value={localCount}
              onChange={(e) => setLocalCount(Number(e.target.value))}
              className="w-full font-mono bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-xs text-zinc-400">Global Count</span>
            <input
              type="number"
              min={1}
              max={15}
              value={globalCount}
              onChange={(e) => setGlobalCount(Number(e.target.value))}
              className="w-full font-mono bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-xs text-zinc-400">Niche Category</span>
            <input
              type="text"
              value={nicheTopic}
              onChange={(e) => setNicheTopic(e.target.value)}
              className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-xs text-zinc-400">Niche Count</span>
            <input
              type="number"
              min={0}
              max={10}
              value={nicheCount}
              onChange={(e) => setNicheCount(Number(e.target.value))}
              className="w-full font-mono bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70"
            />
          </label>
        </div>
      </form>

      {error && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="bg-[#16181D] border border-white/8 rounded-xl p-12 text-center space-y-3">
          <div className="w-8 h-8 mx-auto border-2 border-amber-400/25 border-t-amber-400 rounded-full animate-spin" />
          <p className="text-sm font-display font-semibold text-zinc-100">
            Scanning local & global beats...
          </p>
          <p className="text-xs text-zinc-400">
            Pulling concrete numbers, scroll-stopper angles, and verification links.
          </p>
        </div>
      ) : stories.length === 0 ? (
        <div className="bg-[#14161B] border border-dashed border-white/10 rounded-xl p-12 text-center space-y-3">
          <Compass className="w-8 h-8 text-amber-400/80 mx-auto" />
          <h2 className="text-base font-display font-semibold text-zinc-100">
            Ready to Scout Today’s Best Angles
          </h2>
          <p className="text-sm text-zinc-400 max-w-lg mx-auto">
            Click “Scout Stories Now” to pull ranked local, global, and offbeat stories you can
            load straight into the Script Studio.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Category Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-amber-400 text-[#0E0F12] font-semibold'
                    : 'bg-[#16181D] border border-white/8 text-zinc-300 hover:border-white/20'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredStories.map((story) => (
              <article
                key={story.id}
                className="bg-[#16181D] border border-white/8 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className="font-mono text-amber-400">{story.category}</span>
                    <span className="truncate">{story.verificationSource}</span>
                  </div>

                  <h3 className="text-base font-display font-semibold text-zinc-100 leading-snug text-balance">
                    {story.headline}
                  </h3>

                  <p className="text-xs text-zinc-300 leading-relaxed">{story.summary}</p>

                  <div className="pt-2 border-t border-white/6 space-y-1.5 text-xs">
                    <p className="text-zinc-200">
                      <span className="text-zinc-500 font-medium">Strongest angle: </span>
                      {story.strongestAngle}
                    </p>
                    <p className="text-zinc-400">
                      <span className="text-zinc-500 font-medium">Why it stops a scroll: </span>
                      {story.scrollStopperReason}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-3">
                  {story.url ? (
                    <a
                      href={story.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      Source
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="text-xs text-zinc-500">{story.verificationSource}</span>
                  )}

                  <button
                    type="button"
                    onClick={() => onLoadStoryIntoStudio(story)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E2128] border border-amber-400/45 text-amber-200 text-xs font-semibold hover:bg-amber-400/15 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Load into Studio
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
