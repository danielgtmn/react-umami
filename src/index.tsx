'use client';

import * as React from 'react';
import { useEffect, useRef, useCallback, useMemo } from 'react';

export type BeforeSend = (
  type: 'event' | 'identify' | 'performance' | 'error',
  payload: Record<string, any>
) => BeforeSendResult | Promise<BeforeSendResult>;

type BeforeSendResult = Record<string, any> | null | undefined | false;

/**
 * Settings of the Umami tracker. They are read once, when the script loads.
 * Older Umami versions ignore the settings they do not know.
 */
export interface UmamiTrackerSettings {
  /**
   * Send the data to this address instead of `url`
   */
  hostUrl?: string;

  /**
   * Set to false to turn off all automatic tracking, including clicks and
   * performance. To send only pageviews yourself, use `autoPageview`.
   */
  autoTrack?: boolean;

  /**
   * Set to false to send pageviews yourself (Umami 3.2+)
   */
  autoPageview?: boolean;

  /**
   * Respect the browser's "Do Not Track" setting
   */
  doNotTrack?: boolean;

  /**
   * Leave the query string out of tracked URLs
   */
  excludeSearch?: boolean;

  /**
   * Leave the hash out of tracked URLs
   */
  excludeHash?: boolean;

  /**
   * Group the collected data under a tag, for example for A/B tests
   */
  tag?: string;

  /**
   * Identify the visitor from the first pageview on (Umami 3.4+).
   * If the user logs in later, call `identify` from `useUmami`.
   */
  distinctId?: string;

  /**
   * Extra value for the session ID, a new value starts new sessions
   * (Umami 3.5+, needs ENABLE_CLIENT_SALT on self-hosted servers)
   */
  salt?: string;

  /**
   * Generate the salt from the current time (Umami 3.5+)
   */
  saltRotation?: 'hourly' | 'daily' | 'weekly' | 'monthly';

  /**
   * Collect JavaScript errors (Umami 3.5+)
   */
  errors?: boolean;

  /**
   * Release name reported with errors
   */
  release?: string;

  /**
   * Environment reported with errors, `production` if not set
   */
  environment?: string;

  /**
   * Collect Core Web Vitals (Umami 3.1+)
   */
  performance?: boolean;

  /**
   * Credentials mode for the requests to Umami
   */
  fetchCredentials?: 'omit' | 'same-origin' | 'include';
}

export interface UmamiAnalyticsProps extends UmamiTrackerSettings {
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
   * Name of the tracker script, if the server uses TRACKER_SCRIPT_NAME
   * @default 'script.js'
   */
  scriptName?: string;

  /**
   * Inspect or change data before it is sent. Return a falsy value to drop it.
   * Does not apply to session replays and heatmaps.
   */
  beforeSend?: BeforeSend;

  /**
   * Also load the recorder for session replays and heatmaps. Both have to be
   * enabled in Umami as well. Depending on your users' location, you may need
   * their consent first.
   * @default false
   */
  recorder?: boolean;

  /**
   * Additional script attributes. They take precedence over the other props.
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

const SETTING_NAMES: (keyof UmamiTrackerSettings)[] = [
  'hostUrl',
  'autoTrack',
  'autoPageview',
  'doNotTrack',
  'excludeSearch',
  'excludeHash',
  'tag',
  'distinctId',
  'salt',
  'saltRotation',
  'errors',
  'release',
  'environment',
  'performance',
  'fetchCredentials',
];

const getBeforeSendName = (websiteId: string) => `umamiBeforeSend:${websiteId}`;

// The attributes of the tracker script, `autoTrack` becomes `data-auto-track`
const createScriptAttributes = (
  props: UmamiAnalyticsProps,
  websiteId: string
): Record<string, string> => {
  const attributes: Record<string, string> = { 'data-website-id': websiteId };

  if (props.domains && props.domains.length > 0) {
    attributes['data-domains'] = props.domains.join(',');
  }
  SETTING_NAMES.forEach(name => {
    const value = props[name];
    if (value === undefined || value === null || value === '') return;
    const attribute = name.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`);
    attributes[`data-${attribute}`] = String(value);
  });
  if (props.beforeSend) {
    attributes['data-before-send'] = getBeforeSendName(websiteId);
  }

  return { ...attributes, ...props.scriptAttributes };
};

const findScript = (src: string, websiteId: string) =>
  Array.from(document.scripts).find(
    script =>
      script.getAttribute('src') === src &&
      script.getAttribute('data-website-id') === websiteId
  );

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
  // Umami 3.5+
  captureException?: (error: unknown, options?: ErrorCaptureOptions) => void;
}

export interface ErrorCaptureOptions {
  release?: string;
  environment?: string;
  tags?: Record<string, string>;
  /** Groups errors that belong together */
  fingerprint?: string[];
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

