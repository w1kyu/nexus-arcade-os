// Service Worker (website edition only). vite-plugin-pwa injects the precache list
// (every chunk, style, font and icon of this build, with content hashes) into self.__WB_MANIFEST.
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  getCacheKeyForURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Serve the app shell for navigations while offline. Lite is a plain download, and opening an
// icon or the manifest directly should show that file, not the desktop.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), {
    denylist: [/\/nexus-lite\.html$/, /\.(?:webmanifest|png|svg|ico)$/],
  }),
);

// A page that did not reload yet (another tab, or the user cancelled) still runs the version before this
// one, and loads its files when the user opens an app. After a hard reload a page can also run the version
// that still waits: its files are in the cache of Workbox already. The names have a hash, so any cache is right.
const PREVIOUS = 'nexus-previous-version';
registerRoute(
  ({ sameOrigin, url }) => sameOrigin && url.pathname.includes('/assets/'),
  async ({ request }) => (await caches.match(request)) ?? fetch(request),
);

/** Workbox deletes the files of the last version when this one starts: copy them first. */
async function keepPrevious() {
  await caches.delete(PREVIOUS); // shortcut: stays until the next update (about 7 MB), delete it earlier if that matters
  const name = (await caches.keys()).find((n) => n.includes('precache'));
  if (!name) return;
  const [from, to] = await Promise.all([caches.open(name), caches.open(PREVIOUS)]);
  const old = (await from.keys()).filter(({ url }) => url.includes('/assets/') && !getCacheKeyForURL(url));
  await Promise.all(
    old.map(async (request) => {
      const response = await from.match(request);
      if (response) await to.put(request, response);
    }),
  );
}

// Pages loaded before the first version was ready, or with a hard reload, have no Service Worker otherwise.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// A new version waits until the user confirms the "Update available" toast.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'CLAIM') event.waitUntil(self.clients.claim());
  if (event.data?.type !== 'SKIP_WAITING') return;
  // A full disk must not stop the update.
  event.waitUntil(
    keepPrevious()
      .catch(() => caches.delete(PREVIOUS))
      .then(() => self.skipWaiting()),
  );
});
