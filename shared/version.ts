export interface AppUpdate {
  version: string;
  /** The app file itself, for this kind of device. */
  downloadUrl: string;
}

/** "PantauMY_v0.4" -> [0, 4, 0]. Null when there is no version number in the text. */
function parts(text: string): [number, number, number] | null {
  const m = text.match(/(\d{1,3})(?:\.(\d{1,3}))?(?:\.(\d{1,3}))?/);
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}

export function toVersion(text: string): string | null {
  return parts(text)?.join('.') ?? null;
}

/** Orders versions as one number. Android also needs it, to tell an update from an older app. */
export function versionCode(text: string): number {
  const [major, minor, patch] = parts(text) ?? [0, 0, 0];
  return major * 1_000_000 + minor * 1_000 + patch;
}

/** Reads GitHub's answer about the latest release. Null when there is nothing newer to download yet. */
export function findUpdate(
  release: unknown,
  current: string,
  platform: 'android' | 'windows',
  downloadsFrom: string
): AppUpdate | null {
  const { tag_name: tag, assets } = (release ?? {}) as { tag_name?: unknown; assets?: unknown };
  const version = typeof tag === 'string' ? toVersion(tag) : null;
  if (!version || versionCode(version) <= versionCode(current) || !Array.isArray(assets)) return null;
  const ending = platform === 'android' ? '.apk' : '-setup.exe';
  // The files are attached some minutes after a release is published: say nothing until then.
  const url = assets
    .map((a: { browser_download_url?: unknown } | null) => a?.browser_download_url)
    .find((u): u is string => typeof u === 'string' && u.startsWith(downloadsFrom) && u.endsWith(ending));
  return url ? { version, downloadUrl: url } : null;
}
