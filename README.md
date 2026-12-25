# React Umami Analytics

A lightweight React component for [Umami Analytics](https://umami.is) — the privacy-focused, open-source alternative to Google Analytics.

Zero runtime dependencies. Full TypeScript support. Works with React 18.2+ and 19.

## Installation

```bash
pnpm add @danielgtmn/umami-react
```

## Quick Start

```tsx
import UmamiAnalytics from '@danielgtmn/umami-react';

function App() {
  return (
    <>
      <UmamiAnalytics
        url="https://analytics.example.com"
        websiteId="your-website-id"
      />
      {/* Your app content */}
    </>
  );
}
```

The component renders nothing — it only injects the Umami tracking script.

## Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `url` | `string` | — | Your Umami instance URL |
| `websiteId` | `string` | — | Your website tracking ID |
| `debug` | `boolean` | `false` | Log debug info to console |
| `lazyLoad` | `boolean` | `false` | Load script on first user interaction |
| `onlyInProduction` | `boolean` | `true` | Skip loading in development |
| `domains` | `string[]` | — | Restrict tracking to specific domains |
| `scriptName` | `string` | `script.js` | Script name, if your server sets `TRACKER_SCRIPT_NAME` |
| `beforeSend` | `function` | — | [Inspect, change or drop data](#filtering-data) before it is sent |
| `recorder` | `boolean` | `false` | Load the recorder for [session replays and heatmaps](#session-replays-and-heatmaps) |
| `scriptAttributes` | `Record<string, string>` | — | Additional `<script>` attributes, they win over the other props |

### Tracker Settings

These props set the matching [Umami tracker options](https://docs.umami.is/docs/tracker-configuration). Umami reads them once, when the script loads. Older Umami versions ignore the ones they do not know.

| Prop | Type | Description |
|------|------|-------------|
| `hostUrl` | `string` | Send data to this address instead of `url` |
| `autoTrack` | `boolean` | `false` turns off all automatic tracking, including clicks and performance |
| `autoPageview` | `boolean` | `false` turns off automatic pageviews only (Umami 3.2+) |
| `doNotTrack` | `boolean` | Respect the browser's "Do Not Track" setting |
| `excludeSearch` | `boolean` | Leave the query string out of tracked URLs |
| `excludeHash` | `boolean` | Leave the hash out of tracked URLs |
| `tag` | `string` | Group data under a tag, for example for A/B tests |
| `distinctId` | `string` | Identify the visitor from the first pageview on (Umami 3.4+) |
| `salt` | `string` | Extra value for the session ID (Umami 3.5+) |
| `saltRotation` | `'hourly' \| 'daily' \| 'weekly' \| 'monthly'` | Generate the salt from the current time (Umami 3.5+) |
| `performance` | `boolean` | Collect Core Web Vitals (Umami 3.1+) |
| `errors` | `boolean` | Collect JavaScript errors (Umami 3.5+) |
| `release` | `string` | Release name reported with errors |
| `environment` | `string` | Environment reported with errors |
| `fetchCredentials` | `'omit' \| 'same-origin' \| 'include'` | Credentials mode for requests to Umami |

`salt` and `saltRotation` need `ENABLE_CLIENT_SALT` on self-hosted servers.

### Environment Variables

Pass your values as props. Next.js and Vite only expose environment variables to the browser if they have a public prefix and your own code reads them by name:

```tsx
// Next.js
<UmamiAnalytics
  url={process.env.NEXT_PUBLIC_UMAMI_URL}
  websiteId={process.env.NEXT_PUBLIC_UMAMI_ID}
/>

// Vite
<UmamiAnalytics
  url={import.meta.env.VITE_UMAMI_URL}
  websiteId={import.meta.env.VITE_UMAMI_ID}
/>
```

If your bundler provides the full `process.env` object in the browser, the component falls back to `UMAMI_URL`, `UMAMI_ID`, `UMAMI_DEBUG` and `UMAMI_LAZY_LOAD`.

## Event Tracking

Use the `useUmami` hook for custom events, pageviews, and user identification:

```tsx
import { useUmami } from '@danielgtmn/umami-react';

function MyComponent() {
  const { track, trackPageview, identify } = useUmami();

  return (
    <button onClick={() => track('signup', { plan: 'pro' })}>
      Sign up
    </button>
  );
}
```

You can call these functions before the Umami script has loaded, for example with `lazyLoad`. Up to 100 calls are kept in memory and sent once the script is ready. If it never loads, they are not sent.

### Hook API

```tsx
const {
  track,                 // track(eventName, eventData?, options?)
  trackPageview,         // trackPageview(pageviewData?)
  trackPageviewWithUTM,  // trackPageviewWithUTM(utmParams, additionalData?)
  trackPageviewAsync,    // trackPageviewAsync(utmId, fetcherFn, additionalData?)
  identify,              // identify(userId) or identify(sessionData)
  captureException,      // captureException(error, options?)
} = useUmami();
```

### Revenue

Add `revenue` and `currency` to an event, and Umami shows it in the revenue report:

```tsx
track('purchase', { revenue: 49.9, currency: 'EUR' });
```

### Event Options

The third argument of `track` overrides `url`, `title`, `referrer`, `tag` or `timestamp` for a single event:

```tsx
track('signup', { plan: 'pro' }, { url: '/pricing', timestamp: new Date() });
```

### Pageview with UTM Parameters

```tsx
const { trackPageviewWithUTM } = useUmami();

trackPageviewWithUTM({
  utm_source: 'newsletter',
  utm_medium: 'email',
  utm_campaign: 'spring-sale',
});
```

Umami reads UTM parameters from the page URL, so they are added to the query string of the tracked URL. The address bar does not change.

### Async UTM Fetching

Fetch UTM parameters from your backend before tracking:

```tsx
import { useUmami, UTMFetcher } from '@danielgtmn/umami-react';

const fetchUTM: UTMFetcher = async (utmId) => {
  const res = await fetch(`/api/utm/${utmId}`);
  return res.json();
};

const { trackPageviewAsync } = useUmami();

// Fetches UTM data, then tracks the pageview
// Falls back to basic pageview if the fetch fails
await trackPageviewAsync('campaign-123', fetchUTM);
```

### User Identification

```tsx
const { identify } = useUmami();

// With a string ID
identify('user-123');

// With session data
identify({ userId: 'user-123', plan: 'pro' });

// Both
identify('user-123', { plan: 'pro' });
```

If you already know the user when the page loads, use the `distinctId` prop instead. The first pageview then belongs to them as well.

### Error Tracking

With `errors`, Umami collects uncaught errors by itself. Use `captureException` for errors you catch:

```tsx
<UmamiAnalytics url="..." websiteId="..." errors release="1.4.0" />
```

```tsx
const { captureException } = useUmami();

try {
  checkout();
} catch (error) {
  captureException(error, { tags: { feature: 'checkout' } });
}
```

This needs Umami 3.5 or later. Without the `errors` prop, `captureException` does nothing.

### Sending Pageviews Yourself

Turn off automatic pageviews and call `trackPageview` when you need it:

```tsx
<UmamiAnalytics url="..." websiteId="..." autoPageview={false} />
```

This needs Umami 3.2 or later. On older versions use `autoTrack={false}`, which also turns off click tracking.

## Filtering Data

`beforeSend` runs before every request. Return the data to send it, or `null` to drop it:

```tsx
'use client';

import UmamiAnalytics, { type BeforeSend } from '@danielgtmn/umami-react';

const beforeSend: BeforeSend = (type, payload) => {
  if (payload.url?.includes('/admin')) return null;
  return payload;
};

export function Analytics() {
  return <UmamiAnalytics url="..." websiteId="..." beforeSend={beforeSend} />;
}
```

In Next.js, this has to be a client component, because server components cannot pass functions. `beforeSend` does not apply to session replays and heatmaps.

## Session Replays and Heatmaps

Enable replays or heatmaps for your website in Umami, then add `recorder`:

```tsx
<UmamiAnalytics url="..." websiteId="..." recorder={hasConsent} />
```

The recorder captures what visitors see and do on your page. Depending on where they live, you may need their consent first, which is why it is off by default. You can switch it on at any time. Once it is running, it only stops when the page is reloaded.

## Framework Examples

### Next.js (App Router)

The component works directly in a server component such as the root layout. `useUmami` needs a client component (`'use client'`).

```tsx
// app/layout.tsx
import UmamiAnalytics from '@danielgtmn/umami-react';

export default function RootLayout({ children }) {
  return (
    <html>
      <body>
        <UmamiAnalytics
          url="https://analytics.example.com"
          websiteId="your-website-id"
        />
        {children}
      </body>
    </html>
  );
}
```

### Vite

```tsx
// src/App.tsx
import UmamiAnalytics from '@danielgtmn/umami-react';

function App() {
  return (
    <>
      <UmamiAnalytics
        url="https://analytics.example.com"
        websiteId="your-website-id"
      />
      {/* Your app */}
    </>
  );
}
```

## TypeScript

All types are exported:

```tsx
import type {
  UmamiAnalyticsProps,
  UmamiTrackerSettings,
  UmamiConfig,
  BeforeSend,
  EventOptions,
  ErrorCaptureOptions,
  PageviewData,
  UTMFetcher,
} from '@danielgtmn/umami-react';
```

## Development

```bash
pnpm install          # Install dependencies
pnpm dev              # Watch mode
pnpm build            # Production build
pnpm test             # Run tests
pnpm test:coverage    # Tests with coverage
pnpm lint             # Lint
pnpm type-check       # Type check
pnpm size             # Check bundle size
```

Commits follow [Conventional Commits](https://conventionalcommits.org/). Git hooks (Husky) run type-check, lint, and tests before each commit.

## Contributing

1. Fork the repo
2. Create your branch (`git checkout -b feat/my-feature`)
3. Make sure all checks pass (`pnpm test:run && pnpm lint && pnpm type-check`)
4. Commit using conventional commit format
5. Open a Pull Request

## License

[MIT](LICENSE)
