import assert from 'node:assert/strict';
import test from 'node:test';
import { getInstallReadiness } from '../js/installPrompt.js';
import { APP_VERSION } from '../js/version.js';

function withBrowser(userAgent, callback, standalone = false) {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.document = { body: { dataset: { nativeApp: 'false' } } };
  globalThis.window = {
    navigator: { userAgent },
    Capacitor: { isNativePlatform: () => false },
    matchMedia: () => ({ matches: standalone }),
  };
  return Promise.resolve(callback()).finally(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
}

test('recommends the versioned APK to Android browsers', () => withBrowser(
  'Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile',
  async () => {
    const readiness = await getInstallReadiness();
    assert.equal(readiness.state, 'apk');
    assert.equal(readiness.downloadUrl, `https://github.com/alimfud/notaku/releases/download/v${APP_VERSION}/NotaKu-v${APP_VERSION}.apk`);
  },
));

test('recommends the APK to Android users who installed the PWA', () => withBrowser(
  'Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile',
  async () => {
    const readiness = await getInstallReadiness();
    assert.equal(readiness.state, 'apk');
  },
  true,
));

test('does not recommend an APK from inside the installed Android app', () => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.document = { body: { dataset: { nativeApp: 'true' } } };
  globalThis.window = {
    navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 15)' },
    Capacitor: { isNativePlatform: () => true },
    matchMedia: () => ({ matches: false }),
  };

  return getInstallReadiness().then((readiness) => {
    assert.equal(readiness.state, 'installed');
  }).finally(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
});
