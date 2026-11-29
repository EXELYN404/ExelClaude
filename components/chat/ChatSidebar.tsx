'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageSquarePlus, Settings2, Sparkles, KeyRound, BookOpen, SlidersHorizontal, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

export type SettingsTab = 'general' | 'knowledge' | 'ai-assistant' | 'environment' | 'services';

interface ConversationSummary {
  id: string;
  name: string;
  updatedAt?: string;
  lastMessageAt?: string;
  createdAt?: string;
}

interface ChatSidebarProps {
  projectId: string;
  onOpenSettings: (tab: SettingsTab) => void;
}

function relativeTime(value?: string): string {
  if (!value) return '';
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return '';
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days}d`;
}

export default function ChatSidebar({ projectId, onOpenSettings }: ChatSidebarProps) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const loadConversations = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/projects`, { cache: 'no-store' });
      if (!response.ok) return;
      const payload = await response.json();
      const items: unknown[] = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload)
          ? payload
          : [];
      const normalized = items
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          id: String(item.id ?? ''),
          name: String(item.name ?? 'Untitled'),
          updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
          lastMessageAt: typeof item.lastMessageAt === 'string' ? item.lastMessageAt : undefined,
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : undefined,
        }))
        .filter((item) => item.id.length > 0)
        .sort((a, b) => {
          const aTime = a.lastMessageAt ?? a.updatedAt ?? a.createdAt ?? '';
          const bTime = b.lastMessageAt ?? b.updatedAt ?? b.createdAt ?? '';
          return new Date(bTime).getTime() - new Date(aTime).getTime();
        });
      setConversations(normalized);
    } catch {
      // Sidebar history is best-effort; the chat itself keeps working.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations, projectId]);

  const navigation = [
    { id: 'ai-assistant' as SettingsTab, label: 'Models', icon: Sparkles },
    { id: 'services' as SettingsTab, label: 'Keys', icon: KeyRound },
    { id: 'environment' as SettingsTab, label: 'Environment', icon: SlidersHorizontal },
    { id: 'knowledge' as SettingsTab, label: 'Knowledge', icon: BookOpen },
    { id: 'general' as SettingsTab, label: 'Settings', icon: Settings2 },
  ];

  if (collapsed) {
    return (
      <aside className="flex h-full w-12 shrink-0 flex-col items-center gap-2 border-r border-white/10 bg-[#070709] py-3">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
          title="Show sidebar"
          aria-label="Show sidebar"
        >
          <PanelLeftOpen size={15} />
        </button>
        <button
          type="button"
          onClick={() => router.push('/app')}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
          title="New chat"
          aria-label="New chat"
        >
          <MessageSquarePlus size={15} />
        </button>
        {navigation.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onOpenSettings(item.id)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
            title={item.label}
            aria-label={item.label}
          >
            <item.icon size={15} />
          </button>
        ))}
      </aside>
    );
  }

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col border-r border-white/10 bg-[#070709]">
      <div className="flex items-center justify-between px-3 pt-3">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Conversations</span>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-zinc-300"
          title="Hide sidebar"
          aria-label="Hide sidebar"
        >
          <PanelLeftClose size={13} />
        </button>
      </div>

      <button
        type="button"
        onClick={() => router.push('/app')}
        className="mx-3 mt-2 flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-white/20 hover:bg-white/[0.08]"
      >
        <MessageSquarePlus size={14} />
        New chat
      </button>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {loading ? (
          <div className="space-y-2 px-1">
            {[0, 1, 2].map((index) => (
              <div key={index} className="h-8 animate-pulse rounded-md bg-white/[0.04]" />
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-3 text-xs text-zinc-600">No conversations yet</p>
        ) : (
          <ul className="space-y-0.5">
            <AnimatePresence initial={false}>
              {conversations.map((conversation) => {
                const active = conversation.id === projectId;
                return (
                  <motion.li key={conversation.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!active) router.push(`/${conversation.id}/chat`);
                      }}
                      className={`group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                        active ? 'bg-white/[0.08] text-zinc-100' : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                      }`}
                      title={conversation.name}
                    >
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-emerald-400' : 'bg-zinc-700'}`} />
                      <span className="min-w-0 flex-1 truncate">{conversation.name}</span>
                      <span className="shrink-0 text-[10px] text-zinc-600">
                        {relativeTime(conversation.lastMessageAt ?? conversation.updatedAt ?? conversation.createdAt)}
                      </span>
                    </button>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>

      <div className="border-t border-white/10 px-2 py-2">
        <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">Navigation</p>
        {navigation.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onOpenSettings(item.id)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-200"
          >
            <item.icon size={13} />
            {item.label}
          </button>
        ))}
      </div>
    </aside>
  );
}
