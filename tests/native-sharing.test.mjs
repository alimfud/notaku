import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import test from 'node:test';
import { shareAsText, shareReceiptFile } from '../js/services/printerService.js';
import { openExternalUrl } from '../js/native.js';

function installNativePlugins(plugins) {
  const previousWindow = globalThis.window;
  const calls = [];
  globalThis.window = {
    Capacitor: {
      isNativePlatform: () => true,
      registerPlugin: (name) => {
        calls.push(name);
        return plugins[name];
      },
    },
  };
  return {
    calls,
    restore() {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
    },
  };
}

test('shares receipt text through the native Android share sheet', async () => {
  let shared;
  const native = installNativePlugins({
    Share: { share: async (options) => { shared = options; } },
  });
  try {
    const result = await shareAsText({ invoiceNumber: 'NK-1', lines: [] });
    assert.equal(result, 'shared');
    assert.equal(shared.title, 'Nota NK-1');
    assert.match(shared.text, /NOTA PESANAN/);
    assert.deepEqual(native.calls, ['Share']);
  } finally {
    native.restore();
  }
});

test('writes receipt files to native cache before opening the Android share sheet', async () => {
  const writes = [];
  let shared;
  const native = installNativePlugins({
    Filesystem: {
      writeFile: async (options) => { writes.push(options); },
      getUri: async ({ path }) => ({ uri: `content://notaku/${path}` }),
    },
    Share: { share: async (options) => { shared = options; } },
  });
  try {
    const result = await shareReceiptFile(new File(['nota'], 'Nota-1.pdf', { type: 'application/pdf' }));
    assert.equal(result, 'shared');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].directory, 'CACHE');
    assert.equal(writes[0].data, btoa('nota'));
    assert.deepEqual(shared.files, [`content://notaku/${writes[0].path}`]);
    assert.equal(shared.title, 'Nota-1.pdf');
  } finally {
    native.restore();
  }
});

test('opens WhatsApp links through the native Browser plugin on Android', async () => {
  let openedUrl;
  const native = installNativePlugins({
    Browser: { open: async ({ url }) => { openedUrl = url; } },
  });
  try {
    await openExternalUrl('https://wa.me/628123456789');
    assert.equal(openedUrl, 'https://wa.me/628123456789');
    assert.deepEqual(native.calls, ['Browser']);
  } finally {
    native.restore();
  }
});
