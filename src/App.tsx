import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Bookmark as SavedIcon,
  CalendarDays,
  Copy,
  ExternalLink,
  Landmark,
  Layers,
  List,
  Newspaper,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { ArticleReader } from './components/ArticleReader';
import { ParliamentView } from './components/ParliamentView';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { SavedView } from './components/SavedView';
import { ScrubSheet } from './components/ScrubSheet';
import { TimelineScrubber } from './components/TimelineScrubber';
import { TimelineSwimlane } from './components/TimelineSwimlane';
import { ModalOverlay } from './components/ModalOverlay';
import { HEADLINES_ONLY, postJson } from './lib/api';
import { useBackButton } from './lib/backButton';
import { UpdateBanner, VersionLine, useAppUpdates } from './components/AppUpdates';
import {
  buildMarkdownBriefing,
  formatDisplayDate,
  formatSourceGroupLabel,
  getDisplaySummary,
  getDisplayTitle,
  needsZhTranslation,
  sanitizeHttpUrl,
  splitIntoBulletPoints,
} from './lib/exports';
import {
  findDriveDatabaseFile,
  readDriveDatabaseFile,
  serializeLocalDatabase,
  writeDriveDatabaseFile,
  type DriveDbMeta,
  type PortableDatabase,
} from './lib/driveSync';
import {
  clearDriveAccessToken,
  fetchUserBookmarks,
  fetchUserSnapshots,
  fetchUserWatchlists,
  getDriveAccessToken,
  removeUserBookmark,
  removeUserSnapshot,
  removeUserWatchlist,
  saveUserBookmark,
  saveUserSnapshot,
  saveUserWatchlist,
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
  importUserRecords,
  touchWatchlistRun,
  updateUserBookmarkNote,
} from './lib/firebase';
import type {
  AppTab,
  ArticleFullTextResponse,
  BookmarkRecord,
  ChannelStatus,
  DatePreset,
  DeepDiveAnalysis,
  FeedDigestResponse,
  NewsItem,
  NewsLanguage,
  ScrubResponse,
  SnapshotRecord,
  SourceGroup,
  TimelineMilestone,
  TranslationTarget,
  WatchlistRecord,
} from './types';

const CACHE_KEY = 'pantaumy_scrub_cache_v1';
const LOCAL_BOOKMARKS_KEY = 'pantaumy_bookmarks_v1';
const LOCAL_WATCHLISTS_KEY = 'pantaumy_watchlists_v1';
const LOCAL_SNAPSHOTS_KEY = 'pantaumy_snapshots_v1';
const LOCAL_ZH_TARGET_KEY = 'pantaumy_zh_target_v1';

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Applies a change to the latest list and, for signed-out users, saves it in this browser. */
function updateList<T>(
  setList: React.Dispatch<React.SetStateAction<T[]>>,
  localKey: string | null,
  change: (prev: T[]) => T[],
  onStorageFull: () => void
): void {
  setList((prev) => {
    const next = change(prev);
    if (localKey) {
      try {
        localStorage.setItem(localKey, JSON.stringify(next));
      } catch {
        window.setTimeout(onStorageFull, 0);
      }
    }
    return next;
  });
}

/** Deep dives and full text are cached per story and, for Chinese stories, per translation language. */
function readerKey(item: NewsItem, zhTarget: TranslationTarget): string {
  return `${item.id}_${item.language === 'ZH' ? zhTarget : item.language}`;
}

interface ReaderError {
  key: string;
  message: string;
}

const MAX_TRANSLATE_ATTEMPTS = 3;
const TRANSLATE_RETRY_MS = 35_000;

const ALL_TABS: Array<{ id: AppTab; label: string; mobileLabel: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'feed', label: 'Feed', mobileLabel: 'Feed', icon: Newspaper },
  { id: 'hansard', label: 'Hansard', mobileLabel: 'Hansard', icon: Landmark },
  { id: 'parliament', label: 'Parliament', mobileLabel: 'Seats', icon: Users },
  { id: 'saved', label: 'Saved', mobileLabel: 'Saved', icon: SavedIcon },
];
const NAV_TABS = ALL_TABS.filter((t) => !(HEADLINES_ONLY && t.id === 'hansard'));

