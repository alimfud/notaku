import assert from 'node:assert/strict';
import test from 'node:test';
import { disconnect, scanAndConnect } from '../js/services/printing/bluetoothPrinter.js';

test('registers the native BLE plugin when Capacitor does not expose a legacy plugin map', async () => {
  const previousWindow = globalThis.window;
  let registeredPlugin;
  let initialized = false;
  const plugin = {
    initialize: async () => { initialized = true; },
    isEnabled: async () => ({ value: true }),
    requestDevice: async () => ({ deviceId: 'native-printer-id', name: 'Printer BLE' }),
    disconnect: async () => {},
    connect: async () => {},
    getServices: async () => ({
      services: [{
        uuid: '000018f0-0000-1000-8000-00805f9b34fb',
        characteristics: [{
          uuid: '00002af1-0000-1000-8000-00805f9b34fb',
          properties: { write: true, writeWithoutResponse: false },
        }],
      }],
    }),
  };
  globalThis.window = {
    Capacitor: {
      isNativePlatform: () => true,
      registerPlugin: (name) => {
        registeredPlugin = name;
        return plugin;
      },
    },
  };

  try {
    assert.deepEqual(await scanAndConnect(), { id: 'native-printer-id', name: 'Printer BLE' });
    assert.equal(registeredPlugin, 'BluetoothLe');
    assert.equal(initialized, true);
  } finally {
    disconnect();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
