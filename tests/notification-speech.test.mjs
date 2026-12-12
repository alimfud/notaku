import assert from 'node:assert/strict';
import test from 'node:test';
import { speakNotification } from '../js/services/notificationSpeech.js';

test('notification speech reads its title and message using an Indonesian voice', () => {
  const previousWindow = globalThis.window;
  const previousUtterance = globalThis.SpeechSynthesisUtterance;
  let spoken;
  const indonesianVoice = { lang: 'id-ID' };

  class MockUtterance {
    constructor(text) {
      this.text = text;
    }
  }

  globalThis.window = {
    speechSynthesis: {
      getVoices: () => [indonesianVoice],
      speak: (utterance) => { spoken = utterance; },
    },
  };
  globalThis.SpeechSynthesisUtterance = MockUtterance;

  try {
    assert.equal(speakNotification({
      title: 'Pengambilan H-1',
      message: 'Mbak Fatimah dijadwalkan diambil tanggal 19.',
    }), true);
    assert.equal(spoken.text, 'Pengambilan H-1. Mbak Fatimah dijadwalkan diambil tanggal 19.');
    assert.equal(spoken.lang, 'id-ID');
    assert.equal(spoken.voice, indonesianVoice);
  } finally {
    spoken?.onend();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousUtterance === undefined) delete globalThis.SpeechSynthesisUtterance;
    else globalThis.SpeechSynthesisUtterance = previousUtterance;
  }
});
