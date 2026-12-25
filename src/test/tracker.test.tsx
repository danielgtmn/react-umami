import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook } from '@testing-library/react';
import UmamiAnalytics, {
  useUmami,
  type BeforeSend,
  type UmamiAnalyticsProps,
} from '../index';

// Runs the real Umami tracker, so a wrong call signature shows up in the request.
const trackerSource = readFileSync(
  resolve(__dirname, 'fixtures/umami-tracker.js'),
  'utf8'
);
const WEBSITE_ID = '11111111-1111-4111-8111-111111111111';
const fetchMock = vi.fn();

const startTracker = () => {
  const script = document.querySelector('script[data-website-id]');
  Object.defineProperty(document, 'currentScript', {
    configurable: true,
    value: script,
  });
  new Function(trackerSource)();
  Reflect.deleteProperty(document, 'currentScript');
};

const setup = (scriptAttributes: Record<string, string> = {}) => {
  render(
    <UmamiAnalytics
      url="https://umami.test"
      websiteId={WEBSITE_ID}
      scriptAttributes={{ 'data-auto-track': 'false', ...scriptAttributes }}
    />
  );
  startTracker();
  return renderHook(() => useUmami()).result.current;
};

const sentRequests = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url,
    ...JSON.parse(init.body),
  }));

const sentUrl = () =>
  new URL(sentRequests()[0].payload.url, 'http://localhost');

