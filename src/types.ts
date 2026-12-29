export type SourceGroup = 'en_bm_media' | 'chinese_media' | 'hansard_official' | 'social_unverified';
export type NewsLanguage = 'EN' | 'BM' | 'ZH';
export type TranslationTarget = 'EN' | 'BM';
export type VerificationStatus = 'verified_source' | 'unverified';
export type DatePreset = '24h' | '7d' | '30d' | '90d' | 'custom';
export type AppTab = 'feed' | 'hansard' | 'parliament' | 'saved';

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

export type ParliamentBloc = 'government' | 'confidence_supply' | 'opposition' | 'vacant';

export interface ParliamentPartySeat {
  id: string;
  shortName: string;
  fullName: string;
  coalition: string;
  bloc: ParliamentBloc;
  seats: number;
  color: string;
  region: string;
  leader: string;
  supportNote: string;
  searchTerm: string;
}

export interface ParliamentIndependentMp {
  name: string;
  constituency: string;
  status: string;
}

export interface ParliamentVacantSeat {
  code: string;
  constituency: string;
  formerMp: string;
  vacatedDate: string;
  note: string;
}

export interface ParliamentShiftEvent {
  date: string;
  title: string;
  summary: string;
  source: string;
}

export interface ParliamentSnapshot {
  parliamentTerm: string;
  asOfDate: string;
  totalSeats: number;
  filledSeats: number;
  vacantSeats: number;
  simpleMajorityFilled: number;
  simpleMajorityFull: number;
  twoThirdsMajority: number;
  governmentTotal: number;
  confidenceAndSupplyTotal: number;
  oppositionTotal: number;
  publiclyCitedFloorCount: number;
  reconciliationNote: string;
  coalitions: ParliamentPartySeat[];
  formerBersatuIndependents: ParliamentIndependentMp[];
  vacantList: ParliamentVacantSeat[];
  recentShifts: ParliamentShiftEvent[];
  sources: Array<{ label: string; url: string }>;
}

export interface ParliamentLiveCheck {
  checkedAt: string;
  summary: string;
  reportedCounts: {
    government?: number;
    confidenceAndSupply?: number;
    opposition?: number;
    vacant?: number;
  };
  latestDevelopments: Array<{ date: string; note: string }>;
  citations: Array<{ title: string; url: string }>;
}

export interface FeedDigestResponse {
  generatedAt: string;
  language: TranslationTarget;
  headline: string;
  bullets: Array<{
    text: string;
    outlet: string;
    url?: string;
    unverified?: boolean;
  }>;
  note?: string;
  mode: 'ai' | 'extractive';
}

export interface ArticleFullTextResponse {
  url: string;
  title?: string;
  outlet?: string;
  language: NewsLanguage;
  translatedTo?: TranslationTarget;
  paywalled: boolean;
  paywallMessage?: string;
  paragraphs: string[];
  originalParagraphs?: string[];
  wordCount: number;
  fetchedAt: string;
}



