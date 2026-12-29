import type {
  BookmarkRecord,
  NewsLanguage,
  SnapshotRecord,
  SourceGroup,
  WatchlistRecord,
} from '../types';
import { sanitizeHttpUrl } from './exports';

const VALID_SOURCE_GROUPS = new Set<SourceGroup>([
  'en_bm_media',
  'chinese_media',
  'hansard_official',
  'social_unverified',
]);
const VALID_LANGUAGES = new Set<NewsLanguage>(['EN', 'BM', 'ZH']);
const DRIVE_FILE_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;

function assertValidDriveFileId(fileId: string): string {
  if (!DRIVE_FILE_ID_RE.test(fileId)) {
    throw new Error('Invalid Google Drive file identifier.');
  }
  return encodeURIComponent(fileId);
}

export const PORTABLE_DB_FILENAME = 'pantaumy-local-db.json';

export interface PortableDatabase {
  schemaVersion: 1;
  app: 'PantauMY';
  updatedAt: string;
  bookmarks: BookmarkRecord[];
  watchlists: WatchlistRecord[];
  snapshots: SnapshotRecord[];
}

export interface DriveDbMeta {
  fileId: string;
  name: string;
  modifiedTime?: string;
}

export function serializeLocalDatabase(data: {
  bookmarks: BookmarkRecord[];
  watchlists: WatchlistRecord[];
  snapshots: SnapshotRecord[];
}): PortableDatabase {
  return {
    schemaVersion: 1,
    app: 'PantauMY',
    updatedAt: new Date().toISOString(),
    bookmarks: data.bookmarks,
    watchlists: data.watchlists,
    snapshots: data.snapshots,
  };
}

export function parseLocalDatabase(raw: string): PortableDatabase {
  const parsed = JSON.parse(raw) as Partial<PortableDatabase>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid PantauMY database file.');
  }

  const bookmarks: BookmarkRecord[] = Array.isArray(parsed.bookmarks)
    ? parsed.bookmarks
        .slice(0, 200)
        .filter((b): b is BookmarkRecord => Boolean(b && typeof b === 'object' && typeof b.newsId === 'string'))
        .map((b) => ({
          id: String(b.id || b.newsId).slice(0, 128),
          ownerId: typeof b.ownerId === 'string' ? b.ownerId.slice(0, 128) : 'local',
          newsId: String(b.newsId).slice(0, 128),
          titleOriginal: typeof b.titleOriginal === 'string' ? b.titleOriginal.slice(0, 400) : '',
          titleEn: typeof b.titleEn === 'string' ? b.titleEn.slice(0, 400) : '',
          summary: typeof b.summary === 'string' ? b.summary.slice(0, 1200) : '',
          outlet: typeof b.outlet === 'string' ? b.outlet.slice(0, 100) : '',
          sourceGroup: VALID_SOURCE_GROUPS.has(b.sourceGroup) ? b.sourceGroup : 'en_bm_media',
          language: VALID_LANGUAGES.has(b.language) ? b.language : 'EN',
          publishedAt: typeof b.publishedAt === 'string' ? b.publishedAt.slice(0, 64) : new Date().toISOString(),
          url: sanitizeHttpUrl(b.url),
          topics: Array.isArray(b.topics) ? b.topics.filter((t): t is string => typeof t === 'string').slice(0, 8) : [],
          note: typeof b.note === 'string' ? b.note.slice(0, 1000) : undefined,
          createdAtMs: typeof b.createdAtMs === 'number' && Number.isFinite(b.createdAtMs) ? b.createdAtMs : Date.now(),
          updatedAtMs: typeof b.updatedAtMs === 'number' && Number.isFinite(b.updatedAtMs) ? b.updatedAtMs : Date.now(),
        }))
        .filter((b) => Boolean(b.titleOriginal || b.titleEn))
    : [];

  const watchlists: WatchlistRecord[] = Array.isArray(parsed.watchlists)
    ? parsed.watchlists
        .slice(0, 100)
        .filter((w): w is WatchlistRecord => Boolean(w && typeof w === 'object' && typeof w.name === 'string'))
        .map((w) => ({
          id: String(w.id || `wl_${Date.now()}`).slice(0, 128),
          ownerId: typeof w.ownerId === 'string' ? w.ownerId.slice(0, 128) : 'local',
          name: w.name.slice(0, 80),
          query: typeof w.query === 'string' ? w.query.slice(0, 200) : '',
          sourceGroups: Array.isArray(w.sourceGroups)
            ? w.sourceGroups.filter((g): g is SourceGroup => VALID_SOURCE_GROUPS.has(g)).slice(0, 4)
            : (['en_bm_media'] as SourceGroup[]),
          languages: Array.isArray(w.languages)
            ? w.languages.filter((l): l is NewsLanguage => VALID_LANGUAGES.has(l)).slice(0, 3)
            : (['EN'] as NewsLanguage[]),
          lastRunAt: typeof w.lastRunAt === 'string' ? w.lastRunAt.slice(0, 64) : undefined,
          createdAtMs: typeof w.createdAtMs === 'number' && Number.isFinite(w.createdAtMs) ? w.createdAtMs : Date.now(),
          updatedAtMs: typeof w.updatedAtMs === 'number' && Number.isFinite(w.updatedAtMs) ? w.updatedAtMs : Date.now(),
        }))
        .filter((w) => w.sourceGroups.length > 0 && w.languages.length > 0)
    : [];

  const snapshots: SnapshotRecord[] = Array.isArray(parsed.snapshots)
    ? parsed.snapshots
        .slice(0, 100)
        .filter((s): s is SnapshotRecord => Boolean(s && typeof s === 'object' && typeof s.title === 'string'))
        .map((s) => ({
          id: String(s.id || `sn_${Date.now()}`).slice(0, 128),
          ownerId: typeof s.ownerId === 'string' ? s.ownerId.slice(0, 128) : 'local',
          title: s.title.slice(0, 120),
          dateRangeStart: typeof s.dateRangeStart === 'string' ? s.dateRangeStart.slice(0, 32) : '',
          dateRangeEnd: typeof s.dateRangeEnd === 'string' ? s.dateRangeEnd.slice(0, 32) : '',
          itemCount: typeof s.itemCount === 'number' && Number.isFinite(s.itemCount) ? Math.min(Math.max(0, Math.round(s.itemCount)), 500) : 0,
          summaryMarkdown: typeof s.summaryMarkdown === 'string' ? s.summaryMarkdown.slice(0, 12000) : '',
          createdAtMs: typeof s.createdAtMs === 'number' && Number.isFinite(s.createdAtMs) ? s.createdAtMs : Date.now(),
        }))
    : [];

  return {
    schemaVersion: 1,
    app: 'PantauMY',
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    bookmarks,
    watchlists,
    snapshots,
  };
}