const SOURCE_TOGGLES: Array<{ id: SourceGroup; label: string; dot: string }> = [
  { id: 'en_bm_media', label: 'EN & BM Media', dot: 'bg-[#202020]' },
  { id: 'chinese_media', label: 'Chinese Dailies', dot: 'bg-[#2b9a66]' },
  { id: 'hansard_official', label: 'Hansard & Official', dot: 'bg-[#ea2804]' },
  { id: 'social_unverified', label: 'Social (Unverified)', dot: 'bg-[#8d6e48]' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('feed');
  useBackButton(() => setActiveTab('feed'), activeTab !== 'feed');
  const appUpdates = useAppUpdates();

  // News & Timeline state
  const [items, setItems] = useState<NewsItem[]>([]);
  const [milestones, setMilestones] = useState<TimelineMilestone[]>([]);
  const [channelStatuses, setChannelStatuses] = useState<ChannelStatus[]>([]);
  const [scrapedAt, setScrapedAt] = useState<string | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubError, setScrubError] = useState<string | null>(null);

  // Date scrubber state
  const [preset, setPreset] = useState<DatePreset>('30d');
  const [windowStart, setWindowStart] = useState<string>(() => daysAgoIso(30));
  const [windowEnd, setWindowEnd] = useState<string>(() => todayIso());
  const [brushStart, setBrushStart] = useState<string>(() => daysAgoIso(30));
  const [brushEnd, setBrushEnd] = useState<string>(() => todayIso());

  // Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeGroups, setActiveGroups] = useState<SourceGroup[]>([
    'en_bm_media',
    'chinese_media',
    'hansard_official',
    'social_unverified',
  ]);
  const [activeLanguages, setActiveLanguages] = useState<NewsLanguage[]>(['EN', 'BM', 'ZH']);
  const [zhTarget, setZhTarget] = useState<TranslationTarget>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_ZH_TARGET_KEY);
      return saved === 'BM' ? 'BM' : 'EN';
    } catch {
      return 'EN';
    }
  });
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [lastScrubQuery, setLastScrubQuery] = useState('');

  const handleZhTargetChange = useCallback((next: TranslationTarget) => {
    setZhTarget(next);
    try {
      localStorage.setItem(LOCAL_ZH_TARGET_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  // Feed display & Bullet Digest state
  const [feedLayout, setFeedLayout] = useState<'list' | 'by_day'>('list');
  const [bulletMode, setBulletMode] = useState(false);
  const [digest, setDigest] = useState<FeedDigestResponse | null>(null);
  const [isDigesting, setIsDigesting] = useState(false);
  const [digestError, setDigestError] = useState<string | null>(null);
  const [isTranslatingZh, setIsTranslatingZh] = useState(false);
  const translateAttemptsRef = useRef<Map<string, number>>(new Map());
  const translatingIdsRef = useRef<Set<string>>(new Set());
  const [translateRetry, setTranslateRetry] = useState(0);

  // Reader & Deep Dive state
  const [selectedItem, setSelectedItem] = useState<NewsItem | null>(null);
  const [mobileReaderOpen, setMobileReaderOpen] = useState(false);
  const [scrubSheetOpen, setScrubSheetOpen] = useState(false);
  const [deepDiveMap, setDeepDiveMap] = useState<Record<string, DeepDiveAnalysis>>({});
  const [deepDiveLoadingKey, setDeepDiveLoadingKey] = useState<string | null>(null);
  const [deepDiveError, setDeepDiveError] = useState<ReaderError | null>(null);
  const [fullTextMap, setFullTextMap] = useState<Record<string, ArticleFullTextResponse>>({});
  const [fullTextLoadingKey, setFullTextLoadingKey] = useState<string | null>(null);
  const [fullTextError, setFullTextError] = useState<ReaderError | null>(null);

  // Auth & persistence state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveMeta, setDriveMeta] = useState<DriveDbMeta | null>(null);
  const [isDriveBusy, setIsDriveBusy] = useState(false);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>(() =>
    readLocalJson<BookmarkRecord[]>(LOCAL_BOOKMARKS_KEY, [])
  );
  const [watchlists, setWatchlists] = useState<WatchlistRecord[]>(() =>
    readLocalJson<WatchlistRecord[]>(LOCAL_WATCHLISTS_KEY, [])
  );
  const [snapshots, setSnapshots] = useState<SnapshotRecord[]>(() =>
    readLocalJson<SnapshotRecord[]>(LOCAL_SNAPSHOTS_KEY, [])
  );

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const didBootRef = useRef(false);
  const scrubRequestRef = useRef<AbortController | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Run scrub against Express API
  const runScrub = useCallback(
    async (opts: {
      query: string;
      dateStart: string;
      dateEnd: string;
      sourceGroups: SourceGroup[];
      languages: NewsLanguage[];
      silentClose?: boolean;
    }) => {
      // Only the newest scrub may update the page.
      scrubRequestRef.current?.abort();
      const request = new AbortController();
      scrubRequestRef.current = request;
      setIsScrubbing(true);
      setScrubError(null);
      try {
        const data = await postJson<ScrubResponse>(
          '/api/scrub',
          {
            query: opts.query,
            dateStart: opts.dateStart,
            dateEnd: opts.dateEnd,
            sourceGroups: opts.sourceGroups,
            languages: opts.languages,
          },
          'Request failed',
          request.signal
        );
        if (request.signal.aborted) return;
        setItems(data.items);
        setMilestones(data.milestones);
        setChannelStatuses(data.channelStatuses);
        setScrapedAt(data.scrapedAt);
        setLastScrubQuery(opts.query);
        setWindowStart(data.dateStart);
        setWindowEnd(data.dateEnd);
        setBrushStart(data.dateStart);
        setBrushEnd(data.dateEnd);
        setActiveGroups(opts.sourceGroups);
        setActiveLanguages(opts.languages);
        if (data.items.length > 0) {
          setSelectedItem((prev) =>
            prev && data.items.some((i) => i.id === prev.id) ? prev : data.items[0]
          );
        }
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(data));
        } catch {
          // Ignore storage quota errors
        }
        if (!opts.silentClose) {
          setScrubSheetOpen(false);
        }
        showToast(`Loaded ${data.items.length} Malaysian political stories.`);
      } catch (err) {
        if (request.signal.aborted) return;
        const message = err instanceof Error ? err.message : 'Unable to fetch news feeds right now.';
        setScrubError(message);
        showToast('Scrub encountered an issue — check notices.');
      } finally {
        if (scrubRequestRef.current === request) setIsScrubbing(false);
      }
    },
    [showToast]
  );

  // Boot: restore the cached scrub, or run the first one
  useEffect(() => {
    if (didBootRef.current) return;
    didBootRef.current = true;

    const cached = readLocalJson<ScrubResponse | null>(CACHE_KEY, null);
    if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
      setItems(cached.items);
      setMilestones(cached.milestones ?? []);
      setChannelStatuses(cached.channelStatuses ?? []);
      setScrapedAt(cached.scrapedAt ?? null);
      setWindowStart(cached.dateStart || daysAgoIso(30));
      setWindowEnd(cached.dateEnd || todayIso());
      setBrushStart(cached.dateStart || daysAgoIso(30));
      setBrushEnd(cached.dateEnd || todayIso());
      setSelectedItem(cached.items[0]);
    } else {
      void runScrub({
        query: '',
        dateStart: daysAgoIso(30),
        dateEnd: todayIso(),
        sourceGroups: ['en_bm_media', 'chinese_media', 'hansard_official', 'social_unverified'],
        languages: ['EN', 'BM', 'ZH'],
        silentClose: true,
      });
    }
  }, [runScrub]);

  // Automatically translate any loaded/cached Chinese items missing EN or BM text
  useEffect(() => {
    const missing = items.filter(
      (it) =>
        needsZhTranslation(it) &&
        !translatingIdsRef.current.has(it.id) &&
        (translateAttemptsRef.current.get(it.id) ?? 0) < MAX_TRANSLATE_ATTEMPTS
    );
    if (missing.length === 0) return;

    const batch = missing.slice(0, 16);
    for (const it of batch) {
      translatingIdsRef.current.add(it.id);
      translateAttemptsRef.current.set(it.id, (translateAttemptsRef.current.get(it.id) ?? 0) + 1);
    }

    setIsTranslatingZh(true);
    (async () => {
      try {
        const payload = await postJson<{
          translations?: Array<{
            id: string;
            titleEn?: string;
            titleBm?: string;
            summaryEn?: string;
            summaryBm?: string;
          }>;
        }>(
          '/api/translate',
          {
            items: batch.map((it) => ({
              id: it.id,
              titleOriginal: it.titleOriginal,
              summary: it.summary,
            })),
          },
          'Translation failed'
        );
        const map = new Map(
          (payload.translations ?? []).filter((t) => t.titleEn || t.titleBm).map((t) => [t.id, t])
        );
        if (map.size === 0) throw new Error('No translations returned');

        setItems((prev) => {
          const next = prev.map((it) => {
            const tr = map.get(it.id);
            if (!tr) return it;
            return {
              ...it,
              titleEn: tr.titleEn || it.titleEn,
              titleBm: tr.titleBm || it.titleBm,
              summary: tr.summaryEn || it.summary,
              summaryEn: tr.summaryEn || it.summaryEn,
              summaryBm: tr.summaryBm || it.summaryBm,
            };
          });
          try {
            const cached = readLocalJson<ScrubResponse | null>(CACHE_KEY, null);
            if (cached) {
              localStorage.setItem(CACHE_KEY, JSON.stringify({ ...cached, items: next }));
            }
          } catch {
            // ignore storage errors
          }
          return next;
        });

        setSelectedItem((prev) => {
          if (!prev) return prev;
          const tr = map.get(prev.id);
          if (!tr) return prev;
          return {
            ...prev,
            titleEn: tr.titleEn || prev.titleEn,
            titleBm: tr.titleBm || prev.titleBm,
            summary: tr.summaryEn || prev.summary,
            summaryEn: tr.summaryEn || prev.summaryEn,
            summaryBm: tr.summaryBm || prev.summaryBm,
          };
        });
      } catch {
        // Runs in the background, so stay quiet and try again shortly.
        window.setTimeout(() => setTranslateRetry((n) => n + 1), TRANSLATE_RETRY_MS);
      } finally {
        batch.forEach((it) => translatingIdsRef.current.delete(it.id));
        setIsTranslatingZh(translatingIdsRef.current.size > 0);
      }
    })();
  }, [items, translateRetry]);

  // Auth listener & Firestore hydration
  useEffect(() => {
    const unsubscribe = subscribeToAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setDriveConnected(false);
      setDriveMeta(null);
      setBookmarks(readLocalJson<BookmarkRecord[]>(LOCAL_BOOKMARKS_KEY, []));
      setWatchlists(readLocalJson<WatchlistRecord[]>(LOCAL_WATCHLISTS_KEY, []));
      setSnapshots(readLocalJson<SnapshotRecord[]>(LOCAL_SNAPSHOTS_KEY, []));
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const [bm, wl, sn] = await Promise.all([
          fetchUserBookmarks(user.uid),
          fetchUserWatchlists(user.uid),
          fetchUserSnapshots(user.uid),
        ]);
        if (!cancelled) {
          setBookmarks(bm);
          setWatchlists(wl);
          setSnapshots(sn);
        }
      } catch (err) {
        console.error('Failed to load cloud archive:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Derived filters & topic options
  const availableTopics = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => it.topics.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [items]);

  // Everything except the date filter, so the timeline shows the same stories as the list.
  const timelineItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activeTab === 'hansard' && item.sourceGroup !== 'hansard_official') return false;
      if (activeTab !== 'hansard' && !activeGroups.includes(item.sourceGroup)) return false;
      if (!activeLanguages.includes(item.language)) return false;
      if (topicFilter !== 'all' && !item.topics.includes(topicFilter)) return false;

      if (q) {
        const hay = `${item.titleEn} ${item.titleBm ?? ''} ${item.titleOriginal} ${item.summary} ${item.summaryBm ?? ''} ${item.outlet} ${item.entities.join(' ')} ${item.topics.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, activeTab, activeGroups, activeLanguages, topicFilter, searchQuery]);

  const filteredItems = useMemo(
    () =>
      timelineItems.filter((item) => {
        const day = item.publishedAt.slice(0, 10);
        return day >= brushStart && day <= brushEnd;
      }),
    [timelineItems, brushStart, brushEnd]
  );

  const relatedItems = useMemo(() => {
    if (!selectedItem?.relatedGroupId) return [];
    return items.filter(
      (it) => it.id !== selectedItem.id && it.relatedGroupId === selectedItem.relatedGroupId
    );
  }, [items, selectedItem]);

  const bookmarkByNewsId = useMemo(() => {
    // Also match by link: the same story can have a different id from RSS than from search.
    const map = new Map<string, BookmarkRecord>();
    bookmarks.forEach((b) => {
      map.set(b.newsId, b);
      if (b.url) map.set(b.url, b);
    });
    return map;
  }, [bookmarks]);
  const findBookmark = (item: NewsItem) => bookmarkByNewsId.get(item.id) ?? bookmarkByNewsId.get(item.url);

  const failedChannels = useMemo(() => channelStatuses.filter((c) => !c.ok), [channelStatuses]);

  // Timeline handlers
  const handlePresetChange = (nextPreset: DatePreset) => {
    setPreset(nextPreset);
    const end = todayIso();
    const spanDays = nextPreset === '24h' ? 1 : nextPreset === '7d' ? 7 : nextPreset === '30d' ? 30 : 90;
    const start = daysAgoIso(spanDays);
    setWindowStart(start);
    setWindowEnd(end);
    setBrushStart(start);
    setBrushEnd(end);
  };

  const handleBrushChange = (start: string, end: string) => {
    setPreset('custom');
    setBrushStart(start);
    setBrushEnd(end);
  };

  const handleSnapToDate = (date: string) => {
    setPreset('custom');
    setBrushStart(date);
    setBrushEnd(date);
    const match = timelineItems.find((i) => i.publishedAt.slice(0, 10) === date);
    if (match) setSelectedItem(match);
  };

  const toggleGroup = (g: SourceGroup) => {
    setActiveGroups((prev) =>
      prev.includes(g) ? (prev.length > 1 ? prev.filter((x) => x !== g) : prev) : [...prev, g]
    );
  };

  const toggleLang = (l: NewsLanguage) => {
    setActiveLanguages((prev) =>
      prev.includes(l) ? (prev.length > 1 ? prev.filter((x) => x !== l) : prev) : [...prev, l]
    );
  };

  const handleSelectItem = (item: NewsItem) => {
    setSelectedItem(item);
    if (window.innerWidth < 1024) {
      setMobileReaderOpen(true);
    }
  };

  // Load full open-access article text (respects paywalls, translates ZH)
  const handleReadFullText = async (item: NewsItem) => {
    const cacheKey = readerKey(item, zhTarget);
    setFullTextLoadingKey(cacheKey);
    setFullTextError(null);
    try {
      const data = await postJson<ArticleFullTextResponse>(
        '/api/article',
        {
          url: item.url,
          language: item.language,
          translationTarget: zhTarget,
          paywalled: Boolean(item.paywalled),
        },
        'Unable to load full text'
      );
      setFullTextMap((prev) => ({ ...prev, [cacheKey]: data }));
    } catch (err) {
      setFullTextError({
        key: cacheKey,
        message: err instanceof Error ? err.message : 'Unable to load article text right now.',
      });
    } finally {
      setFullTextLoadingKey((cur) => (cur === cacheKey ? null : cur));
    }
  };

  // Deep Dive handler
  const handleRunDeepDive = async (item: NewsItem) => {
    const cacheKey = readerKey(item, zhTarget);
    if (deepDiveMap[cacheKey]) return;
    setDeepDiveLoadingKey(cacheKey);
    setDeepDiveError(null);
    try {
      const data = await postJson<DeepDiveAnalysis>(
        '/api/summarize',
        {
          url: item.url,
          title: getDisplayTitle(item, zhTarget),
          summary: getDisplaySummary(item, zhTarget),
          language: item.language,
          translationTarget: zhTarget,
          paywalled: Boolean(item.paywalled),
        },
        'Deep dive failed'
      );
      setDeepDiveMap((prev) => ({ ...prev, [cacheKey]: data }));
    } catch (err) {
      setDeepDiveError({
        key: cacheKey,
        message: err instanceof Error ? err.message : 'Unable to analyze this article.',
      });
    } finally {
      setDeepDiveLoadingKey((cur) => (cur === cacheKey ? null : cur));
    }
  };

  // Generate executive bullet digest of currently visible stories
  const handleGenerateDigest = async () => {
    if (filteredItems.length === 0) {
      showToast('No stories in the current filter to summarize.');
      return;
    }
    setIsDigesting(true);
    setDigestError(null);
    try {
      const data = await postJson<FeedDigestResponse>(
        '/api/digest',
        {
          language: zhTarget,
          items: filteredItems.slice(0, 15).map((it) => ({
            title: getDisplayTitle(it, zhTarget),
            summary: getDisplaySummary(it, zhTarget),
            outlet: it.outlet,
            url: it.url,
            unverified: it.verificationStatus === 'unverified' || it.sourceGroup === 'social_unverified',
          })),
        },
        'Digest failed'
      );
      setDigest(data);
    } catch (err) {
      setDigestError(err instanceof Error ? err.message : 'Unable to create bullet summary.');
    } finally {
      setIsDigesting(false);
    }
  };

  const handleCopyDigest = async () => {
    if (!digest) return;
    const text = [
      digest.headline,
      ...digest.bullets.map((b) => `- ${b.text} (${b.outlet}${b.unverified ? ' · Unverified' : ''})`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast('Bullet summary copied.');
    } catch {
      showToast('Could not copy automatically — select text to copy.');
    }
  };

  const warnStorageFull = () => showToast('Browser storage is full — this change will be lost when you reload.');
  const changeBookmarks = (change: (prev: BookmarkRecord[]) => BookmarkRecord[]) =>
    updateList(setBookmarks, user ? null : LOCAL_BOOKMARKS_KEY, change, warnStorageFull);
  const changeWatchlists = (change: (prev: WatchlistRecord[]) => WatchlistRecord[]) =>
    updateList(setWatchlists, user ? null : LOCAL_WATCHLISTS_KEY, change, warnStorageFull);
  const changeSnapshots = (change: (prev: SnapshotRecord[]) => SnapshotRecord[]) =>
    updateList(setSnapshots, user ? null : LOCAL_SNAPSHOTS_KEY, change, warnStorageFull);

  // Bookmark / Watchlist / Snapshot CRUD (Firestore if signed in, localStorage otherwise)
  const handleToggleBookmark = async (item: NewsItem) => {
    try {
      const existing = findBookmark(item);
      if (existing) {
        if (user) {
          await removeUserBookmark(user.uid, existing.id);
        }
        changeBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
        showToast('Removed from saved stories.');
        return;
      }

      if (user) {
        const saved = await saveUserBookmark(user.uid, {
          ...item,
          titleEn: getDisplayTitle(item, 'EN'),
          summary: getDisplaySummary(item, 'EN'),
        });
        changeBookmarks((prev) => [saved, ...prev]);
      } else {
        const now = Date.now();
        const local: BookmarkRecord = {
          id: item.id,
          ownerId: 'local',
          newsId: item.id,
          titleOriginal: item.titleOriginal,
          titleEn: getDisplayTitle(item, 'EN'),
          summary: getDisplaySummary(item, 'EN'),
          outlet: item.outlet,
          sourceGroup: item.sourceGroup,
          language: item.language,
          publishedAt: item.publishedAt,
          url: sanitizeHttpUrl(item.url),
          topics: item.topics,
          createdAtMs: now,
          updatedAtMs: now,
        };
        changeBookmarks((prev) => [local, ...prev]);
      }
      showToast(user ? 'Saved to cloud archive.' : 'Saved locally in this browser.');
    } catch {
      showToast('Unable to update saved story — check your connection or sign-in.');
    }
  };

  const handleSaveNote = async (item: NewsItem, note: string) => {
    const existing = findBookmark(item);
    if (!existing) return;
    try {
      if (user) {
        await updateUserBookmarkNote(user.uid, existing.id, note);
      }
      const updatedAtMs = Date.now();
      changeBookmarks((prev) =>
        prev.map((b) => (b.id === existing.id ? { ...b, note: note.trim(), updatedAtMs } : b))
      );
      showToast('Research note saved.');
    } catch {
      showToast('Unable to save note — check your connection.');
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    try {
      if (user) await removeUserBookmark(user.uid, id);
      changeBookmarks((prev) => prev.filter((b) => b.id !== id));
      showToast('Removed saved story.');
    } catch {
      showToast('Unable to remove saved story — check your connection.');
    }
  };

  const handleCreateWatchlist = async (wl: {
    name: string;
    query: string;
    sourceGroups: SourceGroup[];
    languages: NewsLanguage[];
  }) => {
    try {
      if (user) {
        const saved = await saveUserWatchlist(user.uid, wl);
        changeWatchlists((prev) => [saved, ...prev]);
      } else {
        const now = Date.now();
        const local: WatchlistRecord = {
          id: `wl_${now}`,
          ownerId: 'local',
          ...wl,
          createdAtMs: now,
          updatedAtMs: now,
        };
        changeWatchlists((prev) => [local, ...prev]);
      }
      showToast(`Watchlist "${wl.name}" saved.`);
    } catch {
      showToast('Unable to save watchlist — check your connection.');
    }
  };

  const handleRunWatchlist = async (wl: WatchlistRecord) => {
    setActiveTab('feed');
    await runScrub({
      query: wl.query,
      dateStart: windowStart,
      dateEnd: windowEnd,
      sourceGroups: wl.sourceGroups,
      languages: wl.languages,
    });
    if (user) {
      try {
        const stamp = await touchWatchlistRun(user.uid, wl.id);
        setWatchlists((prev) => prev.map((w) => (w.id === wl.id ? { ...w, lastRunAt: stamp } : w)));
      } catch {
        // Non-blocking timestamp update
      }
    }
  };

  const handleDeleteWatchlist = async (id: string) => {
    try {
      if (user) await removeUserWatchlist(user.uid, id);
      changeWatchlists((prev) => prev.filter((w) => w.id !== id));
    } catch {
      showToast('Unable to delete watchlist — check your connection.');
    }
  };

  const handleSaveSnapshot = async (title: string) => {
    const md = buildMarkdownBriefing(title, brushStart, brushEnd, filteredItems, zhTarget);
    try {
      if (user) {
        const saved = await saveUserSnapshot(user.uid, {
          title,
          dateRangeStart: brushStart,
          dateRangeEnd: brushEnd,
          itemCount: filteredItems.length,
          summaryMarkdown: md,
        });
        changeSnapshots((prev) => [saved, ...prev]);
      } else {
        const local: SnapshotRecord = {
          id: `sn_${Date.now()}`,
          ownerId: 'local',
          title,
          dateRangeStart: brushStart,
          dateRangeEnd: brushEnd,
          itemCount: filteredItems.length,
          summaryMarkdown: md,
          createdAtMs: Date.now(),
        };
        changeSnapshots((prev) => [local, ...prev]);
      }
      showToast(`Snapshot "${title}" saved.`);
    } catch {
      showToast('Unable to save snapshot — check your connection.');
    }
  };

  const handleDeleteSnapshot = async (id: string) => {
    try {
      if (user) await removeUserSnapshot(user.uid, id);
      changeSnapshots((prev) => prev.filter((s) => s.id !== id));
    } catch {
      showToast('Unable to delete snapshot — check your connection.');
    }
  };

  /**
   * Signed out: the file replaces what is stored in this browser.
   * Signed in: records missing from the cloud archive are added to it, so the
   * page, the archive and later edits all stay in step. Nothing is deleted.
   */
  const applyImportedDatabase = async (dbData: PortableDatabase, origin: string) => {
    if (!user) {
      changeBookmarks(() => dbData.bookmarks);
      changeWatchlists(() => dbData.watchlists);
      changeSnapshots(() => dbData.snapshots);
      showToast(
        `Loaded ${dbData.bookmarks.length} stories, ${dbData.watchlists.length} watchlists, ${dbData.snapshots.length} snapshots from ${origin}.`
      );
      return;
    }
    const added = await importUserRecords(user.uid, dbData);
    changeBookmarks((prev) => [...added.bookmarks, ...prev]);
    changeWatchlists((prev) => [...added.watchlists, ...prev]);
    changeSnapshots((prev) => [...added.snapshots, ...prev]);
    const count = added.bookmarks.length + added.watchlists.length + added.snapshots.length;
    showToast(
      `Added ${count} new record(s) from ${origin} to your cloud archive.` +
        (added.failed > 0 ? ` ${added.failed} could not be saved.` : '')
    );
  };

  const handleDriveUnauthorized = useCallback(() => {
    clearDriveAccessToken();
    setDriveConnected(false);
    setDriveMeta(null);
    showToast('Google Drive session expired — reconnect Drive to continue.');
  }, [showToast]);

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      const token = getDriveAccessToken();
      if (token) {
        setDriveConnected(true);
        try {
          const existing = await findDriveDatabaseFile(token);
          setDriveMeta(existing);
        } catch (err) {
          if (err instanceof Error && err.message === 'DRIVE_UNAUTHORIZED') {
            handleDriveUnauthorized();
            return;
          }
        }
        showToast('Signed in — Google Drive & cloud archive connected.');
      } else {
        setDriveConnected(false);
        showToast('Signed in — cloud archive connected.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-in cancelled.');
    }
  };

  const handleSignOut = async () => {
    setDriveConnected(false);
    setDriveMeta(null);
    await signOutUser();
    showToast('Signed out.');
  };

  const handleSaveToDrive = async () => {
    const token = getDriveAccessToken();
    if (!token) {
      setDriveConnected(false);
      showToast('Reconnect Google Drive first to save your database.');
      return;
    }
    setIsDriveBusy(true);
    try {
      const payload = serializeLocalDatabase({ bookmarks, watchlists, snapshots });
      const targetId = driveMeta?.fileId ?? (await findDriveDatabaseFile(token))?.fileId ?? null;
      const savedMeta = await writeDriveDatabaseFile(token, payload, targetId);
      setDriveMeta(savedMeta);
      showToast('Saved pantaumy-local-db.json to Google Drive.');
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_UNAUTHORIZED') {
        handleDriveUnauthorized();
      } else {
        showToast(err instanceof Error ? err.message : 'Failed to save database to Google Drive.');
      }
    } finally {
      setIsDriveBusy(false);
    }
  };

  const handleLoadFromDrive = async () => {
    const token = getDriveAccessToken();
    if (!token) {
      setDriveConnected(false);
      showToast('Reconnect Google Drive first to load your database.');
      return;
    }
    setIsDriveBusy(true);
    try {
      const meta = driveMeta ?? (await findDriveDatabaseFile(token));
      if (!meta) {
        showToast('No pantaumy-local-db.json found in Google Drive yet.');
        return;
      }
      setDriveMeta(meta);
      const dbData = await readDriveDatabaseFile(token, meta.fileId);
      await applyImportedDatabase(dbData, 'Drive');
    } catch (err) {
      if (err instanceof Error && err.message === 'DRIVE_UNAUTHORIZED') {
        handleDriveUnauthorized();
      } else {
        showToast(err instanceof Error ? err.message : 'Failed to load database from Google Drive.');
      }
    } finally {
      setIsDriveBusy(false);
    }
  };

  const handleImportDatabase = async (dbData: PortableDatabase) => {
    try {
      await applyImportedDatabase(dbData, 'file');
    } catch {
      showToast('Unable to import into your cloud archive — check your connection.');
    }
  };

  const selectedKey = selectedItem ? readerKey(selectedItem, zhTarget) : '';
  const selectedBookmark = selectedItem ? findBookmark(selectedItem) : undefined;

  return (
    <div className="min-h-screen flex flex-col bg-[#f9f7f3] text-[#202020] pb-[calc(4rem+env(safe-area-inset-bottom,0px))] md:pb-0">
      <OfflineBanner />
      <UpdateBanner update={appUpdates.update} dismiss={appUpdates.dismiss} />

      {/* Top Bar: 3 zones (Wordmark — 4 Nav Links — 1 Primary Orange Pill CTA) */}
      <header className="sticky top-0 z-30 bg-[#f9f7f3]/95 backdrop-blur-md border-b border-[#202020]/12 pt-safe">
        <div className="max-w-[1280px] mx-auto h-[60px] px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('feed');
            }}
            className="text-xl font-bold tracking-[-0.03em] text-[#202020] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            PantauMY
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-semibold"
          >
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'border-[#ea2804] text-[#202020]'
                      : 'border-transparent text-[#575757] hover:text-[#202020]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setScrubSheetOpen(true)}
            className="inline-flex items-center justify-center gap-2 h-[40px] px-5 rounded-full bg-[#ea2804] text-white text-sm font-semibold hover:bg-[#c01f00] active:bg-[#c01f00] transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScrubbing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Run Scrub</span>
          </button>
        </div>
      </header>

      {/* Hero Band (Full-bleed orange mesh on Feed; cream display opener on secondary tabs) */}
      {activeTab === 'feed' ? (
        <section className="hero-mesh w-full text-white">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
            <div className="max-w-3xl">
              <h1 className="text-[clamp(2.5rem,6vw,4.5rem)] font-bold leading-[1.0] tracking-[-0.03em] text-white">
                Track Malaysia&apos;s political pulse.
              </h1>
              <p className="mt-3 text-base sm:text-lg text-white/90 max-w-2xl leading-relaxed">
                English &amp; BM media as published, Chinese dailies translated to {zhTarget === 'BM' ? 'Bahasa Malaysia' : 'English'}
                {HEADLINES_ONLY ? '.' : ', Parliament Hansard, and tagged social context.'}
              </p>
              {scrapedAt && (
                <p className="mt-2 text-xs font-mono tabular-nums text-white/80">
                  Last scrubbed {formatDisplayDate(scrapedAt)} · {items.length} loaded stories
                </p>
              )}
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <PWAInstallButton compact onHero />
            </div>
          </div>
        </section>
      ) : (
        <section className="w-full border-b border-[#202020]/10 bg-[#f9f7f3]">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-8 pb-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
            <div>
              <h1 className="text-[clamp(2rem,5vw,3.5rem)] font-bold leading-[1.0] tracking-[-0.03em] text-[#202020]">
                {activeTab === 'hansard' && 'Parliament Hansard'}
                {activeTab === 'parliament' && 'Dewan Rakyat Seats'}
                {activeTab === 'saved' && 'Saved Archive'}
              </h1>
              <p className="mt-2 text-sm sm:text-base text-[#575757]">
                {activeTab === 'hansard' && 'Official Dewan Rakyat / Dewan Negara records, PMO releases, and ministry statements.'}
                {activeTab === 'parliament' && '15th Parliament hemicycle, government-support ledger, coalition affiliations, and 2026 realignments.'}
                {activeTab === 'saved' && 'Bookmarks, watchlists, snapshots, Google Drive sync, and portable OneDrive database files.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact />
            </div>
          </div>
        </section>
      )}

      {/* Main Content Container on Warm Cream Canvas */}
      <main id="top" className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Inline Error / Partial Feed Notices */}
        {scrubError && (
          <div className="rounded-[10px] bg-[#202020] text-[#fcfcfc] px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm font-mono">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#ff6a3d]" aria-hidden="true" />
            <div className="flex-1">
              <span>{scrubError}</span>
            </div>
            <button
              type="button"
              onClick={() => setScrubSheetOpen(true)}
              className="text-xs font-semibold text-[#ff6a3d] underline whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {!scrubError && failedChannels.length > 0 && activeTab !== 'saved' && activeTab !== 'parliament' && (
          <div className="rounded-[10px] bg-[#f3f0e8] border border-[#202020]/12 px-4 py-2.5 text-xs text-[#3a3a3a] flex flex-wrap items-center justify-between gap-2">
            <span>
              Partial coverage: {failedChannels.map((f) => f.name).join(', ')} did not respond during the last scrub.
            </span>
            <button
              type="button"
              onClick={() => setScrubSheetOpen(true)}
              className="font-semibold text-[#ea2804] hover:underline whitespace-nowrap"
            >
              View channels
            </button>
          </div>
        )}

        {/* Prominent Interactive Timeline Scrubber */}
        {activeTab !== 'saved' && activeTab !== 'parliament' && (
          <TimelineScrubber
            items={timelineItems}
            milestones={milestones}
            windowStart={windowStart}
            windowEnd={windowEnd}
            brushStart={brushStart}
            brushEnd={brushEnd}
            preset={preset}
            onPresetChange={handlePresetChange}
            onBrushChange={handleBrushChange}
            onSnapToDate={handleSnapToDate}
          />
        )}

        {/* Pill Filter Toolbar */}
        {activeTab !== 'saved' && activeTab !== 'parliament' && (
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="w-4 h-4 text-[#8d8d8d] absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter loaded headlines, MPs, bills…"
                  aria-label="Filter loaded headlines"
                  className="w-full h-[44px] pl-11 pr-4 rounded-full border border-[#202020]/15 bg-white text-sm text-[#202020] placeholder:text-[#8d8d8d]"
                />
              </div>

              <select
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
                aria-label="Filter by topic"
                className="h-[44px] px-4 rounded-full border border-[#202020]/15 bg-white text-xs font-semibold text-[#202020]"
              >
                <option value="all">All Topics</option>
                {availableTopics.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeTab !== 'hansard' && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0">
                  {SOURCE_TOGGLES.map((src) => {
                    const active = activeGroups.includes(src.id);
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => toggleGroup(src.id)}
                        className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'bg-white border-[#202020] text-[#202020]'
                            : 'bg-transparent border-[#202020]/15 text-[#646464] hover:border-[#202020]/40'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${src.dot} ${active ? 'opacity-100' : 'opacity-30'}`} aria-hidden="true" />
                        <span>{src.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="inline-flex items-center p-0.5 bg-[#f3f0e8] border border-[#202020]/10 rounded-full gap-0.5">
                {(['EN', 'BM', 'ZH'] as NewsLanguage[]).map((lang) => {
                  const active = activeLanguages.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => toggleLang(lang)}
                      className={`min-h-[32px] px-3 text-[11px] font-mono font-medium rounded-full transition-colors ${
                        active ? 'bg-[#202020] text-[#fcfcfc]' : 'text-[#575757] hover:text-[#202020]'
                      }`}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>

              <div
                className="inline-flex items-center p-0.5 bg-[#f3f0e8] border border-[#202020]/10 rounded-full gap-0.5"
                title="Translate Chinese media into English or Bahasa Malaysia"
              >
                <span className="pl-2.5 pr-1 text-[11px] font-mono text-[#646464] whitespace-nowrap">
                  ZH→
                </span>
                {(['EN', 'BM'] as TranslationTarget[]).map((target) => (
                  <button
                    key={target}
                    type="button"
                    onClick={() => handleZhTargetChange(target)}
                    className={`min-h-[32px] px-2.5 text-[11px] font-mono font-medium rounded-full transition-colors ${
                      zhTarget === target
                        ? 'bg-[#2b9a66] text-white'
                        : 'text-[#575757] hover:text-[#202020]'
                    }`}
                  >
                    {target}
                  </button>
                ))}
              </div>

              {!HEADLINES_ONLY && (
              <button
                type="button"
                onClick={() => void handleGenerateDigest()}
                disabled={isDigesting || filteredItems.length === 0}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full bg-[#202020] text-[#fcfcfc] text-xs font-semibold hover:bg-black disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isDigesting ? 'Summarizing…' : 'Bullet Digest'}</span>
              </button>
              )}

              <button
                type="button"
                onClick={() => setScrubSheetOpen(true)}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full border border-[#202020] bg-white text-xs font-semibold text-[#202020] hover:bg-[#f3f0e8] whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Query</span>
              </button>
            </div>
          </div>
        )}

        {/* Active View Content */}
        {activeTab === 'parliament' ? (
          <ParliamentView
            onSearchNewsForParty={(query) => {
              setSearchQuery(query);
              setTopicFilter('all');
              setActiveTab('feed');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeTab === 'saved' ? (
          <SavedView
            user={user}
            authReady={authReady}
            driveConnected={driveConnected}
            driveMeta={driveMeta}
            isDriveBusy={isDriveBusy}
            onSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
            onSaveToDrive={() => void handleSaveToDrive()}
            onLoadFromDrive={() => void handleLoadFromDrive()}
            onImportDatabase={(dbData) => void handleImportDatabase(dbData)}
            bookmarks={bookmarks}
            watchlists={watchlists}
            snapshots={snapshots}
            activeItems={filteredItems}
            brushStart={brushStart}
            brushEnd={brushEnd}
            zhTarget={zhTarget}
            onOpenBookmark={(bm) => {
              const restored: NewsItem = {
                id: bm.newsId,
                titleOriginal: bm.titleOriginal,
                titleEn: bm.titleEn,
                summary: bm.summary,
                outlet: bm.outlet,
                sourceGroup: bm.sourceGroup,
                language: bm.language,
                publishedAt: bm.publishedAt,
                url: sanitizeHttpUrl(bm.url),
                topics: bm.topics,
                entities: [],
                ingestionMethod: 'web_search',
              };
              setSelectedItem(restored);
              setActiveTab('feed');
              if (window.innerWidth < 1024) setMobileReaderOpen(true);
            }}
            onDeleteBookmark={(id) => void handleDeleteBookmark(id)}
            onCreateWatchlist={(wl) => void handleCreateWatchlist(wl)}
            onRunWatchlist={(wl) => void handleRunWatchlist(wl)}
            onDeleteWatchlist={(id) => void handleDeleteWatchlist(id)}
            onSaveSnapshot={(title) => void handleSaveSnapshot(title)}
            onDeleteSnapshot={(id) => void handleDeleteSnapshot(id)}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Primary Stream Column */}
            <div className="lg:col-span-7 xl:col-span-8 min-w-0 space-y-4">
              {/* Executive Bullet Digest Dark Pull-Quote Well */}
              {(digest || digestError) && (
                <section className="bg-[#202020] text-[#fcfcfc] rounded-[16px] p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-white/15">
                    <div>
                      <div className="text-[11px] font-mono text-[#fcfcfc]/65">
                        Bullet Digest · {digest?.language ?? zhTarget}
                        {digest?.mode === 'extractive' ? ' · Quick extract' : ''}
                      </div>
                      <h2 className="mt-0.5 text-lg font-bold tracking-[-0.02em]">
                        {digestError ? 'Summary unavailable' : digest?.headline}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {digest && (
                        <button
                          type="button"
                          onClick={() => void handleCopyDigest()}
                          className="inline-flex items-center gap-1.5 h-[32px] px-3 rounded-full border border-white/20 text-xs font-semibold text-[#fcfcfc] hover:bg-white/10"
                        >
                          <Copy className="w-3 h-3" aria-hidden="true" />
                          <span>Copy</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setDigest(null);
                          setDigestError(null);
                        }}
                        aria-label="Close bullet digest"
                        className="w-8 h-8 rounded-full border border-white/20 flex items-center justify-center text-[#fcfcfc]/80 hover:text-white hover:bg-white/10"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {digestError ? (
                    <p className="text-xs text-[#ff6a3d]">{digestError}</p>
                  ) : (
                    digest && (
                      <>
                        <ul className="space-y-2 text-sm text-[#fcfcfc]/90 leading-relaxed list-disc pl-5">
                          {digest.bullets.map((b, idx) => {
                            const safeUrl = sanitizeHttpUrl(b.url);
                            return (
                              <li key={idx}>
                                <span>{b.text}</span>{' '}
                                {safeUrl ? (
                                  <a
                                    href={safeUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 text-xs font-mono text-[#ff6a3d] hover:underline"
                                  >
                                    <span>{b.outlet}</span>
                                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  </a>
                                ) : (
                                  <span className="text-xs font-mono text-[#fcfcfc]/65">({b.outlet})</span>
                                )}
                                {b.unverified && (
                                  <span className="ml-1.5 text-[11px] font-mono text-[#f4a8a0]">
                                    [Unverified]
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                        {digest.note && (
                          <p className="text-[11px] text-[#fcfcfc]/60 font-mono pt-1">{digest.note}</p>
                        )}
                      </>
                    )
                  )}
                </section>
              )}

              {/* Unified Stream Header Bar: count + List/By Day + Full/Bullets */}
              <div className="bg-white border border-[#202020]/12 rounded-[10px] px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#3a3a3a]">
                  <span className="font-mono tabular-nums">
                    {filteredItems.length} {filteredItems.length === 1 ? 'story' : 'stories'}
                    {lastScrubQuery ? ` matching "${lastScrubQuery}"` : ''}
                  </span>
                  {isTranslatingZh && (
                    <span className="font-mono text-[#2b9a66]">· Translating Chinese dailies…</span>
                  )}
                  {(brushStart !== windowStart || brushEnd !== windowEnd || searchQuery || topicFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setBrushStart(windowStart);
                        setBrushEnd(windowEnd);
                        setSearchQuery('');
                        setTopicFilter('all');
                      }}
                      className="font-semibold text-[#ea2804] hover:underline whitespace-nowrap"
                    >
                      Reset filters
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div
                    className="inline-flex items-center p-0.5 bg-[#f3f0e8] border border-[#202020]/10 rounded-full gap-0.5"
                    role="group"
                    aria-label="Feed grouping"
                  >
                    <button
                      type="button"
                      onClick={() => setFeedLayout('list')}
                      className={`inline-flex items-center gap-1 min-h-[30px] px-2.5 text-[11px] font-semibold rounded-full transition-colors whitespace-nowrap ${
                        feedLayout === 'list' ? 'bg-[#202020] text-[#fcfcfc]' : 'text-[#575757] hover:text-[#202020]'
                      }`}
                    >
                      <List className="w-3 h-3" aria-hidden="true" />
                      <span>List</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedLayout('by_day')}
                      className={`inline-flex items-center gap-1 min-h-[30px] px-2.5 text-[11px] font-semibold rounded-full transition-colors whitespace-nowrap ${
                        feedLayout === 'by_day' ? 'bg-[#202020] text-[#fcfcfc]' : 'text-[#575757] hover:text-[#202020]'
                      }`}
                    >
                      <CalendarDays className="w-3 h-3" aria-hidden="true" />
                      <span>By Day</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setBulletMode((v) => !v)}
                    className={`inline-flex items-center min-h-[32px] px-3 rounded-full border text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      bulletMode
                        ? 'bg-[#ea2804] border-[#ea2804] text-white'
                        : 'bg-white border-[#202020]/15 text-[#202020] hover:border-[#202020]/40'
                    }`}
                  >
                    {bulletMode ? 'Bullets On' : 'Bullet Mode'}
                  </button>
                </div>
              </div>

              {isScrubbing && items.length === 0 ? (
                <div className="bg-white border border-[#202020]/12 rounded-[10px] divide-y divide-[#202020]/10">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="px-5 py-5 space-y-2.5 animate-pulse">
                      <div className="h-3 w-48 bg-[#f3f0e8] rounded-full" />
                      <div className="h-5 w-11/12 bg-[#f3f0e8] rounded-full" />
                      <div className="h-3 w-3/4 bg-[#f9f7f3] rounded-full" />
                    </div>
                  ))}
                </div>
              ) : feedLayout === 'by_day' ? (
                <TimelineSwimlane
                  items={filteredItems}
                  milestones={milestones}
                  selectedId={selectedItem?.id ?? null}
                  zhTarget={zhTarget}
                  bulletMode={bulletMode}
                  onSelect={handleSelectItem}
                />
              ) : (
                <section className="bg-white border border-[#202020]/12 rounded-[10px] overflow-hidden">

                  {filteredItems.length === 0 ? (
                    <div className="px-6 py-16 text-center">
                      <p className="text-lg font-semibold text-[#202020]">
                        {activeTab === 'hansard'
                          ? 'No Parliament Hansard records in this window'
                          : 'No stories match the current timeline and filters'}
                      </p>
                      <p className="mt-2 text-sm text-[#575757] max-w-sm mx-auto">
                        Expand the scrubber window, enable additional languages, or run a fresh live scrub for this topic.
                      </p>
                      <button
                        type="button"
                        onClick={() => setScrubSheetOpen(true)}
                        className="mt-6 inline-flex items-center justify-center gap-2 min-h-[44px] px-6 rounded-full bg-[#202020] text-[#fcfcfc] text-sm font-semibold hover:bg-black transition-colors"
                      >
                        <RefreshCw className="w-4 h-4" aria-hidden="true" />
                        <span>Run Live Scrub</span>
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#202020]/10">
                      {filteredItems.map((item) => {
                        const isSelected = selectedItem?.id === item.id;
                        const saved = Boolean(findBookmark(item));
                        const hasCluster = Boolean(item.relatedGroupId);
                        return (
                          <article
                            key={item.id}
                            className={`transition-colors ${
                              isSelected ? 'bg-[#f3f0e8]' : 'hover:bg-[#f9f7f3]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectItem(item)}
                              className="w-full px-4 sm:px-5 py-4 text-left flex items-start justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-xs text-[#646464] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono">
                                  <span className="font-semibold text-[#202020] font-sans">{item.outlet}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{item.language}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
                                    {formatDisplayDate(item.publishedAt)}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-sans">{item.topics[0] ?? formatSourceGroupLabel(item.sourceGroup)}</span>
                                  {item.paywalled && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-[#202020] font-sans">Paywalled</span>
                                    </>
                                  )}
                                  {(item.verificationStatus === 'unverified' || item.sourceGroup === 'social_unverified') && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-[#8d6e48] font-sans">Unverified</span>
                                    </>
                                  )}
                                </div>

                                <h2 className="mt-1.5 text-[16px] font-semibold text-[#202020] leading-snug tracking-[-0.01em]">
                                  {getDisplayTitle(item, zhTarget)}
                                </h2>

                                {item.language === 'ZH' && getDisplayTitle(item, zhTarget) !== item.titleOriginal && (
                                  <p className="mt-1 text-xs text-[#575757] truncate">
                                    <span className="font-mono text-[#2b9a66] font-medium">ZH→{zhTarget}</span>
                                    <span className="mx-1.5 text-[#bbbbbb]" aria-hidden="true">·</span>
                                    <span>{item.titleOriginal}</span>
                                  </p>
                                )}

                                {bulletMode ? (
                                  <ul className="mt-2 space-y-1 text-sm text-[#3a3a3a] leading-relaxed list-disc pl-4 max-w-[70ch]">
                                    {splitIntoBulletPoints(getDisplaySummary(item, zhTarget), 3).map((pt, idx) => (
                                      <li key={idx}>{pt}</li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className="mt-1.5 text-sm text-[#3a3a3a] leading-relaxed line-clamp-2 max-w-[70ch]">
                                    {getDisplaySummary(item, zhTarget)}
                                  </p>
                                )}

                                {(item.parliamentSitting || hasCluster) && (
                                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono font-medium">
                                    {item.parliamentSitting && (
                                      <span className="text-[#ea2804]">{item.parliamentSitting}</span>
                                    )}
                                    {hasCluster && (
                                      <span className="inline-flex items-center gap-1 text-[#2b9a66]">
                                        <Layers className="w-3 h-3" aria-hidden="true" />
                                        Multi-outlet coverage
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>

                              <span
                                className={`mt-0.5 shrink-0 ${saved ? 'text-[#2b9a66]' : 'text-[#bbbbbb]'}`}
                                aria-hidden="true"
                              >
                                {saved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
                              </span>
                            </button>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* Sticky Contextual Reader Column (Desktop) */}
            <aside className="hidden lg:block lg:col-span-5 xl:col-span-4">
              <div className="sticky top-20">
                <ArticleReader
                  item={selectedItem}
                  zhTarget={zhTarget}
                  relatedItems={relatedItems}
                  isBookmarked={selectedItem ? Boolean(findBookmark(selectedItem)) : false}
                  bookmarkNote={selectedBookmark?.note}
                  deepDive={deepDiveMap[selectedKey] ?? null}
                  isDeepDiving={deepDiveLoadingKey === selectedKey}
                  deepDiveError={deepDiveError?.key === selectedKey ? deepDiveError.message : null}
                  fullText={fullTextMap[selectedKey] ?? null}
                  isLoadingFullText={fullTextLoadingKey === selectedKey}
                  fullTextError={fullTextError?.key === selectedKey ? fullTextError.message : null}
                  onReadFullText={(it) => void handleReadFullText(it)}
                  onSelectRelated={handleSelectItem}
                  onToggleBookmark={(it) => void handleToggleBookmark(it)}
                  onSaveNote={(it, note) => void handleSaveNote(it, note)}
                  onRunDeepDive={(it) => void handleRunDeepDive(it)}
                />
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Global Black Footer */}
      <footer className="mt-16 bg-black text-[#fcfcfc]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-14 space-y-10">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 text-sm">
            <div className="space-y-2.5">
              <div className="text-xl font-bold tracking-[-0.03em]" style={{ fontFamily: 'var(--font-display)' }}>
                PantauMY
              </div>
              <p className="text-xs text-[#fcfcfc]/70 leading-relaxed max-w-xs">
                Neutral Malaysian civic news scrubber covering English, Bahasa Malaysia, translated Chinese dailies{HEADLINES_ONLY ? '.' : ', Parliament Hansard, and tagged social signals.'}
              </p>
            </div>
            <div className="space-y-2">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#fcfcfc]/55">Views</div>
              <ul className="space-y-1.5 text-sm text-[#fcfcfc]/85">
                {NAV_TABS.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab(t.id);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="hover:text-[#ff6a3d] transition-colors"
                    >
                      {t.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#fcfcfc]/55">Apps &amp; Storage</div>
              <p className="text-xs text-[#fcfcfc]/70 leading-relaxed">
                Installable PWA · Google Drive sync (<code className="font-mono text-[#fcfcfc]/90">pantaumy-local-db.json</code>) · OneDrive local DB · Windows (<code className="font-mono text-[#fcfcfc]/90">src-tauri/</code>) &amp; Android (<code className="font-mono text-[#fcfcfc]/90">android-capacitor/</code>).
              </p>
            </div>
          </div>
          <div className="pt-6 border-t border-white/15 flex flex-wrap items-center justify-between gap-3 text-xs text-[#fcfcfc]/60 font-mono">
            <span>PantauMY Civic Monitor</span>
            <VersionLine status={appUpdates.status} check={appUpdates.check} />
            <span>Paywalls respected · Social context tagged unverified</span>
          </div>
        </div>
      </footer>

      {/* Mobile Slide-Up Article Reader Sheet */}
      {mobileReaderOpen && selectedItem && (
        <ModalOverlay
          className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end bg-[#202020]/55 backdrop-blur-[2px]"
          label="Article reader"
          onClose={() => setMobileReaderOpen(false)}
        >
          <div className="w-full h-[88vh] max-h-[88vh] bg-[#f9f7f3] rounded-t-[16px] overflow-hidden flex flex-col min-h-0 pb-safe">
            <div className="pt-2.5 pb-1 flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-[#bbbbbb]" aria-hidden="true" />
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-2">
              <ArticleReader
                item={selectedItem}
                zhTarget={zhTarget}
                relatedItems={relatedItems}
                isBookmarked={Boolean(findBookmark(selectedItem))}
                bookmarkNote={selectedBookmark?.note}
                deepDive={deepDiveMap[selectedKey] ?? null}
                isDeepDiving={deepDiveLoadingKey === selectedKey}
                deepDiveError={deepDiveError?.key === selectedKey ? deepDiveError.message : null}
                fullText={fullTextMap[selectedKey] ?? null}
                isLoadingFullText={fullTextLoadingKey === selectedKey}
                fullTextError={fullTextError?.key === selectedKey ? fullTextError.message : null}
                onReadFullText={(it) => void handleReadFullText(it)}
                onSelectRelated={handleSelectItem}
                onToggleBookmark={(it) => void handleToggleBookmark(it)}
                onSaveNote={(it, note) => void handleSaveNote(it, note)}
                onRunDeepDive={(it) => void handleRunDeepDive(it)}
                onCloseMobile={() => setMobileReaderOpen(false)}
              />
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Scrub Configuration Sheet: mounted on open so it always starts from the current filters */}
      {scrubSheetOpen && <ScrubSheet
        onClose={() => setScrubSheetOpen(false)}
        isScrubbing={isScrubbing}
        initialQuery={lastScrubQuery}
        initialStart={windowStart}
        initialEnd={windowEnd}
        initialGroups={activeGroups}
        initialLanguages={activeLanguages}
        zhTarget={zhTarget}
        onZhTargetChange={handleZhTargetChange}
        channelStatuses={channelStatuses}
        onRunScrub={(params) => void runScrub(params)}
        onSaveWatchlist={(wl) => void handleCreateWatchlist(wl)}
      />}

      {/* Android / Mobile Fixed Bottom Thumb Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#f9f7f3]/95 backdrop-blur-md border-t border-[#202020]/12 grid ${
          HEADLINES_ONLY ? 'grid-cols-3' : 'grid-cols-4'
        } h-[calc(4rem+env(safe-area-inset-bottom,0px))] pb-safe`}
      >
        {NAV_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-[#ea2804]' : 'text-[#646464]'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">{tab.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-[#202020] text-[#fcfcfc] text-xs font-semibold whitespace-nowrap max-w-[92vw] truncate border border-white/10"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
