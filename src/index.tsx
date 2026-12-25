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

    const script = document.createElement('script');
    script.src = `${config.url}/script.js`;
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

    document.head.appendChild(script);
    isLoadedRef.current = true;
    debugLog('Analytics script loaded successfully');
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
    const handleInteraction = () => {
      loadScript();
      document.removeEventListener('mousemove', handleInteraction);
      document.removeEventListener('scroll', handleInteraction);
      document.removeEventListener('click', handleInteraction);
      document.removeEventListener('keydown', handleInteraction);
    };

    document.addEventListener('mousemove', handleInteraction, { once: true });
    document.addEventListener('scroll', handleInteraction, { once: true });
    document.addEventListener('click', handleInteraction, { once: true });
    document.addEventListener('keydown', handleInteraction, { once: true });

    debugLog('Lazy loading setup completed');

    return () => {
      document.removeEventListener('mousemove', handleInteraction);
      document.removeEventListener('scroll', handleInteraction);
      document.removeEventListener('click', handleInteraction);
      document.removeEventListener('keydown', handleInteraction);
    };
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
    const isDevelopment = process.env.NODE_ENV === 'development';
    if (config.onlyInProduction && isDevelopment) {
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

// eslint-disable-next-line no-unused-vars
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
  defaults: Record<string, any>,
  pageviewData: PageviewData
): Record<string, any> => {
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
      if (typeof window !== 'undefined' && (window as any).umami) {
        (window as any).umami.track(eventName, eventData);
      }
    },
    []
  );

  const trackPageview = useCallback((pageviewData?: PageviewData) => {
    if (typeof window !== 'undefined' && (window as any).umami) {
      if (typeof (window as any).umami.track === 'function') {
        if (pageviewData && Object.keys(pageviewData).length > 0) {
          // Umami sends a plain object as is, without the website ID, and the
          // server rejects it. The callback form lets us extend its defaults.
          (window as any).umami.track((defaults: Record<string, any>) =>
            buildPageviewPayload(defaults, pageviewData)
          );
        } else {
          // For default pageviews, call track without arguments (defaults to current page)
          (window as any).umami.track();
        }
      }
    }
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
      if (typeof window !== 'undefined' && (window as any).umami) {
        if (typeof idOrData === 'string') {
          if (data) {
            (window as any).umami.identify(idOrData, data);
          } else {
            (window as any).umami.identify(idOrData);
          }
        } else {
          (window as any).umami.identify(idOrData);
        }
      }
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
