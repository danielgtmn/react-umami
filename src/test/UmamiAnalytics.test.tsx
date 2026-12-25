import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import UmamiAnalytics, { useUmami, UTMFetcher } from '../index';

// Mock window.umami
const mockUmami = {
  track: vi.fn(),
  identify: vi.fn(),
};

// Simple assignment instead of defineProperty
(window as any).umami = mockUmami;

// Test component for useUmami hook
function TestComponent() {
  const { track } = useUmami();

  const handleClick = () => {
    track('test-event', { key: 'value' });
  };

  return (
    <div>
      <button type="button" onClick={handleClick}>
        Track Event
      </button>
    </div>
  );
}

// Test component for pageview tracking
function PageviewTestComponent() {
  const { trackPageview, trackPageviewAsync, trackPageviewWithUTM } =
    useUmami();

  const handlePageview = () => {
    trackPageview({ url: '/test-page', title: 'Test Page' });
  };

  const handlePageviewWithUTM = () => {
    trackPageviewWithUTM({
      utm_source: 'test-source',
      utm_medium: 'test-medium',
      utm_campaign: 'test-campaign',
    });
  };

  const handleAsyncPageview = async () => {
    const mockFetcher: UTMFetcher = async (_utmId: string) => {
      void _utmId; // Mark as used for test purposes
      return {
        utm_source: 'backend-source',
        utm_medium: 'backend-medium',
        utm_campaign: 'backend-campaign',
      };
    };

    await trackPageviewAsync('test-utm-id', mockFetcher);
  };

  return (
    <div>
      <button type="button" onClick={handlePageview}>
        Track Pageview
      </button>
      <button type="button" onClick={handlePageviewWithUTM}>
        Track Pageview with UTM
      </button>
      <button type="button" onClick={handleAsyncPageview}>
        Track Async Pageview
      </button>
    </div>
  );
}

// Test component for identify
function IdentifyTestComponent() {
  const { identify } = useUmami();

  const handleIdentify = () => {
    identify('user-123');
  };

  const handleIdentifyWithData = () => {
    identify('user-456', { email: 'test@example.com', role: 'admin' });
  };

  const handleIdentifyObject = () => {
    identify({ name: 'John Doe', tenantId: 'tenant-123' });
  };

  return (
    <div>
      <button type="button" onClick={handleIdentify}>
        Identify User
      </button>
      <button type="button" onClick={handleIdentifyWithData}>
        Identify With Data
      </button>
      <button type="button" onClick={handleIdentifyObject}>
        Identify Object
      </button>
    </div>
  );
}

