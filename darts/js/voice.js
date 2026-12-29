// Thin wrapper around the Web Speech API.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceSupported = Boolean(Recognition);

const ERRORS = {
  'not-allowed': 'Microphone access was blocked. Allow the microphone in your browser settings, or use the board or keypad.',
  'service-not-allowed': 'Speech recognition is turned off in this browser. Use the board or keypad instead.',
  'audio-capture': 'No microphone was found. Check your microphone, or use the board or keypad.',
  network: 'Speech recognition needs an internet connection. Check your connection, or use the board or keypad.',
  'language-not-supported': 'British English speech recognition is not available in this browser.',
  'no-speech': "Didn't hear anything. Tap the mic and try again.",
};

export function createVoice({ onInterim, onFinal, onState, onError }) {
  let rec = null;
  let wanted = false;
  let continuous = false;
  let quickEnds = 0;
  let startedAt = 0;

  function begin() {
    rec = new Recognition();
    rec.lang = 'en-GB';
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.continuous = continuous;
    const mine = rec;
    rec.onstart = () => { startedAt = Date.now(); onState(true); };
    rec.onresult = (ev) => {
      if (mine !== rec) return;
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) {
          quickEnds = 0;
          onFinal(Array.from(r, (a) => a.transcript.trim()).filter(Boolean));
        } else interim += r[0].transcript;
      }
      if (interim) onInterim(interim);
    };
    rec.onerror = (ev) => {
      if (mine !== rec || ev.error === 'aborted') return;
      if (ev.error === 'no-speech' && continuous) return;
      wanted = false;
      onError(ERRORS[ev.error] || 'Speech recognition stopped working. Try again, or use the board or keypad.');
    };
    rec.onend = () => {
      if (mine !== rec) return;
      rec = null;
      if (wanted && continuous) {
        quickEnds = Date.now() - startedAt < 1500 ? quickEnds + 1 : 0;
        if (quickEnds < 4) { setTimeout(() => { if (wanted && !rec) begin(); }, 250); return; }
        onError('Listening kept stopping. Tap the mic to start again.');
      }
      wanted = false;
      onState(false);
    };
    try { rec.start(); } catch {
      rec = null; wanted = false; onState(false);
      onError('Could not start the microphone. Try again.');
    }
  }

  return {
    get listening() { return wanted; },
    start(handsFree) {
      if (!voiceSupported || wanted) return;
      wanted = true; continuous = handsFree; quickEnds = 0;
      begin();
    },
    stop() {
      wanted = false;
      const r = rec;
      rec = null;
      if (r) { try { r.abort(); } catch { /* already stopped */ } }
      onState(false);
    },
  };
}
