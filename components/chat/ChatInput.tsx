"use client";

import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { SendHorizontal, MessageSquare, Bot, Square, Brain, X, Sparkles, FileText, Loader2, Paperclip } from 'lucide-react';
import { ModelSelector } from '@/components/ui/ModelSelector';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const DOCUMENT_PATTERN =
  /\.(pdf|txt|md|markdown|csv|tsv|json|jsonc|ya?ml|toml|ini|log|xml|html?|css|scss|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|swift|php|sh|sql|graphql|gql|vue|svelte)$/i;
const DOCUMENT_MIME = /^(text\/|application\/(json|xml|pdf|x-yaml|yaml|sql|graphql|toml))/i;

interface UploadedImage {
  id: string;
  filename: string;
  path: string;
  url: string;
  assetUrl?: string;
  publicUrl?: string;
  kind?: 'image' | 'document';
  mime?: string;
  size?: number;
  displayName?: string;
}

interface ModelPickerOption {
  id: string;
  name: string;
  cli: string;
  cliName: string;
  available: boolean;
}

interface CliPickerOption {
  id: string;
  name: string;
  available: boolean;
}

import { useTranslation } from '@/contexts/I18nContext';

export interface SelectedPreviewElement {
  tag: string;
  id?: string;
  className?: string;
  text?: string;
  selector: string;
  route?: string;
}

interface ChatInputProps {
  onSendMessage: (message: string, images?: UploadedImage[], attachments?: UploadedImage[]) => void;
  onStop?: () => void;
  /** The stop request is in flight: the work is ending, not cancelled yet. */
  isCancelling?: boolean;
  disabled?: boolean;
  placeholder?: string;
  mode?: 'act' | 'chat';
  onModeChange?: (mode: 'act' | 'chat') => void;
  projectId?: string;
  preferredCli?: string;
  selectedModel?: string;
  thinkingMode?: boolean;
  onThinkingModeChange?: (enabled: boolean) => void;
  modelOptions?: ModelPickerOption[];
  onModelChange?: (option: ModelPickerOption) => void;
  modelChangeDisabled?: boolean;
  cliOptions?: CliPickerOption[];
  onCliChange?: (cliId: string) => void;
  cliChangeDisabled?: boolean;
  isRunning?: boolean;
  selectedElement?: SelectedPreviewElement | null;
  onClearSelectedElement?: () => void;
}

