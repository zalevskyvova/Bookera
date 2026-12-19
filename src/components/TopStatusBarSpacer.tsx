import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export const statusBarHeight = 'var(--status-bar-height)';

export function TopStatusBarSpacer({ bgColor, className = '' }: { bgColor: string; className?: string }) {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    const updateInset = async () => {
      const info = await StatusBar.getInfo();
      if (disposed) return;
      const height = info.visible && info.overlays ? info.height : 0;
      document.documentElement.style.setProperty('--native-status-height', height + 'px');
    };
    const measure = () => { void updateInset().catch(console.error); };
    measure();
    window.addEventListener('resize', measure);
    return () => {
      disposed = true;
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bgColor);
    if (!Capacitor.isNativePlatform()) return;
    const rgb = parseInt(bgColor.slice(1), 16);
    const brightness = ((rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114) / 1000;
    const style = brightness >= 128 ? Style.Light : Style.Dark;
    void StatusBar.setStyle({ style }).catch(console.error);
    void StatusBar.setBackgroundColor({ color: bgColor }).catch(console.error);
  }, [bgColor]);

  return (
    <div
      aria-hidden="true"
      className={`w-full shrink-0 z-50 pointer-events-none select-none ${className}`}
      style={{ backgroundColor: bgColor, height: statusBarHeight }}
    />
  );
}
