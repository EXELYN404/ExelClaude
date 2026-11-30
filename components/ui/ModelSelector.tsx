'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface ModelSelectorOption {
  id: string;
  name: string;
  /** Optional second line, e.g. a short capability hint. */
  description?: string;
  available?: boolean;
}

interface ModelSelectorProps {
  options: ModelSelectorOption[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  className?: string;
  /** Panel edge to align with the trigger. */
  align?: 'left' | 'right';
  /** Composers sit at the bottom of the screen, so the menu opens upwards. */
  placement?: 'top' | 'bottom';
  size?: 'sm' | 'md';
  placeholder?: string;
  title?: string;
}

interface PanelPosition {
  left: number;
  top?: number;
  bottom?: number;
  width: number;
  maxHeight: number;
}

const PANEL_WIDTH = 280;
const PANEL_MAX_HEIGHT = 320;
const GAP = 6;
const VIEWPORT_MARGIN = 12;

/**
 * The single model picker for the whole app: dashboard composer, project
 * workspace and anywhere else a model can be chosen. The menu is portalled to
 * the body with fixed positioning so it is never clipped or painted under the
 * message list, and native `<select>` is avoided so it looks the same on every
 * OS.
 */
export function ModelSelector({
  options,
  value,
  onChange,
  disabled = false,
  className = '',
  align = 'left',
  placement = 'top',
  size = 'sm',
  placeholder = 'Select model',
  title,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<PanelPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const selected = options.find((option) => option.id === value);
  const label = selected?.name ?? placeholder;

  const close = useCallback(() => setOpen(false), []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(PANEL_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
    const spaceAbove = rect.top - VIEWPORT_MARGIN - GAP;
    const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN - GAP;
    // Prefer the requested side, but flip when it cannot fit a usable list.
    const openUp =
      placement === 'top'
        ? spaceAbove >= 120 || spaceAbove >= spaceBelow
        : spaceBelow < 120 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(PANEL_MAX_HEIGHT, openUp ? spaceAbove : spaceBelow));
    const rawLeft = align === 'right' ? rect.right - width : rect.left;
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, rawLeft),
      Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN),
    );

    setPosition({
      left,
      width,
      maxHeight,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + GAP }
        : { top: rect.bottom + GAP }),
    });
  }, [align, placement]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close]);

  const handleSelect = (option: ModelSelectorOption) => {
    if (option.available === false) return;
    onChange(option.id);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const heightClass = size === 'md' ? 'h-9' : 'h-8';

  const panel =
    open && position
      ? createPortal(
          <div
            ref={panelRef}
            role="listbox"
            aria-label="Model"
            style={{
              position: 'fixed',
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              ...(position.top !== undefined ? { top: position.top } : { bottom: position.bottom }),
            }}
            className="animate-model-menu z-[999] overflow-y-auto rounded-xl border border-white/10 bg-[#18181b] p-1 shadow-2xl"
          >
            {options.length === 0 && (
              <div className="px-2.5 py-2 text-xs text-zinc-500">No models available</div>
            )}
            {options.map((option) => {
              const active = option.id === value;
              const unavailable = option.available === false;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  disabled={unavailable}
                  onClick={() => handleSelect(option)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors duration-100 ${
                    active
                      ? 'bg-white/15 text-white'
                      : unavailable
                        ? 'cursor-not-allowed text-zinc-600'
                        : 'text-zinc-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{option.name}</span>
                    {option.description && (
                      <span className="mt-0.5 block truncate text-[11px] text-zinc-500">
                        {option.description}
                      </span>
                    )}
                  </span>
                  {active && <Check size={13} className="shrink-0 text-white" />}
                </button>
              );
            })}
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={title ?? label}
        className={`${heightClass} flex w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-300 transition-colors duration-150 hover:border-white/20 hover:bg-white/[0.08] hover:text-zinc-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/25 disabled:cursor-not-allowed disabled:opacity-50`}
      >
        <span className="min-w-0 flex-1 truncate text-left">{label}</span>
        <ChevronDown
          size={12}
          className={`shrink-0 text-zinc-500 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {panel}
    </div>
  );
}

export default ModelSelector;
