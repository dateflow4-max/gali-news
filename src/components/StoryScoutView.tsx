import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  Calendar,
  Compass,
  ExternalLink,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { SCOUT_CATEGORY_PRESETS } from '../data/studioConfig';
import type {
  AiModelChoice,
  ProviderAvailability,
  SavedScoutStory,
  ScoutBatchMeta,
  ScoutStory,
} from '../types/studio';
import { ModelSelector } from './ModelSelector';

interface StoryScoutViewProps {
  stories: ScoutStory[];
  scoutMeta: ScoutBatchMeta | null;
  savedScoutStories: SavedScoutStory[];
  isLoading: boolean;
  verifyingStoryId: string | null;
  error: string | null;
  onRunScout: (params: {
    localRegion: string;
    localCount: number;
    globalCount: number;
    nicheTopic: string;
    nicheCount: number;
    selectedCategories: string[];
  }) => Promise<void>;
  onLoadStoryIntoStudio: (story: ScoutStory) => void;
  onSaveScoutStory: (story: ScoutStory) => void;
  onDeleteSavedScoutStory: (id: string) => void;
  onVerifyScoutStory: (story: ScoutStory) => Promise<void>;
  scoutAiProvider: AiModelChoice;
  onChangeScoutAiProvider: (provider: AiModelChoice) => void;
  scoutCustomModel: string;
  onChangeScoutCustomModel: (model: string) => void;
  providerAvailability: ProviderAvailability;
}

