import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BookmarkRecord,
  NewsItem,
  NewsLanguage,
  SnapshotRecord,
  SourceGroup,
  WatchlistRecord,
} from '../types';
import type { PortableDatabase } from './driveSync';
import { sanitizeHttpUrl } from './exports';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
for (const scope of SCOPES) {
  googleProvider.addScope(scope);
}

// Keep Google OAuth access token strictly in memory (never localStorage/sessionStorage).
let cachedDriveToken: string | null = null;
let isSigningIn = false;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  // The path holds the user's id, so log only the collection.
  const collectionName = path?.split('/')[2] ?? 'unknown';
  console.error(`Firestore ${operationType} failed (${collectionName}):`, error);
  throw new Error('Unable to reach your cloud archive. Please try again.');
}

export function subscribeToAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      cachedDriveToken = null;
    }
    cb(user);
  });
}

export async function signInWithGoogle(): Promise<User> {
  isSigningIn = true;
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
    if (oauthCred?.accessToken) {
      cachedDriveToken = oauthCred.accessToken;
    }
    return cred.user;
  } finally {
    isSigningIn = false;
  }
}

export function getDriveAccessToken(): string | null {
  return cachedDriveToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveToken = null;
}

export async function signOutUser(): Promise<void> {
  cachedDriveToken = null;
  await signOut(auth);
}

function toMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function safeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `id_${Date.now()}`;
}

