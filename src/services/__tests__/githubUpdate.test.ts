import { describe, expect, it, vi } from 'vitest';
import { checkLatestRelease, compareVersions, GITHUB_RELEASES_URL } from '../githubUpdate';

const release = {
  tag_name: 'v1.2.0',
  name: 'Bookera 1.2',
  body: 'Reader fixes',
  published_at: '2026-12-19T10:00:00Z',
  html_url: 'https://github.com/zalevskyvova/Bookera/releases/tag/v1.2.0',
};
const asset = (name: string) => ({ name, browser_download_url: 'https://example.com/' + name });
const respond = (assets: ReturnType<typeof asset>[] = [], status = 200) =>
  vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ ...release, assets }), { status }));

describe('compareVersions', () => {
  it.each([
    ['v1.0.1', '1.0.0', 1],
    ['1.2.0', '1.10.0', -1],
    ['1.0.0+build', 'v1.0.0', 0],
    ['1.0.0-rc.2', '1.0.0-rc.10', -1],
    ['1.0.0', '1.0.0-beta', 1],
    ['1.0.0-alpha', '1.0.0-alpha.1', -1],
  ] as const)('%s versus %s', (a, b, expected) => {
    expect(Math.sign(compareVersions(a, b))).toBe(expected);
  });
});

describe('checkLatestRelease', () => {
  it('requests the latest release and prefers the Bookera APK', async () => {
    const apk = asset('Bookera-debug.apk');
    const request = respond([asset('other.apk'), asset('Bookera.zip'), apk]);
    expect(await checkLatestRelease('1.0.0', request)).toEqual({
      currentVersion: '1.0.0', latestVersion: '1.2.0', hasUpdate: true,
      releaseName: release.name, releaseNotes: release.body, publishedAt: release.published_at,
      releasePageUrl: release.html_url, apkDownloadUrl: apk.browser_download_url,
    });
    expect(request).toHaveBeenCalledWith(
      'https://api.github.com/repos/zalevskyvova/Bookera/releases/latest',
      expect.objectContaining({ method: 'GET', headers: { Accept: 'application/vnd.github+json' } }),
    );
  });

  it('falls back to the first APK', async () => {
    const apk = asset('app.APK');
    const result = await checkLatestRelease('1.0.0', respond([apk, asset('second.apk')]));
    expect(result.apkDownloadUrl).toBe(apk.browser_download_url);
  });

  it.each(['1.2.0', '1.10.0'])('does not update %s', async current => {
    expect(await checkLatestRelease(current, respond())).toMatchObject({ hasUpdate: false, apkDownloadUrl: null });
  });

  it('handles a repository without releases', async () => {
    expect(await checkLatestRelease('1.0.0', respond([], 404))).toMatchObject({
      hasUpdate: false, apkDownloadUrl: null, releasePageUrl: GITHUB_RELEASES_URL,
    });
  });

  it.each([[403, 'rate_limit'], [429, 'rate_limit'], [500, 'http_error']] as const)(
    'classifies HTTP %i', async (status, code) => {
      await expect(checkLatestRelease('1.0.0', respond([], status))).rejects.toMatchObject({ code });
    },
  );

  it('reports network failures', async () => {
    const request = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(checkLatestRelease('1.0.0', request)).rejects.toMatchObject({ code: 'offline' });
  });

  it('aborts after ten seconds', async () => {
    vi.useFakeTimers();
    try {
      const result = checkLatestRelease('1.0.0', (_, init) => new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }));
      vi.advanceTimersByTime(10_000);
      await expect(result).rejects.toMatchObject({ code: 'offline' });
    } finally {
      vi.useRealTimers();
    }
  });
});