describe('with the real Umami tracker', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.title = 'Current page';
    window.history.replaceState(null, '', '/current?ref=nav');
    (window as any).umami = undefined;
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sends custom pageviews with the website ID and tracker defaults', () => {
    setup().trackPageview({ url: '/custom', title: 'Custom' });

    expect(sentRequests()).toHaveLength(1);
    expect(sentRequests()[0]).toMatchObject({
      url: 'https://umami.test/api/send',
      type: 'event',
      payload: {
        website: WEBSITE_ID,
        hostname: 'localhost',
        url: '/custom',
        title: 'Custom',
      },
    });
    expect(sentRequests()[0].payload).not.toHaveProperty('name');
  });

  it('keeps the defaults for undefined values', () => {
    setup().trackPageview({ url: undefined, title: 'Custom' });

    expect(sentUrl().pathname).toBe('/current');
  });

  it('puts UTM parameters into the tracked URL', () => {
    setup().trackPageviewWithUTM({
      utm_source: 'news letter',
      utm_medium: 'email',
      utm_term: undefined,
    });

    expect(sentRequests()[0].payload.website).toBe(WEBSITE_ID);
    expect(sentUrl().pathname).toBe('/current');
    expect(Object.fromEntries(sentUrl().searchParams)).toEqual({
      ref: 'nav',
      utm_source: 'news letter',
      utm_medium: 'email',
    });
  });

  it('replaces existing UTM parameters and keeps the hash', () => {
    setup().trackPageviewWithUTM(
      { utm_source: 'new' },
      { url: '/landing?utm_source=old&a=1#section' }
    );

    expect(sentRequests()[0].payload.url).toBe(
      '/landing?utm_source=new&a=1#section'
    );
  });

  it('respects data-exclude-search', () => {
    setup({ 'data-exclude-search': 'true' }).trackPageviewWithUTM({
      utm_source: 'newsletter',
    });

    expect(sentUrl().search).toBe('?utm_source=newsletter');
  });

  it('adds fetched UTM parameters', async () => {
    await setup().trackPageviewAsync(
      'campaign-1',
      async () => ({ utm_source: 'backend' }),
      { title: 'Landing' }
    );

    expect(sentRequests()).toHaveLength(1);
    expect(sentRequests()[0].payload.title).toBe('Landing');
    expect(sentUrl().searchParams.get('utm_source')).toBe('backend');
    expect(sentUrl().searchParams.get('utm_id')).toBe('campaign-1');
  });

  it('tracks the pageview when fetching UTM parameters fails', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    await setup().trackPageviewAsync('campaign-1', async () => {
      throw new Error('Network error');
    });

    expect(consoleError).toHaveBeenCalledWith(
      '[Umami Analytics] Error fetching UTM data:',
      expect.any(Error)
    );
    expect(sentRequests()).toHaveLength(1);
    expect(sentUrl().searchParams.get('utm_id')).toBe('campaign-1');
    consoleError.mockRestore();
  });

  it('sends events and identify calls', () => {
    const { track, identify } = setup();
    track('signup', { plan: 'pro' });
    identify('user-1', { plan: 'pro' });

    expect(sentRequests()).toMatchObject([
      { type: 'event', payload: { name: 'signup', data: { plan: 'pro' } } },
      { type: 'identify', payload: { id: 'user-1', data: { plan: 'pro' } } },
    ]);
  });

  describe('calls made before the script has loaded', () => {
    const load = () => {
      startTracker();
      document
        .querySelector('script[data-website-id]')
        ?.dispatchEvent(new Event('load'));
    };
    const renderUnloaded = (attributes: Record<string, string> = {}) => {
      render(
        <UmamiAnalytics
          url="https://umami.test"
          websiteId={WEBSITE_ID}
          scriptAttributes={{ 'data-auto-track': 'false', ...attributes }}
        />
      );
      return renderHook(() => useUmami()).result.current;
    };

    it('sends them once, in order, after loading', () => {
      const { identify, track, trackPageview } = renderUnloaded();
      identify('user-1');
      track('early', { a: 1 });
      trackPageview();
      expect(sentRequests()).toHaveLength(0);

      load();
      track('late');

      expect(sentRequests()).toMatchObject([
        { type: 'identify', payload: { id: 'user-1' } },
        {
          type: 'event',
          payload: { website: WEBSITE_ID, name: 'early', data: { a: 1 } },
        },
        { type: 'event', payload: { website: WEBSITE_ID } },
        { type: 'event', payload: { name: 'late' } },
      ]);
      expect(sentRequests()).toHaveLength(4);
    });

    it('reports the page they were made on', () => {
      const { trackPageview } = renderUnloaded();
      trackPageview();
      window.history.pushState(null, '', '/next');
      document.title = 'Next page';
      load();

      expect(sentUrl().pathname + sentUrl().search).toBe('/current?ref=nav');
      expect(sentRequests()[0].payload.title).toBe('Current page');
    });

    it('respects data-exclude-search for the original page', () => {
      const { track } = renderUnloaded({ 'data-exclude-search': 'true' });
      track('early');
      window.history.pushState(null, '', '/next');
      load();

      expect(sentUrl().pathname + sentUrl().search).toBe('/current');
    });

    it('stops queueing after 100 calls', () => {
      const { track } = renderUnloaded();
      for (let i = 0; i < 150; i++) track(`event-${i}`);
      load();

      expect(sentRequests()).toHaveLength(100);
    });
  });

  describe('tracker settings', () => {
    const renderWith = (props: UmamiAnalyticsProps) => {
      const element = (extra: UmamiAnalyticsProps = {}) => (
        <UmamiAnalytics
          url="https://umami.test"
          websiteId={WEBSITE_ID}
          autoTrack={false}
          {...props}
          {...extra}
        />
      );
      const { rerender } = render(element());
      startTracker();
      return {
        ...renderHook(() => useUmami()).result.current,
        update: (extra: UmamiAnalyticsProps) => rerender(element(extra)),
      };
    };
    const flushPromises = () => new Promise(done => setTimeout(done));

    it('applies them to the requests', () => {
      const { trackPageview } = renderWith({
        hostUrl: 'https://collect.test/',
        tag: 'variant-a',
        excludeSearch: true,
        distinctId: 'user-1',
        fetchCredentials: 'include',
      });
      trackPageview();

      const [identify, pageview] = sentRequests();
      expect(identify).toMatchObject({
        url: 'https://collect.test/api/send',
        type: 'identify',
      });
      expect(pageview.payload).toMatchObject({
        tag: 'variant-a',
        id: 'user-1',
      });
      expect(new URL(pageview.payload.url).search).toBe('');
      expect(fetchMock.mock.calls[0][1].credentials).toBe('include');
    });

    it('only sets attributes for settings in use', () => {
      renderWith({ tag: undefined, errors: false });

      expect(
        document.querySelector('script')?.getAttributeNames().sort()
      ).toEqual([
        'data-auto-track',
        'data-errors',
        'data-website-id',
        'defer',
        'src',
      ]);
    });

    it('lets scriptAttributes win', () => {
      renderWith({
        tag: 'prop',
        scriptAttributes: { 'data-tag': 'attribute' },
      });

      expect(document.querySelector('script')?.dataset.tag).toBe('attribute');
    });

    it('changes and drops data with beforeSend', async () => {
      const beforeSend: BeforeSend = (type, payload) =>
        payload.name === 'secret' ? null : { ...payload, title: type };
      const { track } = renderWith({ beforeSend });
      track('secret');
      track('public');
      await flushPromises();

      expect(sentRequests()).toHaveLength(1);
      expect(sentRequests()[0].payload).toMatchObject({
        name: 'public',
        title: 'event',
      });
    });

    it('uses the latest beforeSend, also if it was added later', async () => {
      const { track, update } = renderWith({});
      update({ beforeSend: () => null });
      track('dropped');
      await flushPromises();
      expect(sentRequests()).toHaveLength(0);

      update({ beforeSend: (_type, payload) => payload });
      track('sent');
      await flushPromises();
      expect(sentRequests()).toHaveLength(1);

      update({ beforeSend: undefined });
      track('sent-too');
      await flushPromises();
      expect(sentRequests()).toHaveLength(2);
    });

    it('sends events with their own url and time', () => {
      const { track } = renderWith({});
      track(
        'imported',
        { a: 1 },
        { url: '/other', timestamp: new Date('2026-01-01T00:00:00.500Z') }
      );

      expect(sentRequests()[0].payload).toMatchObject({
        website: WEBSITE_ID,
        name: 'imported',
        data: { a: 1 },
        url: '/other',
        timestamp: 1767225600,
      });
    });

    it('reports errors', async () => {
      const { captureException } = renderWith({
        errors: true,
        release: '1.2.3',
      });
      captureException(new Error('Checkout failed'), {
        tags: { feature: 'checkout' },
      });
      await flushPromises();

      expect(sentRequests()[0]).toMatchObject({
        type: 'error',
        payload: {
          message: 'Checkout failed',
          release: '1.2.3',
          tags: { feature: 'checkout' },
        },
      });
    });

    it('ignores captureException on older Umami versions', () => {
      (window as any).umami = { track: vi.fn(), identify: vi.fn() };
      const { captureException } = renderHook(() => useUmami()).result.current;

      expect(() => captureException(new Error('x'))).not.toThrow();
    });
  });
});
