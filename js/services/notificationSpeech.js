const speechQueue = [];
let isSpeaking = false;

export function speakNotification(item) {
  if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') return false;
  speechQueue.push(`${item.title}. ${item.message}`);
  if (!isSpeaking) speakNextNotification();
  return true;
}

function speakNextNotification() {
  const text = speechQueue.shift();
  if (!text) {
    isSpeaking = false;
    return;
  }
  isSpeaking = true;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'id-ID';
  const indonesianVoice = window.speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith('id'));
  if (indonesianVoice) utterance.voice = indonesianVoice;
  utterance.onend = () => speakNextNotification();
  utterance.onerror = (error) => {
    console.error('[notifications] speech failed', error);
    speakNextNotification();
  };
  window.speechSynthesis.speak(utterance);
}
