'use client';

import { useTranslation } from '@/contexts/I18nContext';
import { localeLabels, locales, type Locale } from '@/lib/i18n/dictionaries';

interface LanguageSwitcherProps {
  /** `compact` is the sidebar/header pill, `segmented` is the settings row. */
  variant?: 'compact' | 'segmented';
  className?: string;
}

export function LanguageSwitcher({ variant = 'compact', className }: LanguageSwitcherProps) {
  const { locale, setLocale, t } = useTranslation();

  if (variant === 'segmented') {
    return (
      <div className={`flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] p-1 ${className ?? ''}`}>
        {locales.map((option: Locale) => (
          <button
            key={option}
            type="button"
            onClick={() => setLocale(option)}
            aria-pressed={locale === option}
            title={option === 'en' ? t('settings.language.en') : t('settings.language.id')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              locale === option
                ? 'bg-white/10 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {localeLabels[option]}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-white/[0.04] p-0.5 ${className ?? ''}`}
      role="group"
      aria-label={t('common.language')}
    >
      {locales.map((option: Locale) => (
        <button
          key={option}
          type="button"
          onClick={() => setLocale(option)}
          aria-pressed={locale === option}
          title={option === 'en' ? t('settings.language.en') : t('settings.language.id')}
          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide transition-colors ${
            locale === option ? 'bg-white/10 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          {localeLabels[option]}
        </button>
      ))}
    </div>
  );
}

export default LanguageSwitcher;