export default function ChatInput({
  onSendMessage,
  onStop,
  isCancelling = false,
  disabled = false,
  placeholder = "Ask EXELYN AI...",
  mode = 'act',
  onModeChange,
  projectId,
  preferredCli = 'claude',
  selectedModel = '',
  thinkingMode = false,
  onThinkingModeChange,
  modelOptions = [],
  onModelChange,
  modelChangeDisabled = false,
  onCliChange,
  cliChangeDisabled = false,
  isRunning = false,
  selectedElement = null,
  onClearSelectedElement,
}: ChatInputProps) {
  const { t } = useTranslation();
  const [message, setMessage] = useState('');
  const [uploadedImages, setUploadedImages] = useState<UploadedImage[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const submissionLockRef = useRef(false);
  const promptHistoryRef = useRef<string[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const draftBeforeHistoryRef = useRef<string>('');
  const supportsImageUpload = true;
  const showThinkingToggle = preferredCli === 'claude' && typeof onThinkingModeChange === 'function';

  const modelOptionsForCli = useMemo(
    () => modelOptions.filter(option => option.cli === preferredCli),
    [modelOptions, preferredCli]
  );

  const selectedModelValue = useMemo(() => {
    return modelOptionsForCli.some(opt => opt.id === selectedModel) ? selectedModel : '';
  }, [modelOptionsForCli, selectedModel]);

  useEffect(() => {
    if (!disabled && !cliChangeDisabled && !modelChangeDisabled) {
      textareaRef.current?.focus();
    }
  }, [disabled, cliChangeDisabled, modelChangeDisabled]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
    }

    // Prevent multiple submissions with both state and ref locks
    if (isSubmitting || disabled || isUploading || isRunning || submissionLockRef.current) {
      return;
    }

    if (!message.trim() && uploadedImages.length === 0) {
      return;
    }

    const documentAttachments = uploadedImages.filter((item) => item.kind === 'document');

    // Set both state and ref locks immediately
    setIsSubmitting(true);
    submissionLockRef.current = true;

    try {
      const trimmedMessage = message.trim();
      if (trimmedMessage) {
        const hist = promptHistoryRef.current;
        if (hist[hist.length - 1] !== trimmedMessage) {
          hist.push(trimmedMessage);
          if (hist.length > 50) hist.shift();
        }
      }
      historyIndexRef.current = -1;
      draftBeforeHistoryRef.current = '';
      // Images and documents travel separately so the server can route vision
      // turns and text extraction independently.
      const imageAttachments = uploadedImages.filter((item) => item.kind !== 'document');
      onSendMessage(
        trimmedMessage,
        imageAttachments,
        documentAttachments.length > 0 ? documentAttachments : undefined,
      );
      setMessage('');
      setUploadedImages([]);
      if (textareaRef.current) {
        textareaRef.current.style.height = '44px';
      }
    } finally {
      // Reset submission locks after a reasonable delay
      setTimeout(() => {
        setIsSubmitting(false);
        submissionLockRef.current = false;
      }, 200);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (!e.shiftKey || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      // Check all locks before submitting
      if (!isSubmitting && !disabled && !isUploading && !isRunning && !submissionLockRef.current && (message.trim() || uploadedImages.length > 0)) {
        handleSubmit();
      }
      return;
    }

    // Terminal/Lovable-style prompt history navigation with ArrowUp / ArrowDown
    const history = promptHistoryRef.current;
    if (history.length === 0) return;

    const el = e.currentTarget;
    const isAtStart = el.selectionStart === 0 && el.selectionEnd === 0;
    const isAtEnd = el.selectionStart === message.length && el.selectionEnd === message.length;

    if (e.key === 'ArrowUp' && isAtStart && !message.includes('\n')) {
      e.preventDefault();
      if (historyIndexRef.current === -1) {
        draftBeforeHistoryRef.current = message;
        historyIndexRef.current = history.length - 1;
      } else if (historyIndexRef.current > 0) {
        historyIndexRef.current -= 1;
      }
      setMessage(history[historyIndexRef.current] ?? '');
    } else if (e.key === 'ArrowDown' && isAtEnd && historyIndexRef.current !== -1) {
      e.preventDefault();
      if (historyIndexRef.current < history.length - 1) {
        historyIndexRef.current += 1;
        setMessage(history[historyIndexRef.current] ?? '');
      } else {
        historyIndexRef.current = -1;
        setMessage(draftBeforeHistoryRef.current);
      }
    }
  };

  /** Rewrites the draft into a precise prompt; the user reviews it before sending. */
  const enhancePrompt = async () => {
    const draft = message.trim();
    if (!draft || isEnhancing || disabled || isRunning) return;

    setIsEnhancing(true);
    try {
      const response = await fetch(`${API_BASE}/api/enhance-prompt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: draft,
          mode: mode === 'chat' ? 'chat' : 'agent',
          projectId,
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { success?: boolean; prompt?: string }
        | null;
      if (data?.success && typeof data.prompt === 'string' && data.prompt.trim()) {
        setMessage(data.prompt.trim());
        requestAnimationFrame(() => {
          adjustTextareaHeight();
          textareaRef.current?.focus();
        });
      }
    } catch {
      // Keep the draft untouched when the rewrite is unavailable.
    } finally {
      setIsEnhancing(false);
    }
  };

  const adjustTextareaHeight = () => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = '44px';
      const scrollHeight = textarea.scrollHeight;
      textarea.style.height = `${Math.min(scrollHeight, 200)}px`;
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    console.log('📸 File input change event triggered:', {
      hasFiles: !!e.target.files,
      fileCount: e.target.files?.length || 0,
      files: Array.from(e.target.files || []).map(f => ({
        name: f.name,
        size: f.size,
        type: f.type,
        lastModified: f.lastModified
      }))
    });

    const files = e.target.files;
    if (!files) {
      console.log('📸 No files selected');
      return;
    }

    console.log('📸 Calling handleFiles with files');
    await handleFiles(files);
  };

  const removeImage = (id: string) => {
    setUploadedImages(prev => {
      const imageToRemove = prev.find(img => img.id === id);
      if (imageToRemove) {
        URL.revokeObjectURL(imageToRemove.url);
      }
      return prev.filter(img => img.id !== id);
    });
  };

  // Handle files (for both drag drop and file input)
  const handleFiles = useCallback(async (files: FileList) => {
    if (!projectId) {
      console.error('❌ No project ID available for image upload');
      alert('No project selected. Please choose a project first.');
      return;
    }

    console.log('📸 Starting image upload process:', {
      projectId,
      cli: preferredCli,
      fileCount: files.length
    });

    setIsUploading(true);

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];

        const isImage = file.type.startsWith('image/');
        const isDocument = DOCUMENT_PATTERN.test(file.name) || DOCUMENT_MIME.test(file.type);
        if (!isImage && !isDocument) {
          alert(`Format file belum didukung: ${file.name}`);
          continue;
        }
        if (file.size > MAX_ATTACHMENT_BYTES) {
          alert(`File terlalu besar (maks 10MB): ${file.name}`);
          continue;
        }

        console.log(`📎 Uploading file ${i + 1}/${files.length}:`, file.name);

        const formData = new FormData();
        formData.append('file', file);

        const response = await fetch(`${API_BASE}/api/assets/${projectId}/upload`, {
          method: 'POST',
          body: formData
        });

        if (!response.ok) {
          const errorText = await response.text();
          console.error(`❌ Upload failed for ${file.name}:`, response.status, errorText);
          throw new Error(`Failed to upload ${file.name}: ${response.status} ${errorText}`);
        }

        const result = await response.json();
        console.log('✅ Image upload successful:', result);
        const imageUrl = URL.createObjectURL(file);

        const newImage: UploadedImage = {
          id: crypto.randomUUID(),
          filename: result.filename,
          path: result.absolute_path ?? result.path,
          url: imageUrl,
          assetUrl: `/api/assets/${projectId}/${result.filename}`,
          publicUrl: typeof result.public_url === 'string' ? result.public_url : undefined,
          kind: isImage ? 'image' : 'document',
          mime: typeof result.mime === 'string' ? result.mime : file.type,
          size: file.size,
          displayName: typeof result.original_filename === 'string' ? result.original_filename : file.name,
        };

        console.log('📸 Created UploadedImage object:', newImage);
        setUploadedImages(prev => {
          const updatedImages = [...prev, newImage];
          console.log('📸 Updated uploadedImages state:', {
            totalCount: updatedImages.length,
            images: updatedImages.map(img => ({
              id: img.id,
              filename: img.filename,
              hasPath: !!img.path,
              hasAssetUrl: !!img.assetUrl,
              hasPublicUrl: !!img.publicUrl
            }))
          });
          return updatedImages;
        });
      }
    } catch (error) {
      console.error('❌ Upload failed:', error);
      alert('Upload gagal. Coba lagi.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }, [projectId, supportsImageUpload, preferredCli]);

  useEffect(() => {
    adjustTextareaHeight();
  }, [message]);

  // Handle clipboard paste for images
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!projectId || !supportsImageUpload) return;
      
      const items = e.clipboardData?.items;
      if (!items) return;
      
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            imageFiles.push(file);
          }
        }
      }
      
      if (imageFiles.length > 0) {
        e.preventDefault();
        const fileList = {
          length: imageFiles.length,
          item: (index: number) => imageFiles[index],
          [Symbol.iterator]: function* () {
            for (let i = 0; i < imageFiles.length; i++) {
              yield imageFiles[i];
            }
          }
        } as FileList;
        
        // Convert to FileList-like object
        Object.defineProperty(fileList, 'length', { value: imageFiles.length });
        imageFiles.forEach((file, index) => {
          Object.defineProperty(fileList, index, { value: file });
        });
        
        handleFiles(fileList);
      }
    };
    
    document.addEventListener('paste', handlePaste);
    
    return () => {
      document.removeEventListener('paste', handlePaste);
    };
  }, [projectId, supportsImageUpload, handleFiles]);

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    console.log('📸 Drag enter event triggered:', { projectId, supportsImageUpload });
    if (projectId && supportsImageUpload) {
      setIsDragOver(true);
    } else {
      console.log('📸 Drag enter ignored: missing projectId or unsupported CLI');
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (projectId && supportsImageUpload) {
      e.dataTransfer.dropEffect = 'copy';
    } else {
      e.dataTransfer.dropEffect = 'none';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    console.log('📸 Drop event triggered:', {
      hasFiles: !!e.dataTransfer.files,
      fileCount: e.dataTransfer.files?.length || 0,
      projectId,
      supportsImageUpload,
      files: Array.from(e.dataTransfer.files || []).map(f => ({
        name: f.name,
        size: f.size,
        type: f.type
      }))
    });

    if (!projectId || !supportsImageUpload) {
      console.log('📸 Drop event blocked: missing projectId or unsupported CLI');
      return;
    }

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      console.log('📸 Calling handleFiles with dropped files');
      handleFiles(files);
    } else {
      console.log('📸 No files in drop event');
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={`rounded-xl border border-white/10 bg-[#0B0B0E] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_40px_-30px_rgba(0,0,0,0.9)] backdrop-blur-2xl overflow-hidden transition-all duration-200 relative ${
      isDragOver
        ? 'border-white/40 bg-white/[0.06]'
        : 'border-white/15'
    }`}
    >
      <div className="px-2.5 pt-2 pb-1.5 space-y-1.5">
        {/* Drag & Drop Overlay */}
        {isDragOver && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/[0.04] backdrop-blur-sm rounded-2xl z-10 pointer-events-none">
            <div className="text-zinc-300 text-lg font-medium mb-2">{t('landing.dropTitle')}</div>
            <div className="text-zinc-400 text-sm">{t('landing.dropHint')}</div>
            <div className="mt-4">
              <svg className="w-12 h-12 text-zinc-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
            </div>
          </div>
        )}

        {/* Row 1: auto-growing prompt */}
        <textarea
          ref={textareaRef}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={handleKeyDown}
          className="w-full resize-none border-0 bg-transparent px-1 py-0.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-50"
          id="chatinput"
          placeholder={placeholder}
          disabled={isUploading || isSubmitting}
          rows={1}
          style={{ minHeight: '32px', maxHeight: '180px' }}
        />

        {selectedElement && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-zinc-300">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 font-mono font-medium text-zinc-100">&lt;{selectedElement.tag}&gt;</span>
              <span className="truncate text-zinc-400" title={selectedElement.selector}>
                {selectedElement.text ? `"${selectedElement.text}"` : selectedElement.selector}
              </span>
            </div>
            {onClearSelectedElement && (
              <button
                type="button"
                onClick={onClearSelectedElement}
                className="shrink-0 text-zinc-500 hover:text-zinc-300"
                title="Clear selected element"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Bottom row: mode, attachments, model, actions */}
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="flex shrink-0 items-center rounded-full border border-white/10 bg-white/[0.06] p-0.5">
            <button
              type="button"
              onClick={() => onModeChange?.('act')}
              aria-pressed={mode === 'act'}
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-all duration-200 ${
                mode === 'act' ? 'bg-zinc-700 text-zinc-100 shadow-sm' : 'text-zinc-400 hover:text-zinc-300'
              }`}
              title={t('chat.mode.agentTitle')}
            >
              <Bot className="h-3 w-3" />
              <span>{t('chat.mode.agent')}</span>
            </button>
            <button
              type="button"
              onClick={() => onModeChange?.('chat')}
              aria-pressed={mode === 'chat'}
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-all duration-200 ${
                mode === 'chat' ? 'bg-zinc-700 text-zinc-100 shadow-sm' : 'text-zinc-400 hover:text-zinc-300'
              }`}
              title={t('chat.mode.chatTitle')}
            >
              <MessageSquare className="h-3 w-3" />
              <span>{t('chat.mode.chat')}</span>
            </button>
          </div>

          {showThinkingToggle && (
            <button
              type="button"
              onClick={() => onThinkingModeChange?.(!thinkingMode)}
              className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                thinkingMode
                  ? 'border-zinc-600 bg-zinc-800 text-white'
                  : 'border-transparent bg-zinc-900 text-zinc-400 hover:text-zinc-100'
              }`}
              title={t('chat.thinkTitle')}
            >
              <Brain className="h-3 w-3" />
              <span>{t('chat.think')}</span>
            </button>
          )}

          <div className="ml-auto flex min-w-0 items-center gap-1.5">
            {projectId && (
              supportsImageUpload ? (
                <button
                  type="button"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-300 disabled:cursor-not-allowed disabled:opacity-50"
                  title={t('chat.attach')}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading || disabled}
                >
                  {isUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Paperclip className="h-3.5 w-3.5" />
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.pdf,.txt,.md,.csv,.tsv,.json,.yaml,.yml,.log,.html,.css,.js,.jsx,.ts,.tsx,.py,.sql,.xml"
                    multiple
                    onChange={handleImageUpload}
                    disabled={isUploading || disabled}
                    className="hidden"
                  />
                </button>
              ) : (
                <div
                  className="flex h-7 w-7 shrink-0 cursor-not-allowed items-center justify-center rounded-full text-zinc-600 opacity-50"
                  title={t('chat.textOnly')}
                >
                  <Paperclip className="h-3.5 w-3.5" />
                </div>
              )
            )}

            {modelOptionsForCli.length <= 1 ? (
              // One virtual model: a badge, so no upstream id can ever be picked.
              <span
                className="flex h-7 min-w-0 max-w-[190px] flex-1 items-center gap-1.5 truncate rounded-full border border-white/10 bg-white/[0.04] px-2.5 text-[11.5px] text-zinc-300"
                title={t('chat.autoRoute')}
              >
                <Sparkles className="h-3 w-3 shrink-0 text-emerald-300/80" aria-hidden="true" />
                <span className="truncate">{modelOptionsForCli[0]?.name ?? 'EXELYN Auto-Free'}</span>
              </span>
            ) : (
              <ModelSelector
                className="min-w-0 max-w-[190px] flex-1"
                options={modelOptionsForCli.map((option) => ({
                  id: option.id,
                  name: option.name,
                  available: option.available,
                }))}
                value={selectedModelValue}
                onChange={(id) => {
                  const option = modelOptionsForCli.find((opt) => opt.id === id);
                  if (!option) return;
                  onModelChange?.(option);
                  requestAnimationFrame(() => textareaRef.current?.focus());
                }}
                disabled={modelChangeDisabled || !onModelChange || modelOptionsForCli.length === 0}
              />
            )}

            <button
              id="chatinput-enhance-prompt-button"
              type="button"
              onClick={enhancePrompt}
              disabled={disabled || isEnhancing || isRunning || !message.trim()}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-all duration-150 ease-out hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
              title={t('chat.enhance')}
              aria-label={t('chat.enhance')}
            >
              <Sparkles className={`h-3.5 w-3.5 ${isEnhancing ? 'animate-pulse' : ''}`} />
            </button>

            {isRunning && onStop ? (
              <button
                id="chatinput-stop-message-button"
                type="button"
                onClick={onStop}
                disabled={isCancelling}
                className="flex h-7 shrink-0 items-center justify-center gap-1 rounded-full bg-zinc-700 px-2 text-white transition-all duration-150 ease-out hover:bg-red-600 disabled:cursor-wait disabled:opacity-70"
                title={isCancelling ? t('chat.stopping') : t('common.stop')}
                aria-label={isCancelling ? t('chat.stopping') : t('common.stop')}
              >
                {isCancelling ? (
                  <span className="text-[10px] font-medium">{t('chat.stopping')}</span>
                ) : (
                  <Square className="h-3 w-3 fill-current" />
                )}
              </button>
            ) : (
              <button
                id="chatinput-send-message-button"
                type="submit"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-black transition-all duration-150 ease-out hover:bg-zinc-200 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
                disabled={disabled || isSubmitting || isUploading || (!message.trim() && uploadedImages.length === 0) || isRunning}
              >
                <SendHorizontal className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Attachments preview */}
      {uploadedImages.length > 0 && (
        <div className="px-4 pb-3">
          <div className="flex flex-wrap gap-2">
            {uploadedImages.map((image) => (
              <div key={image.id} className="relative group">
                {image.kind === 'document' ? (
                  <div className="flex h-16 max-w-[220px] items-center gap-2 rounded-lg border border-white/10 bg-[#09090B]/80 px-2.5">
                    <FileText className="h-5 w-5 shrink-0 text-zinc-400" />
                    <div className="min-w-0">
                      <div className="truncate text-xs text-zinc-200">{image.displayName ?? image.filename}</div>
                      <div className="text-[10px] text-zinc-500">
                        {image.size ? `${Math.max(1, Math.round(image.size / 1024))} KB` : 'file'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="w-16 h-16 bg-[#09090B]/80 rounded-lg overflow-hidden border border-white/10">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={image.url} alt={image.displayName ?? image.filename} className="w-full h-full object-cover" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => removeImage(image.id)}
                  className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                  title={t('chat.removeAttachment')}
                >
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
          <div className="mt-2 text-xs text-zinc-400">
            {uploadedImages.length} lampiran siap dikirim
          </div>
        </div>
      )}
    </form>
  );
}
