import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { AppUpdate } from '../../shared/version.ts';
import { APP_VERSION, CAN_UPDATE, checkForUpdate, openDownload } from '../lib/updates';

const DISMISSED_KEY = 'pantaumy_dismissed_update';

type CheckStatus = 'idle' | 'checking' | 'latest' | 'failed';

export function useAppUpdates() {
  const [update, setUpdate] = useState<AppUpdate | null>(null);
  const [status, setStatus] = useState<CheckStatus>('idle');

  useEffect(() => {
    if (!CAN_UPDATE) return;
    // Quiet on failure: nobody asked for this check.
    checkForUpdate()
      .then((found) => {
        if (found && localStorage.getItem(DISMISSED_KEY) !== found.version) setUpdate(found);
      })
      .catch(() => undefined);
  }, []);

  const check = async () => {
    setStatus('checking');
    try {
      const found = await checkForUpdate();
      setUpdate(found);
      setStatus(found ? 'idle' : 'latest');
      if (found) window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setStatus('failed');
    }
  };

  const dismiss = () => {
    if (update) localStorage.setItem(DISMISSED_KEY, update.version);
    setUpdate(null);
  };

  return { update, status, check, dismiss };
}

type AppUpdates = ReturnType<typeof useAppUpdates>;

export const UpdateBanner: React.FC<Pick<AppUpdates, 'update' | 'dismiss'>> = ({ update, dismiss }) =>
  update && (
    <div role="status" className="bg-[#202020] text-[#fcfcfc]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
        <p className="text-xs leading-snug">
          <span className="font-semibold">Version {update.version} is available.</span>{' '}
          <span className="text-[#fcfcfc]/70">You have {APP_VERSION}.</span>
        </p>
        <div className="flex items-center gap-1.5 shrink-0">
          <a
            href={update.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => openDownload(e, update.downloadUrl)}
            className="inline-flex items-center gap-1.5 h-[36px] px-4 rounded-full bg-[#ea2804] text-white text-xs font-semibold hover:bg-[#c01f00] transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download</span>
          </a>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Hide this update"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#fcfcfc]/80 hover:bg-white/10"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

const MESSAGES: Record<CheckStatus, string> = {
  idle: 'Check for updates',
  checking: 'Checking…',
  latest: 'You have the latest version',
  failed: 'Could not check. Try again',
};

export const VersionLine: React.FC<Pick<AppUpdates, 'status' | 'check'>> = ({ status, check }) =>
  APP_VERSION ? (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <span>Version {APP_VERSION}</span>
      {CAN_UPDATE && (
        <button
          type="button"
          onClick={() => void check()}
          disabled={status === 'checking'}
          className="min-h-[44px] underline underline-offset-2 hover:text-[#ff6a3d] transition-colors"
        >
          <span aria-live="polite">{MESSAGES[status]}</span>
        </button>
      )}
    </span>
  ) : null;
