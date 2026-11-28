import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Lang, type TurnOutput } from "../lib/api";
import { createRecognition, locale, speak, stopSpeaking, type Recognition } from "../lib/speech";

export type CallStage = "idle" | "connecting" | "speaking" | "listening" | "thinking" | "finished";
export interface Message { id: number; role: "assistant" | "caller"; text: string }

export function useCall() {
  const [stage, setStage] = useState<CallStage>("idle");
  const [output, setOutput] = useState<TurnOutput | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [lang, setLang] = useState<Lang>("hi");
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [supported] = useState(() => !!createRecognition());
  const session = useRef<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const silenceTimer = useRef<number | null>(null);
  const epoch = useRef(0);
  const active = useRef(false);
  const processing = useRef(false);
  const startedAt = useRef(0);
  const messageId = useRef(0);

  const clearTimer = () => { if (silenceTimer.current !== null) window.clearTimeout(silenceTimer.current); silenceTimer.current = null; };
  const addMessage = (role: Message["role"], text: string) => {
    if (text) setMessages((items) => [...items, { id: ++messageId.current, role, text }]);
  };

  const stop = useCallback(() => {
    epoch.current++;
    active.current = false;
    processing.current = false;
    clearTimer();
    recognition.current?.abort();
    recognition.current = null;
    stopSpeaking();
    setStage((current) => current === "idle" ? "idle" : "finished");
  }, []);

  const listen = useCallback((turn: (input: { text?: string; confidence?: number; language?: string; silence?: boolean }) => Promise<void>, currentLang: Lang, token: number) => {
    if (!active.current || epoch.current !== token) return;
    const instance = createRecognition();
    if (!instance) { setError("Voice recognition is unavailable here. Open this page in Chrome or use the demo panel."); return; }
    recognition.current = instance;
    instance.lang = locale[currentLang];
    instance.continuous = false;
    instance.interimResults = false;
    instance.onresult = (event) => {
      const result = event.results[event.results.length - 1];
      if (!result?.isFinal || processing.current || epoch.current !== token) return;
      processing.current = true;
      clearTimer();
      instance.onend = null;
      instance.stop();
      void turn({ text: result[0].transcript, confidence: result[0].confidence || 0.75, language: instance.lang });
    };
    instance.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        clearTimer();
        setError("Microphone access is blocked. Allow microphone access, then try again.");
        stop();
      }
    };
    instance.onend = () => {
      if (active.current && !processing.current && epoch.current === token) {
        try { instance.start(); } catch { /* silence timer remains active */ }
      }
    };
    setStage("listening");
    try { instance.start(); } catch { setError("Could not start the microphone. Please try again."); stop(); return; }
    silenceTimer.current = window.setTimeout(() => {
      if (processing.current || !active.current || epoch.current !== token) return;
      processing.current = true;
      instance.onend = null;
      instance.abort();
      void turn({ silence: true });
    }, 8000);
  }, [stop]);

  const handleOutput = useCallback(async (next: TurnOutput, token: number, turn: (input: { text?: string; confidence?: number; language?: string; silence?: boolean }) => Promise<void>) => {
    if (epoch.current !== token) return;
    setOutput(next);
    setLang(next.lang);
    addMessage("caller", next.transcript);
    addMessage("assistant", next.reply);
    setStage("speaking");
    await speak(next.reply, next.lang);
    if (epoch.current !== token) return;
    processing.current = false;
    if (next.ended) { active.current = false; setStage("finished"); return; }
    listen(turn, next.lang, token);
  }, [listen]);

  const send = useCallback(async (input: { text?: string; confidence?: number; language?: string; silence?: boolean }) => {
    const id = session.current;
    const token = epoch.current;
    if (!id || !active.current) return;
    clearTimer();
    recognition.current?.abort();
    setStage("thinking");
    try {
      const next = await api.turn(id, input);
      await handleOutput(next, token, send);
    } catch (cause) {
      if (epoch.current === token) {
        setError(cause instanceof Error ? cause.message : "Could not reach the server. Try again.");
        stop();
      }
    }
  }, [handleOutput, stop]);

  const start = useCallback(async () => {
    stopSpeaking();
    clearTimer();
    recognition.current?.abort();
    const token = ++epoch.current;
    active.current = true;
    processing.current = false;
    session.current = null;
    startedAt.current = Date.now();
    setDuration(0);
    setMessages([]);
    setOutput(null);
    setError(null);
    setStage("connecting");
    try {
      const response = await api.start();
      if (epoch.current !== token) return;
      session.current = response.sessionId;
      await handleOutput(response.output, token, send);
    } catch (cause) {
      if (epoch.current === token) {
        setError(cause instanceof Error ? cause.message : "Could not connect. Try again.");
        stop();
      }
    }
  }, [handleOutput, send, stop]);

  useEffect(() => {
    if (stage === "idle" || stage === "finished") return;
    const interval = window.setInterval(() => setDuration(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => window.clearInterval(interval);
  }, [stage]);
  useEffect(() => () => { epoch.current++; clearTimer(); recognition.current?.abort(); stopSpeaking(); }, []);

  return { stage, output, messages, lang, error, duration, supported, start, stop, send };
}
