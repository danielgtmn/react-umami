'use client';

import * as React from 'react';
import { useEffect, useRef, useCallback, useMemo } from 'react';

export interface UmamiAnalyticsProps {
  /**
   * The URL of your Umami instance
   */
  url?: string;

  /**
   * Your website tracking ID
   */
  websiteId?: string;

  /**
   * Enable debug logging
   * @default false
   */
  debug?: boolean;

  /**
   * Enable lazy loading of analytics script
   * @default false
   */
  lazyLoad?: boolean;

  /**
   * Only load analytics in production
   * @default true
   */
  onlyInProduction?: boolean;

  /**
   * Custom domains for the analytics script
   */
  domains?: string[];

  /**
   * Additional script attributes
   */
  scriptAttributes?: Record<string, string>;
}

export interface UmamiConfig {
  url: string;
  websiteId: string;
  debug: boolean;
  lazyLoad: boolean;
  onlyInProduction: boolean;
  domains?: string[];
  scriptAttributes?: Record<string, string>;
}

const getEnvVar = (key: string, defaultValue: string = ''): string => {
  if (typeof process !== 'undefined' && process.env) {
    return process.env[key] || defaultValue;
  }
  return defaultValue;
};

const createUmamiConfig = (props: UmamiAnalyticsProps): UmamiConfig => {
  const envUrl = getEnvVar('UMAMI_URL');
  const envId = getEnvVar('UMAMI_ID');
  const envDebug = getEnvVar('UMAMI_DEBUG', 'false');
  const envLazyLoad = getEnvVar('UMAMI_LAZY_LOAD', 'false');

  return {
    url: props.url || envUrl,
    websiteId: props.websiteId || envId,
    debug: props.debug ?? envDebug === 'true',
    lazyLoad: props.lazyLoad ?? envLazyLoad === 'true',
    onlyInProduction: props.onlyInProduction ?? true,
    domains: props.domains,
    scriptAttributes: props.scriptAttributes,
  };
};

interface UmamiTracker {
  track: {
    (): void;
    (eventName: string, eventData?: Record<string, any>): void;
    (buildPayload: (defaults: TrackerPayload) => TrackerPayload): void;
  };
  identify: {
    (id: string, data?: Record<string, any>): void;
    (data: Record<string, any>): void;
  };
}

type TrackerPayload = Record<string, any>;

interface Page {
  href: string;
  title: string;
}

// `queuedOn` is the page the call was made on, if it had to wait for the script
type TrackerCall = (tracker: UmamiTracker, queuedOn?: Page) => void;

const MAX_QUEUED_CALLS = 100;
const queuedCalls: { call: TrackerCall; page: Page }[] = [];

const getTracker = (): UmamiTracker | undefined =>
  (window as unknown as { umami?: UmamiTracker }).umami;

const flushQueuedCalls = () => {
  const tracker = getTracker();
  if (!tracker) return;
  queuedCalls.splice(0).forEach(({ call, page }) => call(tracker, page));
};

// Runs the call now, or as soon as the Umami script has loaded
const withTracker = (call: TrackerCall) => {
  if (typeof window === 'undefined') return;

  const tracker = getTracker();
  if (tracker) {
    flushQueuedCalls();
    call(tracker);
  } else if (queuedCalls.length < MAX_QUEUED_CALLS) {
    queuedCalls.push({
      call,
      page: { href: window.location.href, title: document.title },
    });
  }
};

// If the user has navigated since the call was queued, report the original page
const restorePage = (defaults: TrackerPayload, page?: Page): TrackerPayload => {
  if (!page || page.href === window.location.href) return defaults;

  const script = document.querySelector('script[data-website-id]');
  const url = new URL(page.href);
  if (script?.getAttribute('data-exclude-search') === 'true') url.search = '';
  if (script?.getAttribute('data-exclude-hash') === 'true') url.hash = '';

  return { ...defaults, url: url.toString(), title: page.title };
};

const isDevelopment = (): boolean => {
  try {
    // Must stay a literal expression, bundlers replace it at build time
    return process.env.NODE_ENV === 'development';
  } catch {
    // No bundler and no `process` in the browser
    return false;
  }
};

