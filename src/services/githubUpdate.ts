export const GITHUB_REPO = 'zalevskyvova/Bookera';
export const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;

export interface ReleaseCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  releaseNotes: string;
  publishedAt: string;
  apkDownloadUrl: string | null;
  releasePageUrl: string;
}

export class ReleaseCheckError extends Error {
  constructor(public readonly code: 'offline' | 'rate_limit' | 'not_found' | 'http_error', message: string) {
    super(message);
    this.name = 'ReleaseCheckError';
  }
}

function parseVersion(version: string) {
  const [core, pre] = version.trim().replace(/^v/i, '').split('+')[0].split(/-(.*)/);
  return { core: core.split('.'), pre: pre?.split('.') };
}

function comparePart(a: string, b: string): number {
  if (a === b) return 0;
  const numericA = /^\d+$/.test(a);
  const numericB = /^\d+$/.test(b);
  if (numericA !== numericB) return numericA ? -1 : 1;
  if (numericA && a.length !== b.length) return a.length > b.length ? 1 : -1;
  return a > b ? 1 : -1;
}

export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    const diff = comparePart(left.core[i] ?? '0', right.core[i] ?? '0');
    if (diff) return diff;
  }
  if (!left.pre || !right.pre) return Number(!!right.pre) - Number(!!left.pre);
  for (let i = 0; i < Math.min(left.pre.length, right.pre.length); i++) {
    const diff = comparePart(left.pre[i], right.pre[i]);
    if (diff) return diff;
  }
  return Math.sign(left.pre.length - right.pre.length);
}

interface Release {
  tag_name: string;
  name?: string | null;
  body?: string | null;
  published_at?: string;
  html_url?: string;
  assets?: { name: string; browser_download_url: string }[];
}

export async function checkLatestRelease(
  currentVersion: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ReleaseCheckResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchImpl(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (response.status === 404) {
      return {
        hasUpdate: false, currentVersion, latestVersion: currentVersion,
        releaseName: '', releaseNotes: '', publishedAt: '',
        apkDownloadUrl: null, releasePageUrl: GITHUB_RELEASES_URL,
      };
    }
    if (!response.ok) {
      const limited = response.status === 403 || response.status === 429;
      throw new ReleaseCheckError(limited ? 'rate_limit' : 'http_error', `GitHub HTTP ${response.status}`);
    }
    const release: Release = await response.json();
    if (!release?.tag_name) throw new ReleaseCheckError('not_found', 'Missing release tag');
    const latestVersion = release.tag_name.replace(/^v/i, '');
    const apks = release.assets?.filter(asset => /\.apk$/i.test(asset.name) && asset.browser_download_url) ?? [];
    const apk = apks.find(asset => /^Bookera/i.test(asset.name)) ?? apks[0];
    return {
      hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
      currentVersion,
      latestVersion,
      releaseName: release.name || release.tag_name,
      releaseNotes: release.body ?? '',
      publishedAt: release.published_at ?? '',
      apkDownloadUrl: apk?.browser_download_url ?? null,
      releasePageUrl: release.html_url || GITHUB_RELEASES_URL,
    };
  } catch (error) {
    if (error instanceof ReleaseCheckError) throw error;
    if (error instanceof SyntaxError) throw new ReleaseCheckError('http_error', 'Invalid GitHub response');
    throw new ReleaseCheckError('offline', controller.signal.aborted ? 'Request timed out' : 'GitHub unreachable');
  } finally {
    clearTimeout(timeout);
  }
}

export function openDownloadUrl(url: string): void {
  try {
    if (window.open(url, '_system')) return;
  } catch {
    // Some WebViews block window.open.
  }
  window.location.href = url;
}
