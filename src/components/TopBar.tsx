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
    <header className="border-b border-white/8 bg-[#0E0F12]/95 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onSelectSection('studio')}
          className="text-lg font-display font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0 hover:text-amber-400 transition-colors cursor-pointer min-h-[40px] flex items-center"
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

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onNewStory}
            className="px-4 py-2 min-h-[40px] text-xs font-semibold bg-amber-400 text-[#0E0F12] rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Story
          </button>
        </div>
      </div>

      {/* Compact mobile section links (touch targets >= 44px) */}
      <div className="md:hidden border-t border-white/6 px-4 py-1 flex items-center gap-5 overflow-x-auto text-xs font-medium">
        <button
          type="button"
          onClick={() => onSelectSection('studio')}
          className={`whitespace-nowrap shrink-0 py-2.5 min-h-[44px] ${
            activeSection === 'studio' ? 'text-amber-400 font-semibold' : 'text-zinc-400'
          }`}
        >
          Script Studio
        </button>
        <button
          type="button"
          onClick={() => onSelectSection('scout')}
          className={`whitespace-nowrap shrink-0 py-2.5 min-h-[44px] ${
            activeSection === 'scout' ? 'text-amber-400 font-semibold' : 'text-zinc-400'
          }`}
        >
          Story Scout
        </button>
        <button
          type="button"
          onClick={() => onSelectSection('brain')}
          className={`whitespace-nowrap shrink-0 py-2.5 min-h-[44px] ${
            activeSection === 'brain' ? 'text-amber-400 font-semibold' : 'text-zinc-400'
          }`}
        >
          Creator Brain ({brainCount})
        </button>
        <button
          type="button"
          onClick={() => onSelectSection('integrations')}
          className={`whitespace-nowrap shrink-0 py-2.5 min-h-[44px] ${
            activeSection === 'integrations' ? 'text-amber-400 font-semibold' : 'text-zinc-400'
          }`}
        >
          MCP &amp; Keys{mcpCount > 0 ? ` (${mcpCount})` : ''}
        </button>
        <button
          type="button"
          onClick={onOpenSaved}
          className="whitespace-nowrap shrink-0 py-2.5 min-h-[44px] text-zinc-400"
        >
          Saved ({savedCount})
        </button>
      </div>
    </header>
  );
}