const LAZY_LOAD_EVENTS = [
  'mousemove',
  'scroll',
  'click',
  'keydown',
  'pointerdown',
  'touchstart',
];

const UmamiAnalytics: React.FC<UmamiAnalyticsProps> = React.memo(props => {
  const isLoadedRef = useRef(false);
  const config = createUmamiConfig(props);

  const debugLog = useCallback(
    (message: string, ...args: any[]) => {
      if (config.debug) {
        console.log(`[Umami Analytics] ${message}`, ...args);
      }
    },
    [config.debug]
  );

  const debugWarn = useCallback(
    (message: string, ...args: any[]) => {
      if (config.debug) {
        console.warn(`[Umami Analytics] ${message}`, ...args);
      }
    },
    [config.debug]
  );

  const debugError = useCallback(
    (message: string, ...args: any[]) => {
      if (config.debug) {
        console.error(`[Umami Analytics] ${message}`, ...args);
      }
    },
    [config.debug]
  );

  const validateConfig = useCallback((): boolean => {
    if (!config.url) {
      debugError('UMAMI_URL is not set');
      return false;
    }
    if (!config.websiteId) {
      debugError('UMAMI_ID is not set');
      return false;
    }
    return true;
  }, [config.url, config.websiteId, debugError]);

  const loadScript = useCallback(() => {
    if (isLoadedRef.current) {
      debugLog('Script already loaded, skipping');
      return;
    }

    if (!validateConfig()) {
      debugError('Invalid configuration, skipping script load');
      return;
    }

    const src = `${config.url.replace(/\/$/, '')}/script.js`;
    const isAlreadyOnPage = Array.from(document.scripts).some(
      existing =>
        existing.getAttribute('src') === src &&
        existing.getAttribute('data-website-id') === config.websiteId
    );
    if (isAlreadyOnPage) {
      isLoadedRef.current = true;
      debugLog('Script is already on the page, skipping');
      return;
    }

    const script = document.createElement('script');
    script.src = src;
    script.defer = true;
    script.setAttribute('data-website-id', config.websiteId);

    // Add custom domains if provided
    if (config.domains && config.domains.length > 0) {
      script.setAttribute('data-domains', config.domains.join(','));
    }

    // Add custom attributes if provided
    if (config.scriptAttributes) {
      Object.entries(config.scriptAttributes).forEach(([key, value]) => {
        script.setAttribute(key, value);
      });
    }

    script.addEventListener('load', () => {
      debugLog('Analytics script loaded successfully');
      flushQueuedCalls();
    });
    script.addEventListener('error', () => {
      debugError('Analytics script could not be loaded');
    });

    document.head.appendChild(script);
    isLoadedRef.current = true;
  }, [
    config.url,
    config.websiteId,
    config.domains,
    config.scriptAttributes,
    debugLog,
    debugError,
    validateConfig,
  ]);

  const setupLazyLoading = useCallback(() => {
    const removeListeners = () => {
      LAZY_LOAD_EVENTS.forEach(event =>
        document.removeEventListener(event, handleInteraction)
      );
    };
    const handleInteraction = () => {
      removeListeners();
      loadScript();
    };

    LAZY_LOAD_EVENTS.forEach(event =>
      document.addEventListener(event, handleInteraction, { passive: true })
    );

    debugLog('Lazy loading setup completed');

    return removeListeners;
  }, [loadScript, debugLog]);

  useEffect(() => {
    if (config.debug) {
      debugWarn('Debug mode is enabled');
      debugLog('Configuration:', {
        url: config.url,
        websiteId: config.websiteId,
        lazyLoad: config.lazyLoad,
        onlyInProduction: config.onlyInProduction,
      });
    }

    // Check if we should load in current environment
    if (config.onlyInProduction && isDevelopment()) {
      debugLog('Skipping analytics in development mode');
      return;
    }

    if (!validateConfig()) {
      debugWarn('Invalid configuration, component will not load analytics');
      return;
    }

    if (config.lazyLoad) {
      debugLog('Setting up lazy loading');
      return setupLazyLoading();
    } else {
      debugLog('Loading analytics script immediately');
      loadScript();
    }
  }, [
    config.debug,
    config.url,
    config.websiteId,
    config.lazyLoad,
    config.onlyInProduction,
    debugLog,
    debugWarn,
    validateConfig,
    setupLazyLoading,
    loadScript,
  ]);

  return null;
});