export async function fetchUserBookmarks(uid: string): Promise<BookmarkRecord[]> {
  const colPath = `users/${uid}/bookmarks`;
  try {
    const q = query(collection(db, colPath), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          newsId: String(data.newsId ?? d.id),
          titleOriginal: String(data.titleOriginal ?? ''),
          titleEn: String(data.titleEn ?? ''),
          summary: String(data.summary ?? ''),
          outlet: String(data.outlet ?? ''),
          sourceGroup: (data.sourceGroup ?? 'en_bm_media') as SourceGroup,
          language: (data.language ?? 'EN') as NewsLanguage,
          publishedAt: String(data.publishedAt ?? ''),
          url: String(data.url ?? ''),
          topics: Array.isArray(data.topics) ? data.topics.map(String).slice(0, 8) : [],
          note: typeof data.note === 'string' ? data.note : undefined,
          createdAtMs: toMs(data.createdAt),
          updatedAtMs: toMs(data.updatedAt),
        } satisfies BookmarkRecord;
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveUserBookmark(uid: string, item: NewsItem, note?: string): Promise<BookmarkRecord> {
  const docId = safeId(item.id);
  const path = `users/${uid}/bookmarks/${docId}`;
  const validUrl = sanitizeHttpUrl(item.url);
  if (!validUrl) {
    throw new Error('Bookmark must contain a valid http(s) URL.');
  }
  const payload: Record<string, unknown> = {
    ownerId: uid,
    newsId: docId,
    titleOriginal: item.titleOriginal.slice(0, 400),
    titleEn: item.titleEn.slice(0, 400),
    summary: item.summary.slice(0, 1200),
    outlet: item.outlet.slice(0, 100),
    sourceGroup: item.sourceGroup,
    language: item.language,
    publishedAt: item.publishedAt.slice(0, 64),
    url: validUrl,
    topics: item.topics.slice(0, 8),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (note !== undefined && note.trim()) {
    payload.note = note.trim().slice(0, 1000);
  }
  try {
    await setDoc(doc(db, 'users', uid, 'bookmarks', docId), payload);
    const now = Date.now();
    return {
      id: docId,
      ownerId: uid,
      newsId: docId,
      titleOriginal: String(payload.titleOriginal),
      titleEn: String(payload.titleEn),
      summary: String(payload.summary),
      outlet: String(payload.outlet),
      sourceGroup: item.sourceGroup,
      language: item.language,
      publishedAt: String(payload.publishedAt),
      url: String(payload.url),
      topics: payload.topics as string[],
      note: typeof payload.note === 'string' ? payload.note : undefined,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserBookmarkNote(uid: string, bookmarkId: string, note: string): Promise<void> {
  const path = `users/${uid}/bookmarks/${bookmarkId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'bookmarks', bookmarkId), {
      note: note.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeUserBookmark(uid: string, bookmarkId: string): Promise<void> {
  const path = `users/${uid}/bookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserWatchlists(uid: string): Promise<WatchlistRecord[]> {
  const colPath = `users/${uid}/watchlists`;
  try {
    const q = query(collection(db, colPath), where('ownerId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          name: String(data.name ?? ''),
          query: String(data.query ?? ''),
          sourceGroups: Array.isArray(data.sourceGroups) ? (data.sourceGroups as SourceGroup[]).slice(0, 4) : ['en_bm_media'],
          languages: Array.isArray(data.languages) ? (data.languages as NewsLanguage[]).slice(0, 3) : ['EN'],
          lastRunAt: typeof data.lastRunAt === 'string' ? data.lastRunAt : undefined,
          createdAtMs: toMs(data.createdAt),
          updatedAtMs: toMs(data.updatedAt),
        } satisfies WatchlistRecord;
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveUserWatchlist(
  uid: string,
  input: { id?: string; name: string; query: string; sourceGroups: SourceGroup[]; languages: NewsLanguage[] }
): Promise<WatchlistRecord> {
  const docId = safeId(input.id ?? `wl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const path = `users/${uid}/watchlists/${docId}`;
  const groups = (input.sourceGroups.length ? input.sourceGroups : ['en_bm_media']).slice(0, 4) as SourceGroup[];
  const langs = (input.languages.length ? input.languages : ['EN']).slice(0, 3) as NewsLanguage[];
  try {
    await setDoc(doc(db, 'users', uid, 'watchlists', docId), {
      ownerId: uid,
      name: input.name.trim().slice(0, 80),
      query: input.query.trim().slice(0, 200),
      sourceGroups: groups,
      languages: langs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = Date.now();
    return {
      id: docId,
      ownerId: uid,
      name: input.name.trim().slice(0, 80),
      query: input.query.trim().slice(0, 200),
      sourceGroups: groups,
      languages: langs,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function touchWatchlistRun(uid: string, watchlistId: string): Promise<string> {
  const path = `users/${uid}/watchlists/${watchlistId}`;
  const stamp = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'users', uid, 'watchlists', watchlistId), {
      lastRunAt: stamp,
      updatedAt: serverTimestamp(),
    });
    return stamp;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeUserWatchlist(uid: string, watchlistId: string): Promise<void> {
  const path = `users/${uid}/watchlists/${watchlistId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'watchlists', watchlistId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserSnapshots(uid: string): Promise<SnapshotRecord[]> {
  const colPath = `users/${uid}/snapshots`;
  try {
    const q = query(collection(db, colPath), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          title: String(data.title ?? ''),
          dateRangeStart: String(data.dateRangeStart ?? ''),
          dateRangeEnd: String(data.dateRangeEnd ?? ''),
          itemCount: typeof data.itemCount === 'number' ? data.itemCount : 0,
          summaryMarkdown: String(data.summaryMarkdown ?? ''),
          createdAtMs: toMs(data.createdAt),
        } satisfies SnapshotRecord;
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveUserSnapshot(
  uid: string,
  input: { id?: string; title: string; dateRangeStart: string; dateRangeEnd: string; itemCount: number; summaryMarkdown: string }
): Promise<SnapshotRecord> {
  const docId = safeId(input.id ?? `sn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const path = `users/${uid}/snapshots/${docId}`;
  const md = input.summaryMarkdown.slice(0, 12000);
  try {
    await setDoc(doc(db, 'users', uid, 'snapshots', docId), {
      ownerId: uid,
      title: input.title.trim().slice(0, 120),
      dateRangeStart: input.dateRangeStart.slice(0, 32),
      dateRangeEnd: input.dateRangeEnd.slice(0, 32),
      itemCount: Math.min(Math.max(0, Math.round(input.itemCount)), 500),
      summaryMarkdown: md,
      createdAt: serverTimestamp(),
    });
    return {
      id: docId,
      ownerId: uid,
      title: input.title.trim().slice(0, 120),
      dateRangeStart: input.dateRangeStart.slice(0, 32),
      dateRangeEnd: input.dateRangeEnd.slice(0, 32),
      itemCount: Math.min(Math.max(0, Math.round(input.itemCount)), 500),
      summaryMarkdown: md,
      createdAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeUserSnapshot(uid: string, snapshotId: string): Promise<void> {
  const path = `users/${uid}/snapshots/${snapshotId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'snapshots', snapshotId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface ImportedRecords {
  bookmarks: BookmarkRecord[];
  watchlists: WatchlistRecord[];
  snapshots: SnapshotRecord[];
  failed: number;
}

/** Adds records from a database file that the cloud archive does not have yet. Never overwrites or deletes. */
export async function importUserRecords(uid: string, data: PortableDatabase): Promise<ImportedRecords> {
  const missing = async <T extends { id: string }>(name: string, records: T[]): Promise<T[]> => {
    try {
      const existing = new Set((await getDocs(collection(db, 'users', uid, name))).docs.map((d) => d.id));
      return records.filter((r) => {
        const id = safeId(r.id);
        if (existing.has(id)) return false;
        existing.add(id); // skip duplicates inside the file too
        return true;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `users/${uid}/${name}`);
    }
  };

  const [bookmarks, watchlists, snapshots] = await Promise.all([
    missing('bookmarks', data.bookmarks.map((b) => ({ ...b, id: b.newsId }))),
    missing('watchlists', data.watchlists),
    missing('snapshots', data.snapshots),
  ]);

  let failed = 0;
  const settle = async <T>(saves: Array<Promise<T>>): Promise<T[]> =>
    (await Promise.allSettled(saves)).flatMap((r) => {
      if (r.status === 'fulfilled') return [r.value];
      failed += 1;
      return [];
    });

  const saved = {
    bookmarks: await settle(
      bookmarks.map((b) =>
        saveUserBookmark(
          uid,
          {
            ...b,
            titleOriginal: b.titleOriginal || b.titleEn,
            titleEn: b.titleEn || b.titleOriginal,
            outlet: b.outlet || 'Source',
            entities: [],
            ingestionMethod: 'rss',
          },
          b.note
        )
      )
    ),
    watchlists: await settle(watchlists.map((w) => saveUserWatchlist(uid, w))),
    snapshots: await settle(snapshots.map((s) => saveUserSnapshot(uid, s))),
  };
  return { ...saved, failed };
}
