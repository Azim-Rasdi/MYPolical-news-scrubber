import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CloudUpload,
  Download,
  FileText,
  FolderSync,
  HardDrive,
  LogOut,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { ModalOverlay } from './ModalOverlay';
import type {
  BookmarkRecord,
  NewsItem,
  NewsLanguage,
  SnapshotRecord,
  SourceGroup,
  TranslationTarget,
  WatchlistRecord,
} from '../types';
import {
  buildCsvBriefing,
  buildMarkdownBriefing,
  downloadTextFile,
  formatDisplayDate,
} from '../lib/exports';
import {
  PORTABLE_DB_FILENAME,
  parseLocalDatabase,
  serializeLocalDatabase,
  type DriveDbMeta,
  type PortableDatabase,
} from '../lib/driveSync';

interface SavedViewProps {
  user: User | null;
  authReady: boolean;
  driveConnected: boolean;
  driveMeta: DriveDbMeta | null;
  isDriveBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSaveToDrive: () => void;
  onLoadFromDrive: () => void;
  onImportDatabase: (dbData: PortableDatabase) => void;
  bookmarks: BookmarkRecord[];
  watchlists: WatchlistRecord[];
  snapshots: SnapshotRecord[];
  activeItems: NewsItem[];
  brushStart: string;
  brushEnd: string;
  zhTarget: TranslationTarget;
  onOpenBookmark: (bm: BookmarkRecord) => void;
  onDeleteBookmark: (id: string) => void;
  onCreateWatchlist: (wl: { name: string; query: string; sourceGroups: SourceGroup[]; languages: NewsLanguage[] }) => void;
  onRunWatchlist: (wl: WatchlistRecord) => void;
  onDeleteWatchlist: (id: string) => void;
  onSaveSnapshot: (title: string) => void;
  onDeleteSnapshot: (id: string) => void;
}

