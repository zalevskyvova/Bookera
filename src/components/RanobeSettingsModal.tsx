import React, { useEffect, useState } from 'react';
import { X, ChevronDown, Globe, RotateCcw, Download, ExternalLink, RefreshCw } from 'lucide-react';
import { version } from '../../package.json';
import { checkLatestRelease, GITHUB_RELEASES_URL, openDownloadUrl, ReleaseCheckError, type ReleaseCheckResult } from '../services/githubUpdate';
import {
  ReaderSettings,
  ThemePreset,
  THEME_PALETTES,
  DEFAULT_SETTINGS,
  Language,
  FontFamily,
  getFontFamilyCss,
} from '../types/book';
import { Toggle } from './UI/Toggle';
import { Slider } from './UI/Slider';
import { SegmentedControl } from './UI/SegmentedControl';
import { t, TranslationKey } from '../services/i18n';

export function validHex(value: string) {
  if (/^#?[0-9a-f]{6}$/i.test(value)) return '#' + value.replace(/^#/, '');
}

function HexInput({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const [draft, setDraft] = useState(value.slice(1));
  useEffect(() => setDraft(value.slice(1)), [value]);
  return (
    <input
      type="text"
      value={draft}
      maxLength={7}
      onBlur={() => setDraft(value.slice(1))}
      onChange={e => {
        const raw = e.target.value;
        setDraft(raw.replace(/^#/, ''));
        const color = validHex(raw);
        if (color) onChange(color);
      }}
      className="w-full min-w-0 bg-transparent text-xs font-mono text-neutral-200 lowercase focus:outline-none"
    />
  );
}

const themeList = (Object.keys(THEME_PALETTES) as ThemePreset[]).map(preset => ({
  preset, ...THEME_PALETTES[preset],
}));

function AppUpdates({ language }: { language: Language }) {
  const [checking, setChecking] = useState(false);
  const [release, setRelease] = useState<ReleaseCheckResult>();
  const [error, setError] = useState<TranslationKey>();

  const check = async () => {
    setChecking(true);
    setError(undefined);
    setRelease(undefined);
    try {
      setRelease(await checkLatestRelease(version));
    } catch (cause) {
      const code = cause instanceof ReleaseCheckError ? cause.code : undefined;
      setError(code === 'offline' ? 'updateOffline' : code === 'rate_limit' ? 'updateLimited' : 'updateFailed');
    } finally {
      setChecking(false);
    }
  };

  const apk = release?.hasUpdate && release.apkDownloadUrl;
  const linkLabel = t(apk ? 'downloadApk' : 'viewReleases', language);
  return (
    <section className="pt-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{t('appUpdates', language)}</h3>
        <span title={t('currentVersion', language)} className="rounded bg-[#282a33] px-2 py-1 text-xs font-mono">
          v{version}
        </span>
      </div>
      <button type="button" disabled={checking} onClick={check} aria-label={t('checkUpdates', language)}
        className="mt-2 w-full flex items-center justify-center gap-2 rounded-lg bg-[#24262e] border border-[#343743] min-h-11 text-sm disabled:opacity-60">
        <RefreshCw size={16} className={checking ? 'animate-spin' : ''} />
        {t(checking ? 'checkingUpdates' : 'checkUpdates', language)}
      </button>
      <div role="status" className="text-sm text-neutral-300">
        {error && <p className="pt-2">{t(error, language)}</p>}
        {release && (
          <p className="pt-2">
            {release.hasUpdate
              ? t('updateAvailable', language, { version: release.latestVersion })
              : t(release.releaseName ? 'upToDate' : 'noReleases', language)}
          </p>
        )}
      </div>
      {(release || error) && (
        <button type="button" aria-label={linkLabel}
          onClick={() => openDownloadUrl(apk || release?.releasePageUrl || GITHUB_RELEASES_URL)}
          className="flex items-center gap-2 min-h-11 text-blue-400 font-medium text-left">
          {apk ? <Download size={16} /> : <ExternalLink size={16} />}
          {linkLabel}
        </button>
      )}
    </section>
  );
}

interface RanobeSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: ReaderSettings;
  onUpdateSettings: (newSettings: ReaderSettings) => void;
}

export const RanobeSettingsModal: React.FC<RanobeSettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const update = <K extends keyof ReaderSettings>(key: K, value: ReaderSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  const handleThemeSelect = (preset: ThemePreset) => {
    const palette = THEME_PALETTES[preset];
    onUpdateSettings({
      ...settings,
      theme: preset,
      customBgColor: palette.bg,
      customTextColor: palette.text,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('settings', settings.language)}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm animate-in fade-in duration-200 cursor-pointer"
    >
      <div
        className="w-full max-w-lg max-h-[85vh] bg-[#191a1e] border border-[#2c2e36] text-neutral-200 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#2c2e36]">
          <h2 className="text-lg font-bold text-white tracking-wide">{t('settings', settings.language)}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-[#282a33] transition-colors"
            title={t('close', settings.language)}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-5 py-3 space-y-4 text-sm divide-y divide-[#2c2e36]/60">
          {/* Language Selector */}
          <div className="pt-2">
            <div className="flex items-center gap-2 mb-2">
              <Globe className="w-4 h-4 text-[#2196f3]" />
              <span className="text-sm font-medium text-neutral-200">{t('language', settings.language)}</span>
            </div>
            <SegmentedControl
              options={[
                { value: 'uk', label: 'Українська' },
                { value: 'en', label: 'English' },
                { value: 'ru', label: 'Русский' },
              ]}
              value={settings.language || 'uk'}
              onChange={(val) => update('language', val as Language)}
            />
          </div>

          <AppUpdates language={settings.language} />

          {/* Reset Action */}
          <div className="pt-3">
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...DEFAULT_SETTINGS, language: settings.language })}
              className="w-full py-2.5 px-4 rounded-lg bg-[#24262e] hover:bg-[#2c2f39] border border-[#343743] text-neutral-300 hover:text-white text-xs font-medium transition-colors flex items-center justify-center gap-2 active:scale-[0.99]"
            >
              <RotateCcw className="w-3.5 h-3.5 text-neutral-400" />
              <span>{t('resetSettings', settings.language)}</span>
            </button>
          </div>

          {/* Color Themes */}
          <div className="pt-3">
            <label className="block text-sm font-medium text-neutral-300 mb-3">{t('colorTheme', settings.language)}</label>
            <div className="grid grid-cols-6 gap-2 mb-3">
              {themeList.map((item) => {
                const isSelected = settings.theme === item.preset;
                const themeKey = ('theme' + item.preset.charAt(0).toUpperCase() + item.preset.slice(1)) as TranslationKey;
                const themeTitle = t(themeKey, settings.language);

                return (
                  <button
                    key={item.preset}
                    type="button"
                    title={themeTitle}
                    aria-label={themeTitle}
                    onClick={() => handleThemeSelect(item.preset)}
                    className={`h-11 rounded-full flex items-center justify-center font-bold text-sm transition-transform active:scale-95 border-2 ${
                      isSelected ? 'border-[#2196f3] ring-2 ring-[#2196f3]/40 scale-105' : 'border-neutral-700/60 hover:opacity-90'
                    }`}
                    style={{ backgroundColor: item.bg, color: item.text }}
                  >
                    A
                  </button>
                );
              })}
            </div>

            {/* Custom Interactive Color Pickers */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="flex flex-col gap-1.5 p-2.5 bg-[#22242c] rounded-lg border border-[#2e313b]">
                <span className="text-xs text-neutral-400 font-medium">{t('customBg', settings.language)}</span>
                <div className="flex items-center gap-2">
                  <label className="relative w-8 h-8 rounded-lg border border-neutral-600 shadow-inner overflow-hidden cursor-pointer shrink-0 block">
                    <input
                      type="color"
                      value={settings.customBgColor.startsWith('#') && settings.customBgColor.length === 7 ? settings.customBgColor : '#141414'}
                      onChange={(e) => update('customBgColor', e.target.value)}
                      className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 cursor-pointer opacity-0"
                    />
                    <div
                      className="w-full h-full"
                      style={{ backgroundColor: settings.customBgColor }}
                    />
                  </label>
                  <div className="flex items-center flex-1 min-w-0 bg-[#18191d] border border-[#343743] rounded px-2 py-1 focus-within:border-[#2196f3]">
                    <span className="text-xs font-mono text-neutral-500 select-none mr-0.5">#</span>
                    <HexInput value={settings.customBgColor} onChange={value => update('customBgColor', value)} />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 p-2.5 bg-[#22242c] rounded-lg border border-[#2e313b]">
                <span className="text-xs text-neutral-400 font-medium">{t('customText', settings.language)}</span>
                <div className="flex items-center gap-2">
                  <label className="relative w-8 h-8 rounded-lg border border-neutral-600 shadow-inner overflow-hidden cursor-pointer shrink-0 block">
                    <input
                      type="color"
                      value={settings.customTextColor.startsWith('#') && settings.customTextColor.length === 7 ? settings.customTextColor : '#dddddd'}
                      onChange={(e) => update('customTextColor', e.target.value)}
                      className="absolute inset-0 w-[150%] h-[150%] -top-1/4 -left-1/4 cursor-pointer opacity-0"
                    />
                    <div
                      className="w-full h-full"
                      style={{ backgroundColor: settings.customTextColor }}
                    />
                  </label>
                  <div className="flex items-center flex-1 min-w-0 bg-[#18191d] border border-[#343743] rounded px-2 py-1 focus-within:border-[#2196f3]">
                    <span className="text-xs font-mono text-neutral-500 select-none mr-0.5">#</span>
                    <HexInput value={settings.customTextColor} onChange={value => update('customTextColor', value)} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Side Padding Toggle */}
          <div className="pt-3">
            <SegmentedControl
              label={t('sidePadding', settings.language)}
              options={[
                { value: true, label: t('enabled', settings.language) },
                { value: false, label: t('disabled', settings.language) },
              ]}
              value={settings.sidePadding}
              onChange={(val) => update('sidePadding', val)}
            />
          </div>

          {/* Text Alignment */}
          <div className="pt-3">
            <SegmentedControl
              label={t('textAlign', settings.language)}
              options={[
                { value: 'left', label: t('alignLeft', settings.language) },
                { value: 'justify', label: t('alignJustify', settings.language) },
              ]}
              value={settings.textAlign}
              onChange={(val) => update('textAlign', val)}
            />
          </div>

          {/* Menu Trigger */}
          <div className="pt-3">
            <SegmentedControl
              label={t('menuTrigger', settings.language)}
              options={[
                { value: 'tap', label: t('triggerTap', settings.language) },
                { value: 'scroll', label: t('triggerScroll', settings.language) },
              ]}
              value={settings.menuTrigger}
              onChange={(val) => update('menuTrigger', val)}
            />
          </div>

          {/* Font Family & Weight */}
          <div className="pt-3 space-y-3">
            <div>
              <label className="block mb-2 text-sm font-medium text-neutral-200">{t('fontFamily', settings.language)}</label>
              <div className="relative">
                <select
                  value={settings.fontFamily}
                  onChange={(e) => update('fontFamily', e.target.value as FontFamily)}
                  style={{ fontFamily: getFontFamilyCss(settings.fontFamily) }}
                  className="w-full appearance-none bg-[#24262e] border border-[#343743] rounded-lg px-4 py-2.5 pr-9 text-neutral-200 text-sm font-medium focus:outline-none focus:border-[#2196f3]"
                >
                  <optgroup label={t('fontGroupSerif', settings.language)}>
                    <option value="literata">Literata</option>
                    <option value="lora">Lora</option>
                    <option value="merriweather">Merriweather</option>
                    <option value="source-serif-4">Source Serif 4</option>
                    <option value="eb-garamond">EB Garamond</option>
                    <option value="vollkorn">Vollkorn</option>
                    <option value="pt-serif">PT Serif</option>
                    <option value="georgia">Georgia</option>
                    <option value="serif">{t('fontSerif', settings.language)}</option>
                  </optgroup>
                  <optgroup label={t('fontGroupSans', settings.language)}>
                    <option value="default">{t('fontDefault', settings.language)}</option>
                    <option value="inter">Inter</option>
                    <option value="open-sans">Open Sans</option>
                    <option value="nunito">Nunito</option>
                    <option value="sans-serif">{t('fontSans', settings.language)}</option>
                  </optgroup>
                  <optgroup label={t('fontGroupMono', settings.language)}>
                    <option value="jetbrains-mono">JetBrains Mono</option>
                    <option value="monospace">{t('fontMonospace', settings.language)}</option>
                  </optgroup>
                </select>
                <ChevronDown className="w-4 h-4 text-neutral-400 absolute right-3 top-3 pointer-events-none" />
              </div>
            </div>

            <Slider
              label={t('fontWeight', settings.language)}
              value={settings.fontWeight ?? 400}
              min={300}
              max={700}
              step={100}
              displayValue={`${settings.fontWeight ?? 400} · ${t(
                ({
                  300: 'fontWeightLight',
                  400: 'fontWeightRegular',
                  500: 'fontWeightMedium',
                  600: 'fontWeightSemiBold',
                  700: 'fontWeightBold',
                }[settings.fontWeight ?? 400] ?? 'fontWeightRegular') as TranslationKey,
                settings.language
              )}`}
              onChange={(val) => update('fontWeight', val)}
            />

            {/* Live Typography Preview */}
            <div
              className="rounded-lg border border-[#343743] px-3.5 py-2.5 transition-colors"
              style={{
                backgroundColor: settings.customBgColor.startsWith('#')
                  ? settings.customBgColor
                  : `#${settings.customBgColor}`,
                color: settings.customTextColor.startsWith('#')
                  ? settings.customTextColor
                  : `#${settings.customTextColor}`,
                fontFamily: getFontFamilyCss(settings.fontFamily),
                fontWeight: settings.fontWeight ?? 400,
                fontSize: `${Math.min(20, Math.max(13, settings.fontSize))}px`,
                lineHeight: 1.5,
              }}
            >
              {t('fontPreviewSample', settings.language)}
            </div>
          </div>

          {/* Toggles */}
          <div className="pt-3 space-y-2">
            <Toggle
              label={t('keepScreenOn', settings.language)}
              checked={settings.keepScreenOn}
              onChange={val => update('keepScreenOn', val)}
            />
            <Toggle
              label={t('volumeKeyNavigation', settings.language)}
              checked={settings.volumeKeyNavigation}
              onChange={val => update('volumeKeyNavigation', val)}
            />
            {settings.volumeKeyNavigation && (
              <Toggle
                label={t('volumeKeyInvert', settings.language)}
                checked={settings.volumeKeyInvert}
                onChange={val => update('volumeKeyInvert', val)}
              />
            )}
            <Toggle
              label={t('disableImagesOpt', settings.language)}
              description={t('disableImagesDesc', settings.language)}
              checked={settings.disableImages}
              onChange={(val) => update('disableImages', val)}
            />
            <Toggle
              label={t('hideChapterHeaderOpt', settings.language)}
              description={t('hideChapterHeaderDesc', settings.language)}
              checked={settings.hideChapterHeader}
              onChange={(val) => update('hideChapterHeader', val)}
            />
          </div>

          {/* Sliders */}
          <div className="pt-3 space-y-1">
            <Slider
              label={t('fontSize', settings.language)}
              value={settings.fontSize}
              min={12}
              max={32}
              step={1}
              unit="px"
              onChange={(val) => update('fontSize', val)}
            />
            <Slider
              label={t('lineHeight', settings.language)}
              value={settings.lineHeight}
              min={1.0}
              max={2.5}
              step={0.1}
              unit=""
              onChange={(val) => update('lineHeight', Math.round(val * 10) / 10)}
            />
            <Slider
              label={t('paragraphSpacing', settings.language)}
              value={settings.paragraphSpacing}
              min={0}
              max={30}
              step={2}
              unit="px"
              onChange={(val) => update('paragraphSpacing', val)}
            />
            <Slider
              label={t('containerWidth', settings.language)}
              value={settings.containerWidth}
              min={70}
              max={100}
              step={5}
              unit="%"
              onChange={(val) => update('containerWidth', val)}
            />
          </div>
        </div>

        {/* Footer */}
        <div style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }} className="p-4 border-t border-[#2c2e36] bg-[#141518] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 bg-[#2196f3] hover:bg-[#1e88e5] text-white font-medium text-sm rounded-lg transition-colors shadow"
          >
            {t('close', settings.language)}
          </button>
        </div>
      </div>
    </div>
  );
};
