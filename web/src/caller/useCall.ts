import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Lang, type TurnOutput } from "../lib/api";
import { createRecognition, locale, speak, stopSpeaking, type Recognition } from "../lib/speech";

export type CallStage = "idle" | "connecting" | "speaking" | "listening" | "thinking" | "finished";
export interface Message { id: number; role: "assistant" | "caller"; text: string }

export function useCall({ manual = false }: { manual?: boolean } = {}) {
  const [stage, setStage] = useState<CallStage>("idle");
  const [output, setOutput] = useState<TurnOutput | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [lang, setLang] = useState<Lang>("hi");
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [waveLevel, setWaveLevel] = useState(0);
  const [supported] = useState(() => !!createRecognition());
  const [serverStt, setServerStt] = useState(false);
  const session = useRef<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const visualStream = useRef<MediaStream | null>(null);
  const visualContext = useRef<AudioContext | null>(null);
  const visualFrame = useRef<number>(0);
  const silenceTimer = useRef<number | null>(null);
  const epoch = useRef(0);
  const active = useRef(false);
  const processing = useRef(false);
  const startedAt = useRef(0);
  const messageId = useRef(0);
  const scripted = useRef(false);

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
    if (recorder.current?.state === "recording") recorder.current.stop();
    recorder.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    cancelAnimationFrame(visualFrame.current);
    visualStream.current?.getTracks().forEach((track) => track.stop());
    visualStream.current = null;
    void visualContext.current?.close();
    visualContext.current = null;
    setWaveLevel(0);
    stopSpeaking();
    setStage((current) => current === "idle" ? "idle" : "finished");
  }, []);

  const record = useCallback(async (onAudio: (audio: Blob) => Promise<void>, onSilence: () => Promise<void>, token: number) => {
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!active.current || epoch.current !== token) { media.getTracks().forEach((track) => track.stop()); return; }
      stream.current = media;
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
      const instance = new MediaRecorder(media, { mimeType: mime });
      recorder.current = instance;
      const chunks: Blob[] = [];
      let speechAt = 0;
      let lastLoudAt = 0;
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(media).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let frame = 0;
      instance.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      instance.onstop = () => {
        cancelAnimationFrame(frame);
        clearTimer();
        void context.close();
        media.getTracks().forEach((track) => track.stop());
        stream.current = null;
        setWaveLevel(0);
        if (!active.current || epoch.current !== token || processing.current) return;
        processing.current = true;
        if (!speechAt) void onSilence();
        else void onAudio(new Blob(chunks, { type: mime }));
      };
      const started = performance.now();
      const sample = () => {
        if (instance.state !== "recording") return;
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const value of samples) energy += ((value - 128) / 128) ** 2;
        const loud = Math.sqrt(energy / samples.length) > 0.04;
        setWaveLevel(Math.min(1, Math.sqrt(energy / samples.length) * 8));
        const now = performance.now();
        if (loud) { if (!speechAt) speechAt = now; lastLoudAt = now; }
        if ((!speechAt && now - started >= 8000) || (speechAt && now - lastLoudAt >= 1200) || now - started >= 20000) instance.stop();
        else frame = requestAnimationFrame(sample);
      };
      setStage("listening");
      instance.start(250);
      frame = requestAnimationFrame(sample);
    } catch {
      setError("Microphone access is blocked. Allow microphone access, then try again.");
      stop();
    }
  }, [stop]);

  const startVisual = useCallback(async (token: number) => {
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (epoch.current !== token || !active.current) { media.getTracks().forEach((track) => track.stop()); return; }
      visualStream.current = media;
      const context = new AudioContext();
      visualContext.current = context;
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(media).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const sample = () => {
        if (epoch.current !== token || !active.current || !visualStream.current) return;
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const value of samples) energy += ((value - 128) / 128) ** 2;
        setWaveLevel(Math.min(1, Math.sqrt(energy / samples.length) * 8));
        visualFrame.current = requestAnimationFrame(sample);
      };
      visualFrame.current = requestAnimationFrame(sample);
    } catch { /* recognition can still work without a visual analyser */ }
  }, []);

  const listen = useCallback((turn: (input: { text?: string; confidence?: number; language?: string; silence?: boolean }) => Promise<void>, currentLang: Lang, token: number) => {
    if (!active.current || epoch.current !== token) return;
    setStage("listening");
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
    try { instance.start(); } catch { setError("Could not start the microphone. Please try again."); stop(); return; }
    void startVisual(token);
    silenceTimer.current = window.setTimeout(() => {
      if (processing.current || !active.current || epoch.current !== token) return;
      processing.current = true;
      instance.onend = null;
      instance.abort();
      void turn({ silence: true });
    }, 8000);
  }, [startVisual, stop]);

  const handleOutput = useCallback(async (next: TurnOutput, token: number, turn: (input: { text?: string; confidence?: number; language?: string; silence?: boolean }) => Promise<void>) => {
    if (epoch.current !== token) return;
    setOutput(next);
    setLang(next.lang);
    addMessage("caller", next.transcript);
    addMessage("assistant", next.reply);
    setStage("speaking");
    await speak(next.reply, next.lang, next.audio);
    if (epoch.current !== token) return;
    processing.current = false;
    if (next.ended) { active.current = false; setStage("finished"); return; }
    if (manual || scripted.current) { setStage("listening"); return; }
    if (serverStt) void record(async (audio) => {
      const id = session.current;
      if (!id || !active.current) return;
      setStage("thinking");
      try { await handleOutput(await api.audioTurn(id, audio), token, turn); }
      catch { setServerStt(false); processing.current = false; listen(turn, next.lang, token); }
    }, () => turn({ silence: true }), token);
    else listen(turn, next.lang, token);
  }, [listen, manual, record, serverStt]);

  const send = useCallback(async (input: { text?: string; confidence?: number; language?: string; silence?: boolean }) => {
    const id = session.current;
    const token = epoch.current;
    if (!id || !active.current) return;
    processing.current = true;
    clearTimer();
    cancelAnimationFrame(visualFrame.current);
    visualStream.current?.getTracks().forEach((track) => track.stop());
    visualStream.current = null;
    void visualContext.current?.close();
    visualContext.current = null;
    setWaveLevel(0);
    if (recognition.current) recognition.current.onend = null;
    recognition.current?.abort();
    if (recorder.current?.state === "recording") recorder.current.stop();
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

  const start = useCallback(async (startLang?: Lang) => {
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
      const response = await api.start(undefined, startLang);
      if (epoch.current !== token) return;
      session.current = response.sessionId;
      await handleOutput(response, token, send);
    } catch (cause) {
      if (epoch.current === token) {
        setError(cause instanceof Error ? cause.message : "Could not connect. Try again.");
        stop();
      }
    }
  }, [handleOutput, send, stop]);

  /** Plays a scripted call (story mode): real server replies and voice, caller lines typed in. */
  const play = useCallback(async (lines: string[], startLang?: Lang) => {
    scripted.current = true;
    try {
      await start(startLang);
      for (const line of lines) {
        if (!active.current) return;
        await new Promise((resolve) => window.setTimeout(resolve, 700));
        if (!active.current) return;
        await send({ text: line, confidence: 0.95 });
      }
    } finally { scripted.current = false; }
  }, [send, start]);

  useEffect(() => { void api.health().then((health) => setServerStt(health.serverStt)).catch(() => {}); }, []);
  useEffect(() => {
    if (stage === "idle" || stage === "finished") return;
    const interval = window.setInterval(() => setDuration(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => window.clearInterval(interval);
  }, [stage]);
  useEffect(() => () => { epoch.current++; clearTimer(); recognition.current?.abort(); if (recorder.current?.state === "recording") recorder.current.stop(); stream.current?.getTracks().forEach((track) => track.stop()); cancelAnimationFrame(visualFrame.current); visualStream.current?.getTracks().forEach((track) => track.stop()); void visualContext.current?.close(); stopSpeaking(); }, []);

  return { stage, output, messages, lang, error, duration, waveLevel, supported: supported || serverStt, start, stop, send, play };
}
