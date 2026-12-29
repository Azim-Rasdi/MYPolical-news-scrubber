import { invoke } from '@tauri-apps/api/core';
import { findUpdate, type AppUpdate } from '../../shared/version.ts';
import { download, isAndroidApp, isPackagedApp, isWindowsApp } from './onDevice';

const REPO = 'Azim-Rasdi/MYPolical-news-scrubber';

/** Set by the GitHub build from the release's tag. Empty on a developer's computer. */
export const APP_VERSION: string = import.meta.env.VITE_APP_VERSION ?? '';

/** The website is always up to date, so only the installed apps check. */
export const CAN_UPDATE = Boolean(APP_VERSION) && isPackagedApp();

export async function checkForUpdate(): Promise<AppUpdate | null> {
  const data = await download(`https://api.github.com/repos/${REPO}/releases/latest`, 'application/vnd.github+json');
  return findUpdate(
    typeof data === 'string' ? JSON.parse(data) : data,
    APP_VERSION,
    isAndroidApp() ? 'android' : 'windows',
    `https://github.com/${REPO}/releases/download/`
  );
}

/** Android opens the link in the browser by itself. On Windows we have to ask for it. */
export function openDownload(event: { preventDefault(): void }, url: string): void {
  if (!isWindowsApp()) return;
  event.preventDefault();
  void invoke('open_download', { url });
}
