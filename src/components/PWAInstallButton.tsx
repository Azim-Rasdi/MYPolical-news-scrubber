import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { isPackagedApp } from '../lib/onDevice';
import { ModalOverlay } from './ModalOverlay';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

export const PWAInstallButton: React.FC<{ compact?: boolean; onHero?: boolean }> = ({
  compact = false,
  onHero = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || isPackagedApp()) return null;

  const baseClass = onHero
    ? 'inline-flex items-center justify-center gap-2 rounded-full border border-white/40 bg-white/15 text-white hover:bg-white/25 transition-colors whitespace-nowrap shrink-0 backdrop-blur-sm'
    : 'inline-flex items-center justify-center gap-2 rounded-full border border-[#202020] bg-white text-[#202020] hover:bg-[#f3f0e8] transition-colors whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`${baseClass} ${
          compact ? 'min-h-[40px] px-4 py-1.5 text-sm font-semibold' : 'min-h-[44px] px-5 py-2 text-base font-semibold'
        }`}
      >
        <Download className="w-4 h-4" aria-hidden="true" />
        <span>Install App</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`${baseClass} ${
          compact ? 'min-h-[40px] px-4 py-1.5 text-sm font-semibold' : 'min-h-[44px] px-5 py-2 text-base font-semibold'
        }`}
        title="Install PantauMY on Android or mobile"
      >
        <Smartphone className="w-4 h-4" aria-hidden="true" />
        <span>{isIOS ? 'Add to Home' : 'Get App'}</span>
      </button>

      {showGuide && (
        <ModalOverlay
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#202020]/55 backdrop-blur-[2px] p-0 sm:p-4"
          labelledBy="install-guide-title"
          onClose={() => setShowGuide(false)}
        >
          <div className="w-full sm:max-w-sm bg-[#f9f7f3] rounded-t-[16px] sm:rounded-[16px] border border-[#202020]/15 p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] text-[#202020]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="install-guide-title"
                  className="text-xl font-semibold leading-tight tracking-[-0.02em] text-[#202020]"
                >
                  Install PantauMY
                </h2>
                <p className="mt-1.5 text-sm text-[#575757]">
                  Run as a standalone app with offline reading support.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-w-[40px] min-h-[40px] -mr-2 -mt-2 flex items-center justify-center rounded-full border border-[#202020]/12 bg-white text-[#202020] hover:bg-[#f3f0e8]"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-5 space-y-2.5 text-sm text-[#3a3a3a]">
                <li>1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</li>
                <li>2. Scroll down and select <strong>Add to Home Screen</strong>.</li>
                <li>3. Tap <strong>Add</strong> to launch PantauMY full-screen.</li>
              </ol>
            ) : (
              <ol className="mt-5 space-y-2.5 text-sm text-[#3a3a3a]">
                <li>1. Open this page in <strong>Chrome</strong> on Android.</li>
                <li>2. Tap the menu icon (<strong>⋮</strong>) in the top corner.</li>
                <li>3. Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-full bg-[#202020] text-[#fcfcfc] text-base font-semibold hover:bg-black transition-colors"
            >
              Done
            </button>
          </div>
        </ModalOverlay>
      )}
    </>
  );
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="bg-[#202020] text-[#fcfcfc] px-4 py-2 text-xs font-mono flex items-center justify-center gap-2">
      <WifiOff className="w-3.5 h-3.5 shrink-0 text-[#ff6a3d]" aria-hidden="true" />
      <span>Offline mode — showing cached articles and timeline data.</span>
    </div>
  );
};