export async function findDriveDatabaseFile(accessToken: string): Promise<DriveDbMeta | null> {
  const q = encodeURIComponent(`name = '${PORTABLE_DB_FILENAME}' and trashed = false`);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (res.status === 401) {
    throw new Error('DRIVE_UNAUTHORIZED');
  }
  if (!res.ok) {
    throw new Error(`Google Drive lookup failed (${res.status}).`);
  }
  const json = (await res.json()) as { files?: Array<{ id: string; name: string; modifiedTime?: string }> };
  const first = json.files?.[0];
  if (!first?.id) return null;
  return {
    fileId: first.id,
    name: first.name,
    modifiedTime: first.modifiedTime,
  };
}

export async function writeDriveDatabaseFile(
  accessToken: string,
  payload: PortableDatabase,
  existingFileId?: string | null
): Promise<DriveDbMeta> {
  const boundary = `pantaumy_${crypto.randomUUID().replace(/-/g, '')}`;
  const metadata = {
    name: PORTABLE_DB_FILENAME,
    mimeType: 'application/json',
  };
  const content = JSON.stringify(payload, null, 2);

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${assertValidDriveFileId(existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime`;

  const res = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (res.status === 401) {
    throw new Error('DRIVE_UNAUTHORIZED');
  }
  if (!res.ok) {
    throw new Error(`Failed to save database to Google Drive (${res.status}).`);
  }
  const saved = (await res.json()) as { id: string; name: string; modifiedTime?: string };
  return {
    fileId: saved.id,
    name: saved.name,
    modifiedTime: saved.modifiedTime,
  };
}

export async function readDriveDatabaseFile(
  accessToken: string,
  fileId: string
): Promise<PortableDatabase> {
  const safeId = assertValidDriveFileId(fileId);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${safeId}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    throw new Error('DRIVE_UNAUTHORIZED');
  }
  if (!res.ok) {
    throw new Error(`Failed to load database from Google Drive (${res.status}).`);
  }
  const text = await res.text();
  return parseLocalDatabase(text);
}
