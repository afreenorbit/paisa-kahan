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

export function speak(text: string, lang: Lang): Promise<void> {
  return new Promise((resolve) => {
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
export function stopSpeaking() { window.speechSynthesis?.cancel(); }
