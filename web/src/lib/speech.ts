import type { Lang } from "./api";

export const locale: Record<Lang, string> = { hi: "hi-IN", kn: "kn-IN", ta: "ta-IN", en: "en-IN" };

interface SpeechResult { isFinal: boolean; 0: { transcript: string; confidence: number } }
interface SpeechEvent { results: ArrayLike<SpeechResult> }
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

export function createRecognition(): Recognition | null {
  const w = window as RecognitionWindow;
  const Constructor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return Constructor ? new Constructor() : null;
}

let playing: HTMLAudioElement | null = null;
export function speak(text: string, lang: Lang, audio?: { base64: string; mime: string } | null): Promise<void> {
  return new Promise((resolve) => {
    if (audio?.base64) {
      const player = new Audio(`data:${audio.mime};base64,${audio.base64}`);
      playing = player;
      player.onended = () => { playing = null; resolve(); };
      player.onerror = () => { playing = null; void speak(text, lang).then(resolve); };
      void player.play().catch(() => { playing = null; void speak(text, lang).then(resolve); });
      return;
    }
    if (!window.speechSynthesis) { resolve(); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale[lang];
    utterance.rate = 0.85;
    utterance.pitch = 1;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

// No unredacted interim or final speech text is rendered in the browser.
export function stopSpeaking() { if (playing) { playing.pause(); playing = null; } window.speechSynthesis?.cancel(); }