  const script = document.querySelector(
    'script[data-website-id]:not([src$="/recorder.js"])'
  );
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
  const baseUrl = config.url.replace(/\/$/, '');
  const scriptName = (props.scriptName || 'script.js').replace(/^\//, '');
  const scriptSrc = `${baseUrl}/${scriptName}`;
  const { beforeSend, hostUrl } = props;
  const recorder = props.recorder ?? false;
  const recorderRef = useRef(recorder);
  // Compared by value, so inline objects and arrays do not trigger the effect
  const scriptAttributes = JSON.stringify(
    createScriptAttributes(props, config.websiteId)
  );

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

    if (findScript(scriptSrc, config.websiteId)) {
      isLoadedRef.current = true;
      debugLog('Script is already on the page, skipping');
      return;
    }

    const script = document.createElement('script');
    script.src = scriptSrc;
    script.defer = true;
    Object.entries(
      JSON.parse(scriptAttributes) as Record<string, string>
    ).forEach(([key, value]) => script.setAttribute(key, value));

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
    config.websiteId,
    scriptSrc,
    scriptAttributes,
    debugLog,
    debugError,
    validateConfig,
  ]);

  const loadRecorder = useCallback(() => {
    const src = `${baseUrl}/recorder.js`;
    if (!recorderRef.current || findScript(src, config.websiteId)) return;

    const script = document.createElement('script');
    script.src = src;
    script.defer = true;
    script.setAttribute('data-website-id', config.websiteId);
    if (hostUrl) script.setAttribute('data-host-url', hostUrl);
    script.addEventListener('error', () => {
      debugError('Recorder script could not be loaded');
    });

    document.head.appendChild(script);
    debugLog('Loading the recorder');
  }, [baseUrl, hostUrl, config.websiteId, debugLog, debugError]);

  const loadScripts = useCallback(() => {
    loadScript();
    if (!recorderRef.current) return;

    // The recorder needs the session of the tracker, so it always comes second
    if (getTracker()) {
      loadRecorder();
    } else {
      findScript(scriptSrc, config.websiteId)?.addEventListener(
        'load',
        loadRecorder,
        { once: true }
      );
    }
  }, [loadScript, loadRecorder, scriptSrc, config.websiteId]);

  const setupLazyLoading = useCallback(() => {
    const removeListeners = () => {
      LAZY_LOAD_EVENTS.forEach(event =>
        document.removeEventListener(event, handleInteraction)
      );
    };
    const handleInteraction = () => {
      removeListeners();
      loadScripts();
    };

    LAZY_LOAD_EVENTS.forEach(event =>
      document.addEventListener(event, handleInteraction, { passive: true })
    );

    debugLog('Lazy loading setup completed');

    return removeListeners;
  }, [loadScripts, debugLog]);

  // Umami looks the function up by name for every request. It stays registered
  // after an unmount, because the tracker keeps running as well.
  const beforeSendRef = useRef<BeforeSend | undefined>(undefined);
  useEffect(() => {
    const hooks = window as unknown as Record<string, BeforeSend | undefined>;
    const name = getBeforeSendName(config.websiteId);
    if (beforeSend) {
      hooks[name] = beforeSend;
      const script = findScript(scriptSrc, config.websiteId);
      if (script && !script.hasAttribute('data-before-send')) {
        script.setAttribute('data-before-send', name);
      }
    } else if (beforeSendRef.current && hooks[name] === beforeSendRef.current) {
      delete hooks[name];
    }
    beforeSendRef.current = beforeSend;
  }, [beforeSend, config.websiteId, scriptSrc]);

  useEffect(() => {
    recorderRef.current = recorder;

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

    if (config.lazyLoad && !isLoadedRef.current) {
      debugLog('Setting up lazy loading');
      return setupLazyLoading();
    } else {
      debugLog('Loading analytics script immediately');
      loadScripts();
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
    loadScripts,
    recorder,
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
  /** Time of the pageview, as a date or in Unix seconds */
  timestamp?: Date | number;
  [key: string]: any;
}

// Overrides for a single event
export interface EventOptions {
  url?: string;
  title?: string;
  referrer?: string;
  tag?: string;
  /** Time of the event, as a date or in Unix seconds */
  timestamp?: Date | number;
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

const buildPayload = (
  defaults: TrackerPayload,
  overrides: PageviewData | EventOptions
): TrackerPayload => {
  const payload = { ...defaults };
  const utmParams: Record<string, string> = {};

  Object.entries(overrides).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (key.startsWith('utm_')) {
      utmParams[key] = String(value);
    } else if (value instanceof Date) {
      payload[key] = Math.floor(value.getTime() / 1000);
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
    (
      eventName: string,
      eventData?: Record<string, any>,
      options?: EventOptions
    ) => {
      withTracker((tracker, queuedOn) => {
        if (queuedOn || options) {
          tracker.track(defaults => ({
            ...buildPayload(restorePage(defaults, queuedOn), options ?? {}),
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
        buildPayload(restorePage(defaults, queuedOn), pageviewData ?? {})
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

  const captureException = useCallback(
    (error: unknown, options?: ErrorCaptureOptions) => {
      withTracker(tracker => tracker.captureException?.(error, options));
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
      captureException,
    }),
    [
      track,
      trackPageview,
      trackPageviewAsync,
      trackPageviewWithUTM,
      identify,
      captureException,
    ]
  );
};

export default UmamiAnalytics;
