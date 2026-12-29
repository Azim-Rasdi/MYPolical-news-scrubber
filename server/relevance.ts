// Matched from the start of a word, so "minister" also covers "ministers" and "ministerial".
const WORD_STARTS = [
  'parliament', 'parlimen', 'dewan rakyat', 'dewan negara', 'dewan undangan', 'hansard',
  'minister', 'menteri', 'anwar', 'cabinet', 'kabinet', 'madani', 'government', 'kerajaan',
  'election', 'electoral', 'by-election', 'pilihan raya', 'vote', 'voting', 'undi', 'pengundi',
  'coalition', 'gabungan', 'pakatan', 'barisan', 'umno', 'perikatan', 'bersatu', 'warisan',
  'sabah', 'sarawak', 'penang', 'selangor', 'johor', 'kelantan', 'kedah',
  'mahkamah', 'attorney', 'policy', 'policies', 'subsid', 'budget', 'belanjawan', 'cukai',
  'governance', 'tadbir urus', 'reform', 'state assembl', 'sultan', 'istana',
];

const WHOLE_WORDS = [
  'bill', 'bills', 'ruu', 'pmx', 'prn', 'prk', 'pru', 'ge16', 'pkr', 'macc', 'sprm',
  'court', 'courts', 'dasar', 'tax', 'taxes', 'taxation', 'ron95', 'agong',
];

// Too short or ambiguous to match in lower case ("pas", "act", "ph", "gps").
const CASE_SENSITIVE = [
  'PH', 'BN', 'PN', 'PAS', 'Pas', 'DAP', 'GPS', 'GRS', 'AG', 'AGC', 'Act',
  'MP', 'MPs', 'YB', 'ADUN', 'Adun', 'DUN',
];

const CHINESE = [
  '国会', '首相', '安华', '内阁', '部长', '政府', '团结政府', '选举', '州选', '补选', '法案',
  '沙巴', '砂拉越', '反贪会', '巫统', '行动党', '公正党', '伊党', '国盟', '希盟', '国阵', '土团党',
  '津贴', '财政预算', '改革', '议员', '上议院', '下议院',
];

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// \b treats Chinese characters as non-word, so "DAP主席" still matches DAP.
const WORDS_RE = new RegExp(`\\b(?:(?:${WORD_STARTS.join('|')})|(?:${WHOLE_WORDS.join('|')})\\b)`, 'i');
const ACRONYMS_RE = new RegExp(`\\b(?:${CASE_SENSITIVE.join('|')})\\b`);
const CHINESE_RE = new RegExp(CHINESE.join('|'));

export function isPoliticallyRelevant(title: string, summary: string, query: string): boolean {
  const text = `${title} ${summary}`;
  const tokens = query.trim().split(/\s+/).filter((t) => t.length >= 2);
  const matchesQuery = tokens.some((t) => {
    const start = /^\w/.test(t) ? '\\b' : '';
    // Short words such as "PH" must match whole; longer ones may be the start of a word.
    const end = /^\w{2,3}$/.test(t) ? '\\b' : '';
    return new RegExp(`${start}${escapeRegex(t)}${end}`, 'i').test(text);
  });
  return matchesQuery || WORDS_RE.test(text) || ACRONYMS_RE.test(text) || CHINESE_RE.test(text);
}

const TOPICS: Array<[string, RegExp[]]> = [
  ['Parliament', [/\b(?:parliament|parlimen|dewan|hansard|bills?\b|ruu\b)|国会|下议院|上议院|法案/i]],
  ['Economy', [/\b(?:budget|belanjawan|subsid|ron95|tax(?:es|ation)?\b|cukai|econom|ekonomi|ringgit|trade|tariff)|津贴|预算|经济|税/i]],
  ['Elections', [/\b(?:election|electoral|pilihan raya|prn\b|prk\b|pru\b|ge16|by-election|spr\b|voter|undi|pengundi)|选举|州选|补选/i, /\bEC\b/]],
  ['Federal–State', [/\b(?:sabah|sarawak|gps\b|grs\b|ma63|borneo|states?\b)|沙巴|砂拉越/i, /\b(?:DUN|ADUN|Adun)\b/]],
  ['Governance', [/\b(?:macc\b|sprm\b|courts?\b|mahkamah|reform|governance|corrupt|rasuah|integrity)|反贪|改革|司法/i]],
  ['Foreign Affairs', [/\b(?:asean|china|foreign|diplom|trade|singapore|thailand)|外交|东盟/i, /\bUS\b/]],
];

export function extractTopicGuess(text: string): string[] {
  const topics = TOPICS.filter(([, patterns]) => patterns.some((p) => p.test(text))).map(([name]) => name);
  return topics.length > 0 ? topics.slice(0, 3) : ['Politics'];
}
