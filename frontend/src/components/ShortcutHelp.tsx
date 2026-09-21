/**
 * ShortcutHelp.tsx
 *
 * Minimal keyboard shortcut reference panel.
 * Triggered from the Header help icon.
 * Displays all available keyboard shortcuts in a restrained, readable format.
 */

import React, { useState, useEffect, useRef } from 'react';
import { HelpCircle, X } from 'lucide-react';

const shortcuts = [
  { key: 'F', label: 'Toggle fullscreen' },
  { key: 'D', label: 'Toggle diagnostics' },
  { key: 'M', label: 'Mute alerts' },
  { key: 'O', label: 'Toggle overlay boxes' },
  { key: '←', label: 'Inspect previous point' },
  { key: '→', label: 'Inspect next point' },
  { key: 'Esc', label: 'Close panel / exit fullscreen' },
];

export const ShortcutHelp: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  return (
    <div className="relative" ref={panelRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="p-2.5 rounded border transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
        style={{
          borderColor: 'var(--color-border)',
          color: 'var(--color-text-secondary)',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = 'var(--color-text-primary)';
          e.currentTarget.style.backgroundColor = 'var(--color-surface-raised)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = 'var(--color-text-secondary)';
          e.currentTarget.style.backgroundColor = '';
        }}
        title="Keyboard shortcuts"
        aria-label="Show keyboard shortcuts"
        aria-expanded={isOpen}
      >
        <HelpCircle className="w-4 h-4" />
      </button>

      {isOpen && (
        <div
          className="absolute right-full mr-2 top-full mt-2 z-50 border rounded-md shadow-lg p-3 min-w-[200px] max-h-[60vh] overflow-y-auto"
          style={{
            backgroundColor: 'var(--color-surface)',
            borderColor: 'var(--color-border)',
          }}
        >
          <div className="flex items-center justify-between mb-2">
            <span
              className="text-[11px] font-mono font-semibold tracking-wider uppercase"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              Shortcuts
            </span>
            <button
              onClick={() => setIsOpen(false)}
              className="p-0.5 rounded"
              style={{ color: 'var(--color-text-muted)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'var(--color-text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = 'var(--color-text-muted)';
              }}
              aria-label="Close shortcuts panel"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="space-y-1.5">
            {shortcuts.map((s) => (
              <div key={s.key} className="flex items-center justify-between text-xs">
                <span className="font-mono" style={{ color: 'var(--color-text-secondary)' }}>
                  {s.label}
                </span>
                <kbd
                  className="px-1.5 py-0.5 rounded border text-[10px] font-mono"
                  style={{
                    backgroundColor: 'var(--color-bg)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-text-primary)',
                  }}
                >
                  {s.key}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