describe('UmamiAnalytics', () => {
  beforeEach(() => {
    // Clear all mocks
    vi.clearAllMocks();

    // Reset document head
    document.head.innerHTML = '';

    // Reset umami mock
    mockUmami.track.mockClear();
    mockUmami.identify.mockClear();
    (window as any).umami = mockUmami;

    // Reset process.env
    Object.defineProperty(process, 'env', {
      writable: true,
      value: {
        NODE_ENV: 'test',
        UMAMI_URL: '',
        UMAMI_ID: '',
        UMAMI_DEBUG: 'false',
        UMAMI_LAZY_LOAD: 'false',
      },
    });
  });

  afterEach(() => {
    // Clean up
    vi.restoreAllMocks();
  });

  describe('Component Rendering', () => {
    it('renders without crashing', () => {
      render(<UmamiAnalytics url="https://test.com" websiteId="test-id" />);
      expect(document.head).toBeDefined();
    });

    it('renders nothing to DOM', () => {
      const { container } = render(
        <UmamiAnalytics url="https://test.com" websiteId="test-id" />
      );
      expect(container.firstChild).toBeNull();
    });
  });

  describe('Script Loading', () => {
    it('loads script with correct attributes', async () => {
      render(<UmamiAnalytics url="https://test.com" websiteId="test-id" />);

      await waitFor(() => {
        const script = document.querySelector(
          'script[src="https://test.com/script.js"]'
        );
        expect(script).toBeInTheDocument();
        expect(script?.getAttribute('data-website-id')).toBe('test-id');
        expect(script?.getAttribute('defer')).toBe('');
      });
    });

    it('does not load script in development when onlyInProduction is true', () => {
      Object.defineProperty(process, 'env', {
        writable: true,
        value: { ...process.env, NODE_ENV: 'development' },
      });

      render(<UmamiAnalytics url="https://test.com" websiteId="test-id" />);

      const script = document.querySelector(
        'script[src="https://test.com/script.js"]'
      );
      expect(script).not.toBeInTheDocument();
    });

    it('loads script in development when onlyInProduction is false', async () => {
      Object.defineProperty(process, 'env', {
        writable: true,
        value: { ...process.env, NODE_ENV: 'development' },
      });

      render(
        <UmamiAnalytics
          url="https://test.com"
          websiteId="test-id"
          onlyInProduction={false}
        />
      );

      await waitFor(() => {
        const script = document.querySelector(
          'script[src="https://test.com/script.js"]'
        );
        expect(script).toBeInTheDocument();
      });
    });
  });

  describe('Script Deduplication', () => {
    const scripts = () =>
      document.querySelectorAll('script[data-website-id="test-id"]');

    it('adds the script once across remounts and instances', () => {
      const props = { url: 'https://test.com', websiteId: 'test-id' };
      const { unmount } = render(<UmamiAnalytics {...props} />);
      unmount();
      render(
        <>
          <UmamiAnalytics {...props} />
          <UmamiAnalytics {...props} url="https://test.com/" />
        </>
      );

      expect(scripts()).toHaveLength(1);
    });

    it('handles a trailing slash in the url', () => {
      render(<UmamiAnalytics url="https://test.com/" websiteId="test-id" />);

      expect(scripts()[0].getAttribute('src')).toBe(
        'https://test.com/script.js'
      );
    });
  });

  describe('Environment Variables', () => {
    it('uses environment variables when props are not provided', async () => {
      Object.defineProperty(process, 'env', {
        writable: true,
        value: {
          ...process.env,
          UMAMI_URL: 'https://env-test.com',
          UMAMI_ID: 'env-test-id',
        },
      });

      render(<UmamiAnalytics />);

      await waitFor(() => {
        const script = document.querySelector(
          'script[src="https://env-test.com/script.js"]'
        );
        expect(script).toBeInTheDocument();
        expect(script?.getAttribute('data-website-id')).toBe('env-test-id');
      });
    });

    it('prioritizes props over environment variables', async () => {
      Object.defineProperty(process, 'env', {
        writable: true,
        value: {
          ...process.env,
          UMAMI_URL: 'https://env-test.com',
          UMAMI_ID: 'env-test-id',
        },
      });

      render(
        <UmamiAnalytics
          url="https://props-test.com"
          websiteId="props-test-id"
        />
      );

      await waitFor(() => {
        const script = document.querySelector(
          'script[src="https://props-test.com/script.js"]'
        );
        expect(script).toBeInTheDocument();
        expect(script?.getAttribute('data-website-id')).toBe('props-test-id');
      });
    });
  });

  describe('Custom Domains', () => {
    it('adds domains attribute when domains are provided', async () => {
      const domains = ['example.com', 'app.example.com'];

      render(
        <UmamiAnalytics
          url="https://test.com"
          websiteId="test-id"
          domains={domains}
        />
      );

      await waitFor(() => {
        const script = document.querySelector(
          'script[src="https://test.com/script.js"]'
        );
        expect(script?.getAttribute('data-domains')).toBe(
          'example.com,app.example.com'
        );
      });
    });
  });

  describe('Custom Script Attributes', () => {
    it('adds custom attributes to script', async () => {
      const scriptAttributes = {
        'data-cache': 'true',
        'data-custom': 'value',
      };

      render(
        <UmamiAnalytics
          url="https://test.com"
          websiteId="test-id"
          scriptAttributes={scriptAttributes}
        />
      );

      await waitFor(() => {
        const script = document.querySelector(
          'script[src="https://test.com/script.js"]'
        );
        expect(script?.getAttribute('data-cache')).toBe('true');
        expect(script?.getAttribute('data-custom')).toBe('value');
      });
    });
  });

  describe('Lazy Loading', () => {
    it('does not load script immediately when lazyLoad is true', () => {
      render(
        <UmamiAnalytics
          url="https://test.com"
          websiteId="test-id"
          lazyLoad={true}
        />
      );

      const script = document.querySelector(
        'script[src="https://test.com/script.js"]'
      );
      expect(script).not.toBeInTheDocument();
    });

    it('loads script on user interaction when lazyLoad is true', async () => {
      const user = userEvent.setup();

      render(
        <UmamiAnalytics
          url="https://test.com"
          websiteId="test-id"
          lazyLoad={true}
        />
      );

      // Trigger user interaction
      await user.click(document.body);

      await waitFor(() => {
        const script = document.querySelector(
          'script[src="https://test.com/script.js"]'
        );
        expect(script).toBeInTheDocument();
      });
    });
  });

  describe('Lazy Loading Triggers', () => {
    it.each(['touchstart', 'pointerdown', 'scroll', 'keydown'])(
      'loads the script on %s',
      eventName => {
        render(
          <UmamiAnalytics url="https://test.com" websiteId="test-id" lazyLoad />
        );
        expect(document.querySelector('script')).toBeNull();

        document.dispatchEvent(new Event(eventName));

        expect(document.querySelectorAll('script')).toHaveLength(1);
      }
    );
  });

  describe('Script Name', () => {
    it.each(['stats.js', '/stats.js'])('loads %s', scriptName => {
      render(
        <UmamiAnalytics
          url="https://test.com"
          websiteId="test-id"
          scriptName={scriptName}
        />
      );

      expect(document.querySelector('script')?.getAttribute('src')).toBe(
        'https://test.com/stats.js'
      );
    });
  });

  describe('Recorder', () => {
    const props = { url: 'https://test.com', websiteId: 'test-id' };
    const recorders = () =>
      document.querySelectorAll('script[src="https://test.com/recorder.js"]');
    const finishLoading = () => {
      (window as any).umami = mockUmami;
      document
        .querySelector('script[src$="/script.js"]')
        ?.dispatchEvent(new Event('load'));
    };

    beforeEach(() => {
      (window as any).umami = undefined;
    });

    it('is not loaded by default', () => {
      render(<UmamiAnalytics {...props} />);
      finishLoading();

      expect(recorders()).toHaveLength(0);
    });

    it('is loaded once, after the tracker', () => {
      render(
        <>
          <UmamiAnalytics {...props} recorder hostUrl="https://collect.test" />
          <UmamiAnalytics {...props} recorder />
        </>
      );
      expect(recorders()).toHaveLength(0);

      finishLoading();
      expect(recorders()).toHaveLength(1);
      expect(recorders()[0].getAttribute('data-website-id')).toBe('test-id');
      expect(recorders()[0].getAttribute('data-host-url')).toBe(
        'https://collect.test'
      );
    });

    it('can be turned on later, for example after consent', () => {
      const { rerender } = render(<UmamiAnalytics {...props} lazyLoad />);
      document.dispatchEvent(new Event('click'));
      finishLoading();
      expect(recorders()).toHaveLength(0);

      rerender(<UmamiAnalytics {...props} lazyLoad recorder />);
      expect(recorders()).toHaveLength(1);
    });

    it('is not loaded if it was turned off before the tracker was ready', () => {
      const { rerender } = render(<UmamiAnalytics {...props} recorder />);
      rerender(<UmamiAnalytics {...props} recorder={false} />);
      finishLoading();

      expect(recorders()).toHaveLength(0);
    });
  });

  describe('Error Handling', () => {
    it('does not load script when url is missing', () => {
      const originalWarn = console.warn;
      console.warn = vi.fn();

      render(<UmamiAnalytics websiteId="test-id" />);

      const script = document.querySelector('script');
      expect(script).toBeNull();

      console.warn = originalWarn;
    });

    it('does not load script when websiteId is missing', () => {
      const originalError = console.error;
      console.error = vi.fn();

      render(<UmamiAnalytics url="https://test.com" />);

      const script = document.querySelector('script');
      expect(script).toBeNull();

      console.error = originalError;
    });
  });

  describe('useUmami Hook', () => {
    it('provides track function', () => {
      render(<TestComponent />);

      const button = screen.getByRole('button', { name: /track event/i });
      expect(button).toBeInTheDocument();
    });

    it('calls window.umami.track when track is called', async () => {
      const user = userEvent.setup();

      render(<TestComponent />);

      const button = screen.getByRole('button', { name: /track event/i });
      await user.click(button);

      expect(mockUmami.track).toHaveBeenCalledWith('test-event', {
        key: 'value',
      });
    });

    it('handles missing window.umami gracefully', () => {
      // Remove umami from window
      Object.defineProperty(window, 'umami', {
        writable: true,
        value: undefined,
      });

      expect(() => {
        render(<TestComponent />);
      }).not.toThrow();
    });
  });

  describe('Pageview Tracking', () => {
    it('provides pageview tracking functions', () => {
      render(<PageviewTestComponent />);

      const pageviewButton = screen.getByRole('button', {
        name: /track pageview$/i,
      });
      const utmButton = screen.getByRole('button', {
        name: /track pageview with utm/i,
      });
      const asyncButton = screen.getByRole('button', {
        name: /track async pageview/i,
      });

      expect(pageviewButton).toBeInTheDocument();
      expect(utmButton).toBeInTheDocument();
      expect(asyncButton).toBeInTheDocument();
    });

    it('uses default values for url, title, and referrer when not provided', async () => {
      const SimplePageviewComponent = () => {
        const { trackPageview } = useUmami();

        const handleSimplePageview = () => {
          trackPageview();
        };

        return (
          <button type="button" onClick={handleSimplePageview}>
            Track Simple Pageview
          </button>
        );
      };

      const user = userEvent.setup();
      render(<SimplePageviewComponent />);

      const button = screen.getByRole('button', {
        name: /track simple pageview/i,
      });
      await user.click(button);

      expect(mockUmami.track).toHaveBeenCalledWith();
    });

    it('handles missing window.umami gracefully for pageview tracking', () => {
      // Remove umami from window
      (window as any).umami = undefined;

      const SafePageviewComponent = () => {
        const { trackPageview } = useUmami();

        const handleSafePageview = () => {
          trackPageview({ url: '/safe-page' });
        };

        return (
          <button type="button" onClick={handleSafePageview}>
            Track Safe Pageview
          </button>
        );
      };

      expect(() => {
        render(<SafePageviewComponent />);
      }).not.toThrow();

      // Restore umami for other tests
      (window as any).umami = mockUmami;
    });
  });

  describe('Session Identification', () => {
    it('provides identify function', () => {
      render(<IdentifyTestComponent />);

      const button = screen.getByRole('button', { name: /identify user$/i });
      expect(button).toBeInTheDocument();
    });

    it('calls window.umami.identify when identify is called', async () => {
      const user = userEvent.setup();

      render(<IdentifyTestComponent />);

      const button = screen.getByRole('button', { name: /identify user$/i });
      await user.click(button);

      expect(mockUmami.identify).toHaveBeenCalledWith('user-123');
    });

    it('calls window.umami.identify with string and data object', async () => {
      const user = userEvent.setup();

      render(<IdentifyTestComponent />);

      const button = screen.getByRole('button', {
        name: /identify with data/i,
      });
      await user.click(button);

      expect(mockUmami.identify).toHaveBeenCalledWith('user-456', {
        email: 'test@example.com',
        role: 'admin',
      });
    });

    it('calls window.umami.identify with object only', async () => {
      const user = userEvent.setup();

      render(<IdentifyTestComponent />);

      const button = screen.getByRole('button', { name: /identify object/i });
      await user.click(button);

      expect(mockUmami.identify).toHaveBeenCalledWith({
        name: 'John Doe',
        tenantId: 'tenant-123',
      });
    });

    it('handles missing window.umami gracefully for identify', () => {
      // Remove umami from window
      (window as any).umami = undefined;

      const SafeIdentifyComponent = () => {
        const { identify } = useUmami();

        const handleSafeIdentify = () => {
          identify('user-456');
        };

        return (
          <button type="button" onClick={handleSafeIdentify}>
            Safe Identify
          </button>
        );
      };

      expect(() => {
        render(<SafeIdentifyComponent />);
      }).not.toThrow();

      // Restore umami for other tests
      (window as any).umami = mockUmami;
    });
  });
});
