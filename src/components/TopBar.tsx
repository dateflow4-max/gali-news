import { Bookmark, Brain, Compass, Plug, Sparkles } from 'lucide-react';
import type { WorkspaceSection } from '../types/studio';

interface TopBarProps {
  activeSection: WorkspaceSection;
  onSelectSection: (section: WorkspaceSection) => void;
  savedCount: number;
  brainCount: number;
  mcpCount: number;
  onOpenSaved: () => void;
  onNewStory: () => void;
}

export function TopBar({
  activeSection,
  onSelectSection,
  savedCount,
  brainCount,
  mcpCount,
  onOpenSaved,
  onNewStory,
}: TopBarProps) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0E0F12]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-3 sm:gap-8">
          <button
            type="button"
            onClick={() => onSelectSection('studio')}
            className="text-base sm:text-lg font-display font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0 hover:text-amber-400 transition-colors cursor-pointer min-h-[44px] flex items-center"
          >
            Gali News Studio
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => onSelectSection('studio')}
              className={`whitespace-nowrap shrink-0 py-1.5 border-b transition-colors cursor-pointer ${
                activeSection === 'studio'
                  ? 'text-zinc-100 border-amber-400'
                  : 'text-zinc-400 border-transparent hover:text-zinc-200'
              }`}
            >
              Script Studio
            </button>
            <button
              type="button"
              onClick={() => onSelectSection('scout')}
              className={`whitespace-nowrap shrink-0 py-1.5 border-b transition-colors cursor-pointer ${
                activeSection === 'scout'
                  ? 'text-zinc-100 border-amber-400'
                  : 'text-zinc-400 border-transparent hover:text-zinc-200'
              }`}
            >
              Story Scout
            </button>
            <button
              type="button"
              onClick={() => onSelectSection('brain')}
              className={`whitespace-nowrap shrink-0 py-1.5 border-b transition-colors cursor-pointer ${
                activeSection === 'brain'
                  ? 'text-zinc-100 border-amber-400'
                  : 'text-zinc-400 border-transparent hover:text-zinc-200'
              }`}
            >
              Creator Brain <span className="font-mono text-zinc-500 ml-0.5">{brainCount}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectSection('integrations')}
              className={`whitespace-nowrap shrink-0 py-1.5 border-b transition-colors cursor-pointer ${
                activeSection === 'integrations'
                  ? 'text-zinc-100 border-amber-400'
                  : 'text-zinc-400 border-transparent hover:text-zinc-200'
              }`}
            >
              Connections &amp; MCP{' '}
              {mcpCount > 0 && (
                <span className="font-mono text-amber-400 ml-0.5">{mcpCount}</span>
              )}
            </button>
            <button
              type="button"
              onClick={onOpenSaved}
              className="whitespace-nowrap shrink-0 py-1.5 border-b border-transparent text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
            >
              Saved Library <span className="font-mono text-zinc-500 ml-0.5">{savedCount}</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenSaved}
              className="md:hidden inline-flex items-center gap-1.5 px-3 min-h-[44px] text-xs font-medium bg-[#16181D] border border-white/10 text-zinc-200 rounded-lg active:bg-[#1E2128]"
              aria-label="Open saved scripts"
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-400" />
              <span className="font-mono">{savedCount}</span>
            </button>
            <button
              type="button"
              onClick={onNewStory}
              className="px-4 py-2 min-h-[44px] text-xs font-semibold bg-amber-400 text-[#0E0F12] rounded-lg hover:bg-amber-300 active:bg-amber-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              + New Story
            </button>
          </div>
        </div>
      </header>

      {/* Fixed Thumb-Friendly Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile workspace navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0E0F12]/95 backdrop-blur-md border-t border-white/10 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5">
          <button
            type="button"
            onClick={() => onSelectSection('studio')}
            className={`flex flex-col items-center justify-center gap-1 py-2 min-h-[56px] text-[11px] font-medium transition-colors ${
              activeSection === 'studio'
                ? 'text-amber-400 bg-amber-400/5'
                : 'text-zinc-400 active:text-zinc-100'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Studio</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('scout')}
            className={`flex flex-col items-center justify-center gap-1 py-2 min-h-[56px] text-[11px] font-medium transition-colors ${
              activeSection === 'scout'
                ? 'text-amber-400 bg-amber-400/5'
                : 'text-zinc-400 active:text-zinc-100'
            }`}
          >
            <Compass className="w-4 h-4" />
            <span>Scout</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('brain')}
            className={`flex flex-col items-center justify-center gap-1 py-2 min-h-[56px] text-[11px] font-medium transition-colors ${
              activeSection === 'brain'
                ? 'text-amber-400 bg-amber-400/5'
                : 'text-zinc-400 active:text-zinc-100'
            }`}
          >
            <Brain className="w-4 h-4" />
            <span>Brain ({brainCount})</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('integrations')}
            className={`flex flex-col items-center justify-center gap-1 py-2 min-h-[56px] text-[11px] font-medium transition-colors ${
              activeSection === 'integrations'
                ? 'text-amber-400 bg-amber-400/5'
                : 'text-zinc-400 active:text-zinc-100'
            }`}
          >
            <Plug className="w-4 h-4" />
            <span>Connect{mcpCount > 0 ? ` (${mcpCount})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSaved}
            className="flex flex-col items-center justify-center gap-1 py-2 min-h-[56px] text-[11px] font-medium text-zinc-400 active:text-zinc-100 transition-colors"
          >
            <Bookmark className="w-4 h-4" />
            <span>Saved ({savedCount})</span>
          </button>
        </div>
      </nav>
    </>
  );
}