export const SavedView: React.FC<SavedViewProps> = ({
  user,
  authReady,
  driveConnected,
  driveMeta,
  isDriveBusy,
  onSignIn,
  onSignOut,
  onSaveToDrive,
  onLoadFromDrive,
  onImportDatabase,
  bookmarks,
  watchlists,
  snapshots,
  activeItems,
  brushStart,
  brushEnd,
  zhTarget,
  onOpenBookmark,
  onDeleteBookmark,
  onCreateWatchlist,
  onRunWatchlist,
  onDeleteWatchlist,
  onSaveSnapshot,
  onDeleteSnapshot,
}) => {
  const [wlName, setWlName] = useState('');
  const [wlQuery, setWlQuery] = useState('');
  const [snapTitle, setSnapTitle] = useState('');
  const [confirmAction, setConfirmAction] = useState<'save_drive' | 'load_drive' | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddWatchlist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wlName.trim() && !wlQuery.trim()) return;
    onCreateWatchlist({
      name: wlName.trim() || wlQuery.trim(),
      query: wlQuery.trim(),
      sourceGroups: ['en_bm_media', 'chinese_media', 'hansard_official', 'social_unverified'],
      languages: ['EN', 'BM', 'ZH'],
    });
    setWlName('');
    setWlQuery('');
  };

  const handleExportCsv = () => {
    const csv = buildCsvBriefing(activeItems, zhTarget);
    downloadTextFile(`pantaumy_${brushStart}_${brushEnd}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportMarkdown = () => {
    const md = buildMarkdownBriefing(
      snapTitle.trim() || 'PantauMY Political Briefing',
      brushStart,
      brushEnd,
      activeItems,
      zhTarget
    );
    downloadTextFile(`pantaumy_${brushStart}_${brushEnd}.md`, md, 'text/markdown;charset=utf-8');
  };

  const handleExportPortableDb = () => {
    const payload = serializeLocalDatabase({ bookmarks, watchlists, snapshots });
    downloadTextFile(PORTABLE_DB_FILENAME, JSON.stringify(payload, null, 2), 'application/json');
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    if (file.size > 5 * 1024 * 1024) {
      setImportError('File is too large (maximum 5 MB).');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseLocalDatabase(String(reader.result ?? ''));
        onImportDatabase(parsed);
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Unable to parse database JSON file.');
      }
    };
    reader.onerror = () => {
      setImportError('Unable to read the selected file.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCreateSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSnapshot(snapTitle.trim() || `Briefing ${brushStart} to ${brushEnd}`);
    setSnapTitle('');
  };

  return (
    <div className="space-y-6">
      {/* Google Account & Portable Local Database (Google Drive / OneDrive) */}
      <section className="bg-white border border-[#202020]/12 rounded-[16px] p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold leading-none tracking-[-0.02em] text-[#202020]">
              {user ? `Connected · ${user.displayName || user.email}` : 'Local Database & Cloud Sync'}
            </h2>
            <p className="mt-2 text-sm text-[#575757] leading-relaxed max-w-2xl">
              {user
                ? 'Sync your portable PantauMY database file (pantaumy-local-db.json) directly with Google Drive, or export/import it inside your OneDrive folder on Windows and Android.'
                : 'Sign in with Google to save and load your personal database directly in Google Drive, or export/import a local JSON database file inside OneDrive.'}
            </p>
          </div>
          {authReady && (
            user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full border border-[#202020] bg-white text-sm font-semibold text-[#202020] hover:bg-[#f3f0e8] whitespace-nowrap shrink-0"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center justify-center gap-2.5 min-h-[44px] px-5 rounded-full border border-[#202020] bg-white text-sm font-semibold text-[#202020] hover:bg-[#f3f0e8] transition-colors whitespace-nowrap shrink-0"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>Sign in with Google</span>
              </button>
            )
          )}
        </div>

        {/* Google Drive (Dark Inversion Card) + OneDrive (Bone Card) */}
        <div className="pt-4 border-t border-[#202020]/10 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-[10px] bg-[#202020] text-[#fcfcfc] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-sm font-semibold">
                <FolderSync className="w-4 h-4 text-[#ff6a3d]" aria-hidden="true" />
                <span>Google Drive Sync</span>
              </div>
              {driveMeta?.modifiedTime && (
                <span className="text-[11px] font-mono tabular-nums text-[#fcfcfc]/70">
                  {formatDisplayDate(driveMeta.modifiedTime)}
                </span>
              )}
            </div>
            <p className="text-xs text-[#fcfcfc]/75 leading-relaxed">
              {driveConnected
                ? `Target file: ${PORTABLE_DB_FILENAME}${driveMeta ? ' (found in Drive)' : ' (will be created on first save)'}.`
                : 'Sign in with Google above to grant access to PantauMY’s own Drive database file.'}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={isDriveBusy}
                onClick={() => (driveConnected ? setConfirmAction('save_drive') : onSignIn())}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-[#ea2804] text-white text-xs font-semibold hover:bg-[#c01f00] disabled:opacity-50"
              >
                <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isDriveBusy ? 'Syncing…' : driveConnected ? 'Save to Drive' : 'Connect Drive'}</span>
              </button>
              <button
                type="button"
                disabled={isDriveBusy || !driveConnected}
                onClick={() => setConfirmAction('load_drive')}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full border border-white/25 bg-black/40 text-[#fcfcfc] text-xs font-semibold hover:bg-black/70 disabled:opacity-45"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Load from Drive</span>
              </button>
            </div>
          </div>

          <div className="rounded-[10px] bg-[#f3f0e8] border border-[#202020]/10 p-5 space-y-3">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#202020]">
              <HardDrive className="w-4 h-4 text-[#2b9a66]" aria-hidden="true" />
              <span>OneDrive &amp; Local Folder DB</span>
            </div>
            <p className="text-xs text-[#575757] leading-relaxed">
              Export or open <code className="font-mono text-[11px] bg-[#202020] text-[#fcfcfc] px-1.5 py-0.5 rounded-[4px]">{PORTABLE_DB_FILENAME}</code> inside your OneDrive folder on Windows (Rust/Tauri) or Android.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleExportPortableDb}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-[#202020] text-[#fcfcfc] text-xs font-semibold hover:bg-black"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export DB JSON</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full border border-[#202020] bg-white text-xs font-semibold text-[#202020] hover:bg-[#f9f7f3]"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Import DB JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileImport}
                className="hidden"
              />
            </div>
            {importError && (
              <p className="text-xs font-mono text-[#ea2804]" role="alert">
                {importError}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Export & Save Snapshot */}
      <section className="bg-white border border-[#202020]/12 rounded-[10px] p-6 space-y-4">
        <div>
          <h3 className="text-lg font-semibold text-[#202020]">Export Current Timeline Window</h3>
          <p className="mt-0.5 text-xs text-[#646464] font-mono tabular-nums">
            {brushStart} to {brushEnd} · {activeItems.length} stories in current view
          </p>
        </div>
        <form onSubmit={handleCreateSnapshot} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={snapTitle}
            onChange={(e) => setSnapTitle(e.target.value)}
            placeholder="Briefing title (e.g., Weekly Dewan Rakyat Wrap)"
            className="flex-1 h-[44px] px-4 rounded-full border border-[#202020]/15 bg-[#f9f7f3] text-sm text-[#202020] focus:bg-white"
          />
          <button
            type="submit"
            disabled={activeItems.length === 0}
            className="min-h-[44px] px-6 rounded-full bg-[#202020] text-[#fcfcfc] text-sm font-semibold hover:bg-black disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Save Snapshot
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={activeItems.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full border border-[#202020]/20 bg-white text-xs font-semibold text-[#202020] hover:border-[#202020] disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download CSV</span>
          </button>
          <button
            type="button"
            disabled={activeItems.length === 0}
            onClick={handleExportMarkdown}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full border border-[#202020]/20 bg-white text-xs font-semibold text-[#202020] hover:border-[#202020] disabled:opacity-45"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download Markdown</span>
          </button>
        </div>
      </section>

      {/* Watchlists */}
      <section className="bg-white border border-[#202020]/12 rounded-[10px] p-6 space-y-4">
        <h3 className="text-lg font-semibold text-[#202020]">Topic Watchlists ({watchlists.length})</h3>
        <form onSubmit={handleAddWatchlist} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={wlName}
            onChange={(e) => setWlName(e.target.value)}
            placeholder="Label (e.g., Sabah Polls)"
            className="sm:col-span-4 h-[44px] px-4 rounded-full border border-[#202020]/15 bg-[#f9f7f3] text-sm focus:bg-white"
          />
          <input
            type="text"
            value={wlQuery}
            onChange={(e) => setWlQuery(e.target.value)}
            placeholder="Keywords (e.g., PRN Sabah GRS Warisan)"
            className="sm:col-span-6 h-[44px] px-4 rounded-full border border-[#202020]/15 bg-[#f9f7f3] text-sm focus:bg-white"
          />
          <button
            type="submit"
            className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-full bg-[#202020] text-[#fcfcfc] text-sm font-semibold hover:bg-black whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add</span>
          </button>
        </form>

        {watchlists.length === 0 ? (
          <p className="text-sm text-[#575757]">No watchlists yet. Save a recurring topic to run one-tap scrubs anytime.</p>
        ) : (
          <div className="divide-y divide-[#202020]/10">
            {watchlists.map((wl) => (
              <div key={wl.id} className="py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#202020] truncate">{wl.name}</div>
                  <div className="text-xs text-[#646464] truncate font-mono">
                    {wl.query || 'All Malaysian politics'} · {wl.languages.join('/')}
                    {wl.lastRunAt ? ` · Last run ${formatDisplayDate(wl.lastRunAt)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRunWatchlist(wl)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-[#f3f0e8] border border-[#202020]/12 text-xs font-semibold text-[#202020] hover:border-[#202020]"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Run</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteWatchlist(wl.id)}
                    className="w-9 h-9 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full border border-transparent text-[#646464] hover:text-[#ea2804] hover:bg-[#f3f0e8]"
                    aria-label={`Delete watchlist ${wl.name}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bookmarked Stories */}
      <section className="bg-white border border-[#202020]/12 rounded-[10px] p-6 space-y-3">
        <h3 className="text-lg font-semibold text-[#202020]">Saved Stories ({bookmarks.length})</h3>
        {bookmarks.length === 0 ? (
          <p className="text-sm text-[#575757]">Tap Save on any article or Hansard entry to build your reading archive.</p>
        ) : (
          <div className="divide-y divide-[#202020]/10">
            {bookmarks.map((bm) => (
              <div key={bm.id} className="py-3.5 flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenBookmark(bm)}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="text-xs text-[#646464] font-mono">
                    {bm.outlet} · {bm.language} ·{' '}
                    <span className="tabular-nums">{formatDisplayDate(bm.publishedAt)}</span>
                  </div>
                  <div className="mt-1 text-base font-semibold text-[#202020] hover:text-[#ea2804] transition-colors">
                    {bm.titleEn}
                  </div>
                  {bm.note && <p className="mt-1 text-xs text-[#575757] line-clamp-2">{bm.note}</p>}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteBookmark(bm.id)}
                  className="w-9 h-9 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#646464] hover:text-[#ea2804] hover:bg-[#f3f0e8] shrink-0"
                  aria-label={`Remove saved story ${bm.titleEn}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Saved Snapshots */}
      {snapshots.length > 0 && (
        <section className="bg-white border border-[#202020]/12 rounded-[10px] p-6 space-y-3">
          <h3 className="text-lg font-semibold text-[#202020]">Saved Briefing Snapshots ({snapshots.length})</h3>
          <div className="divide-y divide-[#202020]/10">
            {snapshots.map((sn) => (
              <div key={sn.id} className="py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#202020] truncate">{sn.title}</div>
                  <div className="text-xs text-[#646464] font-mono tabular-nums">
                    {sn.dateRangeStart} — {sn.dateRangeEnd} · {sn.itemCount} stories
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `${sn.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '') || 'snapshot'}.md`,
                        sn.summaryMarkdown,
                        'text/markdown;charset=utf-8'
                      )
                    }
                    className="inline-flex items-center gap-1 min-h-[38px] px-4 rounded-full bg-[#f3f0e8] border border-[#202020]/12 text-xs font-semibold text-[#202020] hover:border-[#202020]"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>MD</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSnapshot(sn.id)}
                    className="w-9 h-9 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full text-[#646464] hover:text-[#ea2804] hover:bg-[#f3f0e8]"
                    aria-label={`Delete snapshot ${sn.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Companion Desktop (Rust/Tauri) & Android (Capacitor) Build Targets Note */}
      <section className="bg-[#f3f0e8] border border-[#202020]/12 rounded-[10px] p-5 text-xs text-[#3a3a3a] leading-relaxed space-y-2">
        <div className="font-mono uppercase tracking-wider text-[11px] font-medium text-[#202020]">
          Companion Native Targets
        </div>
        <p>
          <strong>Windows (Rust / Tauri v2):</strong> Ready-to-build scaffold in{' '}
          <code className="font-mono bg-[#202020] text-[#fcfcfc] px-1.5 py-0.5 rounded-[4px]">src-tauri/</code>{' '}
          auto-detects your local OneDrive or Google Drive desktop folder for{' '}
          <code className="font-mono bg-[#202020] text-[#fcfcfc] px-1.5 py-0.5 rounded-[4px]">{PORTABLE_DB_FILENAME}</code>.
        </p>
        <p>
          <strong>Android (Capacitor + PWA):</strong> Ready-to-build wrapper in{' '}
          <code className="font-mono bg-[#202020] text-[#fcfcfc] px-1.5 py-0.5 rounded-[4px]">android-capacitor/</code>{' '}
          targeting the same <code className="font-mono bg-[#202020] text-[#fcfcfc] px-1.5 py-0.5 rounded-[4px]">dist/</code> bundle.
        </p>
      </section>

      {/* Mandatory Confirmation Modal for Google Drive Mutations */}
      {confirmAction && (
        <ModalOverlay
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#202020]/55 backdrop-blur-[2px] p-0 sm:p-4"
          labelledBy="drive-confirm-title"
          onClose={() => setConfirmAction(null)}
        >
          <div className="w-full sm:max-w-sm bg-[#f9f7f3] rounded-t-[16px] sm:rounded-[16px] border border-[#202020]/15 p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-5">
            <div>
              <h3 id="drive-confirm-title" className="text-xl font-bold leading-tight text-[#202020]">
                {confirmAction === 'save_drive'
                  ? 'Save to Google Drive?'
                  : 'Load from Google Drive?'}
              </h3>
              <p className="mt-2 text-sm text-[#575757] leading-relaxed">
                {confirmAction === 'save_drive'
                  ? `This will ${driveMeta ? 'overwrite' : 'create'} "${PORTABLE_DB_FILENAME}" in your Google Drive with ${bookmarks.length} saved stories, ${watchlists.length} watchlists, and ${snapshots.length} snapshots.`
                  : `Records in "${PORTABLE_DB_FILENAME}" that are missing from your cloud archive will be added to it. Nothing you already have is changed or deleted.`}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="min-h-[44px] px-5 rounded-full border border-[#202020] bg-white text-sm font-semibold text-[#202020] hover:bg-[#f3f0e8]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  if (action === 'save_drive') onSaveToDrive();
                  else onLoadFromDrive();
                }}
                className="min-h-[44px] px-5 rounded-full bg-[#ea2804] text-white text-sm font-semibold hover:bg-[#c01f00]"
              >
                Confirm
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};
