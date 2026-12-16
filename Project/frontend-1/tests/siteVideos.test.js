// Page videos set in MADP (src/data/siteVideos.js): MADP's link wins for its page, everything else keeps the built-in video.
import { describe, expect, it } from 'vitest';
import { readSiteVideos, setSiteVideos, parseYouTubeLink } from '../src/data/siteVideos.js';
import { MFR_INTRO, PAGE_VIDEOS, videoFor, ytChannel, YT_CHANNEL } from '../src/data/videos.js';

const page = (rows) => ({ key: 'site-videos', body: [{ table: { head: ['Page', 'YouTube link'], rows } }] });

describe('site videos from MADP', () => {
  it('only takes real YouTube links', () => {
    expect(parseYouTubeLink('https://youtu.be/WtviSqm8rEE')).toEqual({ id: 'WtviSqm8rEE', start: 0 });
    expect(parseYouTubeLink('https://evil.com/watch?v=WtviSqm8rEE')).toBeNull();
    expect(parseYouTubeLink('javascript:alert(1)')).toBeNull();
  });

  it('keeps every built-in video when MADP has nothing', () => {
    setSiteVideos(null);
    for (const e of PAGE_VIDEOS) if (e.path !== '*') expect(videoFor(e.path)).toBe(e);
    expect(videoFor('/login')).toBe(PAGE_VIDEOS.find((e) => e.path === '*'));
    expect(videoFor('/').yt).toBe(MFR_INTRO);
    expect(ytChannel()).toBe(YT_CHANNEL);
  });

  it("uses MADP's link for its page only, and keeps a page's other videos", () => {
    setSiteVideos(readSiteVideos(page([
      ['/', 'https://www.youtube.com/watch?v=9WwyCMOozsQ'],
      ['/about-us', 'https://youtu.be/dYAhbVpQsXw'],
      ['*', 'https://youtu.be/euWdgxLd0pk'],
      ['/faq', 'not a link'],
      ['channel', 'https://www.youtube.com/@MyFrequentRewards'],
    ])));
    const home = videoFor('/');
    expect(home.yt).toBe('9WwyCMOozsQ');
    expect(videoFor('/')).toBe(home);
    const about = videoFor('/about-us/');
    expect(about.more[0]).toEqual({ yt: 'dYAhbVpQsXw', label: 'Featured' });
    expect(about.more).toHaveLength(5);
    expect(videoFor('/sign-up').yt).toBe('euWdgxLd0pk');
    expect(videoFor('/faq').yt).toBe(MFR_INTRO);
    setSiteVideos(null);
    expect(videoFor('/').yt).toBe(MFR_INTRO);
  });
});