// Types for pageview tracking
export interface PageviewData {
  url?: string;
  title?: string;
  referrer?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  utm_id?: string;
  [key: string]: any;
}

export type UTMFetcher = (utmId: string) => Promise<Partial<PageviewData>>;

// Umami reads UTM parameters from the query string of the tracked URL only
const addSearchParams = (
  url: string,
  params: Record<string, string>
): string => {
  const [beforeHash, ...hash] = url.split('#');
  const [path, ...query] = beforeHash.split('?');
  const search = new URLSearchParams(query.join('?'));
  Object.entries(params).forEach(([key, value]) => search.set(key, value));

  return `${path}?${search}` + (hash.length > 0 ? `#${hash.join('#')}` : '');
};

const buildPageviewPayload = (
  defaults: TrackerPayload,
  pageviewData: PageviewData
): TrackerPayload => {
  const payload = { ...defaults };
  const utmParams: Record<string, string> = {};

  Object.entries(pageviewData).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (key.startsWith('utm_')) {
      utmParams[key] = String(value);
    } else {
      payload[key] = value;
    }
  });

  if (Object.keys(utmParams).length > 0) {
    payload.url = addSearchParams(payload.url ?? '', utmParams);
  }

  return payload;
};

// Hook for programmatic event and pageview tracking
export const useUmami = () => {
  const track = useCallback(
    (eventName: string, eventData?: Record<string, any>) => {
      withTracker((tracker, queuedOn) => {
        if (queuedOn) {
          tracker.track(defaults => ({
            ...restorePage(defaults, queuedOn),
            name: eventName,
            data: eventData,
          }));
        } else {
          tracker.track(eventName, eventData);
        }
      });
    },
    []
  );

  const trackPageview = useCallback((pageviewData?: PageviewData) => {
    withTracker((tracker, queuedOn) => {
      const hasData = pageviewData && Object.keys(pageviewData).length > 0;
      if (!hasData && !queuedOn) {
        // Without arguments, Umami tracks the current page
        tracker.track();
        return;
      }

      // Umami sends a plain object as is, without the website ID, and the
      // server rejects it. The callback form lets us extend its defaults.
      tracker.track(defaults =>
        buildPageviewPayload(
          restorePage(defaults, queuedOn),
          pageviewData ?? {}
        )
      );
    });
  }, []);

  const trackPageviewAsync = useCallback(
    async (
      utmId: string,
      utmFetcher: UTMFetcher,
      additionalData?: Partial<PageviewData>
    ) => {
      let utmData: Partial<PageviewData> = {};
      try {
        utmData = await utmFetcher(utmId);
      } catch (error) {
        // Still track the pageview, just without the fetched UTM data
        console.error('[Umami Analytics] Error fetching UTM data:', error);
      }

      trackPageview({ utm_id: utmId, ...utmData, ...additionalData });
    },
    [trackPageview]
  );

  const trackPageviewWithUTM = useCallback(
    (
      utmParams: Partial<PageviewData>,
      additionalData?: Partial<PageviewData>
    ) => {
      trackPageview({ ...utmParams, ...additionalData });
    },
    [trackPageview]
  );

  const identify = useCallback(
    (idOrData: string | Record<string, any>, data?: Record<string, any>) => {
      withTracker(tracker => {
        if (typeof idOrData !== 'string') {
          tracker.identify(idOrData);
        } else if (data) {
          tracker.identify(idOrData, data);
        } else {
          tracker.identify(idOrData);
        }
      });
    },
    []
  );

  return useMemo(
    () => ({
      track,
      trackPageview,
      trackPageviewAsync,
      trackPageviewWithUTM,
      identify,
    }),
    [track, trackPageview, trackPageviewAsync, trackPageviewWithUTM, identify]
  );
};

export default UmamiAnalytics;
