import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { SavedScript } from '../types/studio';

interface SavedScriptsDrawerProps {
  isOpen: boolean;
  scripts: SavedScript[];
  onClose: () => void;
  onLoad: (saved: SavedScript) => void;
  onDelete: (id: string) => void;
}

export function SavedScriptsDrawer({
  isOpen,
  scripts,
  onClose,
  onLoad,
  onDelete,
}: SavedScriptsDrawerProps) {
  const [query, setQuery] = useState('');

  if (!isOpen) return null;

  const filtered = scripts.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.deck.title.toLowerCase().includes(q) ||
      item.deck.resolvedMode.toLowerCase().includes(q) ||
      item.storyInput.toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs">
      <div className="w-full max-w-md bg-[#121418] border-l border-white/10 h-full flex flex-col">
        <div className="px-5 py-4 border-b border-white/8 flex items-center justify-between">
          <div>
            <h2 className="text-base font-display font-semibold text-zinc-100">
              Saved Scripts Library
            </h2>
            <p className="text-xs text-zinc-400">Stored locally in your browser (up to 30).</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-lg hover:bg-white/6 cursor-pointer"
            aria-label="Close library"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-white/8">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved scripts..."
            className="w-full bg-[#0E0F12] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/70"
          />
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/8">
          {filtered.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">
              {scripts.length === 0
                ? 'No saved scripts yet. Generate a deck and click Save.'
                : 'No saved scripts match that search.'}
            </div>
          ) : (
            filtered.map((item) => (
              <div key={item.id} className="p-4 hover:bg-white/[0.02] transition-colors space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      onLoad(item);
                      onClose();
                    }}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                      <span className="text-amber-400">{item.deck.resolvedMode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.deck.resolvedVibe}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{item.deck.wordCount}w</span>
                    </div>
                    <h3 className="text-sm font-display font-semibold text-zinc-100 mt-0.5 truncate">
                      {item.deck.title}
                    </h3>
                    <p className="text-xs text-zinc-400 line-clamp-2 mt-1">{item.deck.hook}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDelete(item.id)}
                    className="p-1.5 text-zinc-500 hover:text-red-400 transition-colors cursor-pointer shrink-0"
                    aria-label="Delete saved script"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
