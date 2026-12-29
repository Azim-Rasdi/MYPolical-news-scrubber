import { useEffect, useRef } from 'react';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isAndroidApp } from './onDevice';

interface AppPlugin {
  addListener(event: 'backButton', listener: () => void): Promise<PluginListenerHandle>;
  minimizeApp(): Promise<void>;
}

const AndroidApp = registerPlugin<AppPlugin>('App');

// The most recently opened thing is last, and is what "back" closes first.
const handlers: Array<() => void> = [];

/** Android closes the app on "back" unless told otherwise: it cannot see our pop-ups and tabs. */
export function listenForBackButton(): void {
  if (!isAndroidApp()) return;
  void AndroidApp.addListener('backButton', () => {
    const handler = handlers.at(-1);
    if (handler) handler();
    // Nothing left to close: leave the app, but keep the loaded news for next time.
    else void AndroidApp.minimizeApp();
  });
}

/** While `active`, the phone's back button runs `onBack` instead of leaving the app. */
export function useBackButton(onBack: () => void, active = true): void {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  useEffect(() => {
    if (!active) return;
    const handler = () => latest.current();
    handlers.push(handler);
    return () => {
      handlers.splice(handlers.indexOf(handler), 1);
    };
  }, [active]);
}