export function StoryScoutView({
  stories,
  scoutMeta,
  savedScoutStories,
  isLoading,
  verifyingStoryId,
  error,
  onRunScout,
  onLoadStoryIntoStudio,
  onSaveScoutStory,
  onDeleteSavedScoutStory,
  onVerifyScoutStory,
  scoutAiProvider,
  onChangeScoutAiProvider,
  scoutCustomModel,
  onChangeScoutCustomModel,
  providerAvailability,
}: StoryScoutViewProps) {
  const [localRegion, setLocalRegion] = useState('Uganda');
  const [localCount, setLocalCount] = useState(5);
  const [globalCount, setGlobalCount] = useState(8);
  const [nicheTopic, setNicheTopic] = useState('Crazy But True & Real-Story Deep Dives');
  const [nicheCount, setNicheCount] = useState(5);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() =>
    SCOUT_CATEGORY_PRESETS.map((c) => c.id)
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [savedCategoryFilter, setSavedCategoryFilter] = useState<string>('All');
  const [scoutTab, setScoutTab] = useState<'discovered' | 'saved'>('discovered');

  const categories = ['All', ...Array.from(new Set(stories.map((s) => s.category)))];
  const filteredStories =
    categoryFilter === 'All' ? stories : stories.filter((s) => s.category === categoryFilter);

  const savedCategories = [
    'All',
    ...Array.from(new Set(savedScoutStories.map((item) => item.story.category))),
  ];
  const filteredSavedStories =
    savedCategoryFilter === 'All'
      ? savedScoutStories
      : savedScoutStories.filter((item) => item.story.category === savedCategoryFilter);

  const toggleCategory = (id: string) => {
    setSelectedCategories((prev) => {
      if (prev.includes(id)) {
        return prev.length === 1 ? prev : prev.filter((item) => item !== id);
      }
      return [...prev, id];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCategoryFilter('All');
    setScoutTab('discovered');
    await onRunScout({
      localRegion,
      localCount,
      globalCount,
      nicheTopic,
      nicheCount,
      selectedCategories,
    });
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
              Scouts breaking news, business &amp; tech twists, creator drama, plus non-news Crazy But True and Real-Story Deep Dives.
            </p>
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="w-full sm:w-auto justify-center px-4 py-2.5 min-h-[44px] rounded-lg bg-amber-400 text-[#0E0F12] text-xs font-semibold hover:bg-amber-300 disabled:opacity-45 transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            {isLoading ? 'Scouting Stories...' : 'Scout Stories Now'}
          </button>
        </div>

        {/* Story Sorting & Scouting AI Engine */}
        <div className="pt-4 border-t border-white/8">
          <ModelSelector
            label="Story Sorting & Scouting AI Model"
            helperText="Sorts RSS pool & runs verification"
            provider={scoutAiProvider}
            onChangeProvider={onChangeScoutAiProvider}
            customModel={scoutCustomModel}
            onChangeCustomModel={onChangeScoutCustomModel}
            providerAvailability={providerAvailability}
          />
        </div>

        {/* 8 Creator Story Beats (News + Non-News Viral Stories) */}
        <div className="pt-4 border-t border-white/8 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-zinc-300">
              Story Beats to Scout ({selectedCategories.length} of {SCOUT_CATEGORY_PRESETS.length} active)
            </span>
            <button
              type="button"
              onClick={() => setSelectedCategories(SCOUT_CATEGORY_PRESETS.map((c) => c.id))}
              className="text-amber-300 hover:underline cursor-pointer"
            >
              Select All 8 Beats
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {SCOUT_CATEGORY_PRESETS.map((cat) => {
              const active = selectedCategories.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1E2128] border-amber-400/50 text-zinc-100'
                      : 'bg-[#0E0F12]/70 border-white/6 text-zinc-400 hover:border-white/15'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{cat.label}</span>
                    {cat.nonNewsFriendly && (
                      <span className="text-[10px] font-mono text-amber-400/90 shrink-0">
                        Non-News
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-1 line-clamp-1">{cat.examples}</p>
                </button>
              );
            })}
          </div>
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
            <span className="block text-xs text-zinc-400">Custom Focus</span>
            <input
              type="text"
              value={nicheTopic}
              onChange={(e) => setNicheTopic(e.target.value)}
              className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400/70"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-xs text-zinc-400">Focus Count</span>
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

      {/* Scout Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setScoutTab('discovered')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              scoutTab === 'discovered'
                ? 'bg-[#1E2128] text-amber-300 border border-amber-400/40'
                : 'text-zinc-400 hover:text-zinc-200 bg-[#16181D]'
            }`}
          >
            Discovered Feed ({stories.length})
          </button>
          <button
            type="button"
            onClick={() => setScoutTab('saved')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
              scoutTab === 'saved'
                ? 'bg-[#1E2128] text-amber-300 border border-amber-400/40'
                : 'text-zinc-400 hover:text-zinc-200 bg-[#16181D]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            Saved Stories ({savedScoutStories.length})
          </button>
        </div>

        {scoutTab === 'discovered' && stories.length > 0 && (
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
        )}

        {scoutTab === 'saved' && savedScoutStories.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {savedCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSavedCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  savedCategoryFilter === cat
                    ? 'bg-amber-400 text-[#0E0F12] font-semibold'
                    : 'bg-[#16181D] border border-white/8 text-zinc-300 hover:border-white/20'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {scoutTab === 'discovered' && scoutMeta && !isLoading && (
        <div className="bg-[#16181D] border border-emerald-500/25 rounded-xl px-4 py-3 text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              {scoutMeta.rssPoolCount
                ? `Pulled ${scoutMeta.rssPoolCount} live credible RSS articles (0 credits) + Fact-Check Gate`
                : scoutMeta.searchUsed
                  ? `Google Search Fact-Check & Freshness Gate (${scoutMeta.verifiedAt})`
                  : `Fact-Check Audit (${scoutMeta.verifiedAt})`}
            </span>
            <span className="font-mono text-[11px] text-zinc-400">
              {scoutMeta.rejectedCount > 0
                ? `Blocked ${scoutMeta.rejectedCount} unverified/old item(s)`
                : 'All returned stories passed verification'}
            </span>
          </div>
          {scoutMeta.rejectedNotes.length > 0 && (
            <p className="text-[11px] text-zinc-400">
              Filtered out: {scoutMeta.rejectedNotes.join(' · ')}
            </p>
          )}
        </div>
      )}

      {scoutTab === 'discovered' ? (
        isLoading ? (
          <div className="bg-[#16181D] border border-white/8 rounded-xl p-12 text-center space-y-3">
            <div className="w-8 h-8 mx-auto border-2 border-amber-400/25 border-t-amber-400 rounded-full animate-spin" />
            <p className="text-sm font-display font-semibold text-zinc-100">
              Scouting &amp; Running Live Google Search Fact-Check Gate...
            </p>
            <p className="text-xs text-zinc-400">
              Filtering out fake clickbait, satire rumors, and old news before showing results.
            </p>
          </div>
        ) : stories.length === 0 ? (
          <div className="bg-[#14161B] border border-dashed border-white/10 rounded-xl p-12 text-center space-y-3">
            <Compass className="w-8 h-8 text-amber-400/80 mx-auto" />
            <h2 className="text-base font-display font-semibold text-zinc-100">
              Ready to Scout Scriptable Stories &amp; Deep Dives
            </h2>
            <p className="text-sm text-zinc-400 max-w-lg mx-auto">
              Pick the story beats above and click “Scout Stories Now” to pull ranked news, Crazy But True picks, and Real-Story Deep Dives to save for later or load into Studio.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredStories.map((story) => {
              const isSaved = savedScoutStories.some((item) => item.story.id === story.id);
              const isChecking = verifyingStoryId === story.id;
              const isFlagged =
                story.verificationStatus === 'false-or-satire' ||
                story.verificationStatus === 'outdated' ||
                story.verificationStatus === 'unverified';
              return (
                <article
                  key={story.id}
                  className="bg-[#16181D] border border-white/8 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                      <span className="font-mono text-amber-400">{story.category}</span>
                      <span className="truncate">{story.verificationSource}</span>
                    </div>

                    {(story.publishedDate || story.freshnessTag || story.factCheckNote) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
                        {story.publishedDate && (
                          <span className="inline-flex items-center gap-1 text-zinc-300">
                            <Calendar className="w-3 h-3 text-zinc-500" />
                            {story.publishedDate}
                          </span>
                        )}
                        {story.freshnessTag && (
                          <span className="text-amber-300/90">{story.freshnessTag}</span>
                        )}
                        {story.factCheckNote && (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              isFlagged ? 'text-red-300' : 'text-emerald-300'
                            }`}
                          >
                            {isFlagged ? (
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                            ) : (
                              <ShieldCheck className="w-3 h-3 shrink-0" />
                            )}
                            <span className="line-clamp-1">{story.factCheckNote}</span>
                          </span>
                        )}
                      </div>
                    )}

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

                  <div className="pt-3 border-t border-white/8 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center flex-wrap gap-2">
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
                        onClick={() => onVerifyScoutStory(story)}
                        disabled={isChecking}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs bg-white/5 text-emerald-300 hover:bg-emerald-500/15 border border-emerald-500/30 disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {isChecking ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3 h-3" />
                        )}
                        {isChecking ? 'Checking...' : 'Re-Verify'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onSaveScoutStory(story)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs transition-colors cursor-pointer ${
                          isSaved
                            ? 'bg-amber-400/20 text-amber-300 border border-amber-400/50'
                            : 'bg-white/5 text-zinc-300 hover:bg-white/10 border border-white/10'
                        }`}
                      >
                        <Bookmark className="w-3 h-3" />
                        {isSaved ? 'Saved' : 'Save for Later'}
                      </button>
                    </div>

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
              );
            })}
          </div>
        )
      ) : savedScoutStories.length === 0 ? (
        <div className="bg-[#14161B] border border-dashed border-white/10 rounded-xl p-12 text-center space-y-3">
          <Bookmark className="w-8 h-8 text-amber-400/80 mx-auto" />
          <h2 className="text-base font-display font-semibold text-zinc-100">
            No Saved Stories Yet
          </h2>
          <p className="text-sm text-zinc-400 max-w-md mx-auto">
            Click “Save for Later” on any discovered story in the scout feed to keep it here for future script production.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSavedStories.map((item) => {
            const story = item.story;
            const isChecking = verifyingStoryId === story.id;
            const isFlagged =
              story.verificationStatus === 'false-or-satire' ||
              story.verificationStatus === 'outdated' ||
              story.verificationStatus === 'unverified';
            return (
              <article
                key={item.id}
                className="bg-[#16181D] border border-white/8 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className="font-mono text-amber-400">{story.category}</span>
                    <span className="text-zinc-500 text-[11px]">
                      Saved {new Date(item.savedAt).toLocaleDateString()}
                    </span>
                  </div>

                  {(story.publishedDate || story.factCheckNote) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono">
                      {story.publishedDate && (
                        <span className="inline-flex items-center gap-1 text-zinc-300">
                          <Calendar className="w-3 h-3 text-zinc-500" />
                          {story.publishedDate}
                        </span>
                      )}
                      {story.factCheckNote && (
                        <span
                          className={`inline-flex items-center gap-1 ${
                            isFlagged ? 'text-red-300' : 'text-emerald-300'
                          }`}
                        >
                          {isFlagged ? (
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                          ) : (
                            <ShieldCheck className="w-3 h-3 shrink-0" />
                          )}
                          <span>{story.factCheckNote}</span>
                        </span>
                      )}
                    </div>
                  )}

                  <h3 className="text-base font-display font-semibold text-zinc-100 leading-snug text-balance">
                    {story.headline}
                  </h3>

                  <p className="text-xs text-zinc-300 leading-relaxed">{story.summary}</p>

                  <div className="pt-2 border-t border-white/6 space-y-1.5 text-xs">
                    <p className="text-zinc-200">
                      <span className="text-zinc-500 font-medium">Strongest angle: </span>
                      {story.strongestAngle}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onDeleteSavedScoutStory(item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs hover:bg-red-500/20 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>

                    <button
                      type="button"
                      onClick={() => onVerifyScoutStory(story)}
                      disabled={isChecking}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-emerald-500/30 text-emerald-300 text-xs hover:bg-emerald-500/15 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {isChecking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      {isChecking ? 'Checking...' : 'Re-Verify'}
                    </button>
                  </div>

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
            );
          })}
        </div>
      )}
    </div>
  );
}
