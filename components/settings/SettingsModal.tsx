/**
 * Settings Modal Base Component
 * Provides modal wrapper for settings
 */
import React, { ReactNode } from 'react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}

export function SettingsModal({ isOpen, onClose, title, icon, children }: SettingsModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      
      <div className="absolute inset-y-0 right-0 max-w-3xl w-full bg-zinc-900 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-zinc-950 to-zinc-900 border-b border-zinc-800 ">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {icon && (
                <div className="p-2 bg-zinc-900 rounded-lg shadow-sm text-zinc-400 ">
                  {icon}
                </div>
              )}
              <div>
                <h2 className="text-xl font-semibold text-zinc-100 ">
                  {title}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Configure your project settings
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-zinc-800 rounded-lg text-zinc-500 hover:text-zinc-400 transition-all"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-hidden bg-zinc-950 ">
          {children}
        </div>
      </div>
    </div>
  );
}