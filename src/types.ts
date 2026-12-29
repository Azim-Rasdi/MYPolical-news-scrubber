export type SourceGroup = 'en_bm_media' | 'chinese_media' | 'hansard_official' | 'social_unverified';
export type NewsLanguage = 'EN' | 'BM' | 'ZH';
export type TranslationTarget = 'EN' | 'BM';
export type VerificationStatus = 'verified_source' | 'unverified';
export type DatePreset = '24h' | '7d' | '30d' | '90d' | 'custom';
export type AppTab = 'feed' | 'timeline' | 'hansard' | 'saved';

export interface NewsItem {
  id: string;
  titleOriginal: string;
  titleEn: string;
  titleBm?: string;
  summary: string;
  summaryEn?: string;
  summaryBm?: string;
  outlet: string;
  sourceGroup: SourceGroup;
  language: NewsLanguage;
  publishedAt: string; // ISO string
  url: string;
  topics: string[];
  entities: string[];
  ingestionMethod: 'rss' | 'web_search';
  relatedGroupId?: string;
  parliamentSitting?: string;
  paywalled?: boolean;
  verificationStatus?: VerificationStatus;
  platform?: string;
}

export interface TimelineMilestone {
  id: string;
  date: string; // YYYY-MM-DD
  label: string;
  category: 'parliament' | 'policy' | 'election' | 'economy' | 'governance';
  itemCount: number;
  summary: string;
}

export interface ChannelStatus {
  name: string;
  method: 'rss' | 'web_search';
  sourceGroup: SourceGroup;
  language: NewsLanguage | 'MIXED';
  ok: boolean;
  count: number;
  error?: string;
}

export interface ScrubResponse {
  items: NewsItem[];
  milestones: TimelineMilestone[];
  channelStatuses: ChannelStatus[];
  scrapedAt: string;
  query: string;
  dateStart: string;
  dateEnd: string;
}

export interface DeepDiveAnalysis {
  headline: string;
  keyTakeaways: string[];
  stakeholders: Array<{ actor: string; position: string }>;
  policyContext: string;
  watchNext: string[];
  paywallNote?: string;
  openSources?: Array<{ title: string; outlet?: string; url: string }>;
  socialContext?: Array<{ platform: string; summary: string; url?: string }>;
  citations: Array<{ title: string; url: string }>;
}

export interface BookmarkRecord {
  id: string;
  ownerId: string;
  newsId: string;
  titleOriginal: string;
  titleEn: string;
  summary: string;
  outlet: string;
  sourceGroup: SourceGroup;
  language: NewsLanguage;
  publishedAt: string;
  url: string;
  topics: string[];
  note?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface WatchlistRecord {
  id: string;
  ownerId: string;
  name: string;
  query: string;
  sourceGroups: SourceGroup[];
  languages: NewsLanguage[];
  lastRunAt?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SnapshotRecord {
  id: string;
  ownerId: string;
  title: string;
  dateRangeStart: string;
  dateRangeEnd: string;
  itemCount: number;
  summaryMarkdown: string;
  createdAtMs: number;
}
