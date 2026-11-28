import { useState } from "react";
import { ArrowRight, AudioLines, Check, ChevronDown, CircleHelp, Headphones, LockKeyhole, Mic, PhoneOff, RotateCcw, ShieldCheck, Volume2 } from "lucide-react";
import { api } from "../lib/api";
import { useCall } from "./useCall";
import type { CardColour } from "../lib/api";

const phrases = [
  { title: "T1 · Bank reversal", text: "Kal shaam medical store pe 450 rupaye kate" },
  { title: "T2 · Small refund", text: "Aaj Ravi kirana mein 120 rupaye kate" },
  { title: "T3 · Owner review", text: "Parson Lakshmi mobile shop pe 2400 rupaye kate" },
  { title: "T4 · Successful payment", text: "Kal raat Ganesh bakery mein 450 rupaye diye" },
  { title: "T5 · Bank delay", text: "Ek hafte pehle Ravi kirana pe 300 rupaye kate" },
  { title: "Yes · Confirm", text: "haan" },
  { title: "No · Correct", text: "nahi" },
  { title: "Done · Next step", text: "ho gaya" },
  { title: "Ask for a person", text: "mujhe kisi insaan se baat karni hai" },
];

function timeLabel(seconds: number) { return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`; }

function StatusCard({ colour, title, reply }: { colour: CardColour; title: string; reply: string }) {
  return <div className={`status-card status-${colour}`} aria-live="polite">
    <div className="status-icon">{colour === "green" ? <Check /> : colour === "red" ? <CircleHelp /> : <AudioLines />}</div>
    <div><span className="eyebrow">PAYMENT UPDATE</span><h3>{title}</h3><p>{reply}</p></div>
  </div>;
}

export default function CallerScreen() {
  const params = new URLSearchParams(location.search);
  const demo = params.has("dev");
  const call = useCall({ manual: demo && params.has("manual") });
  const [devOpen, setDevOpen] = useState(false);
  const [confidence, setConfidence] = useState(0.95);
  const active = !["idle", "finished"].includes(call.stage);
  const status = call.stage === "listening" ? "Listening to you" : call.stage === "speaking" ? "Speaking to you" : call.stage === "thinking" ? "Finding your payment" : call.stage === "connecting" ? "Connecting" : call.stage === "finished" ? "Conversation ended" : "Ready when you are";

  return <main className="caller-page">
    <div className="caller-grid">
      <section className="intro-panel">
        <div className="hero-badge"><span className="badge-dot" /> VOICE HELP FOR UPI PAYMENTS</div>
        <h1>Money left your account.<br /><span>Let’s find out where it went.</span></h1>
        <p className="hero-copy">A calm voice to help you understand a stuck payment, get a refund, or take the next step. No reference number needed.</p>
        <div className="promise-list">
          <div><span className="promise-icon"><AudioLines size={20} /></span><span><strong>Just talk naturally</strong><small>Hindi, Kannada, Tamil & English</small></span></div>
          <div><span className="promise-icon"><ShieldCheck size={20} /></span><span><strong>Your money, explained</strong><small>Clear answers in under two minutes</small></span></div>
          <div><span className="promise-icon"><LockKeyhole size={20} /></span><span><strong>Always safe</strong><small>We never ask for your PIN or OTP</small></span></div>
        </div>
        <div className="intro-footer"><div className="avatar-stack"><span>A</span><span>र</span><span>ಕ</span></div><p>Made for the moment when you need a clear answer.</p></div>
      </section>

      <section className="call-panel" aria-label="Voice assistant">
        <div className="call-panel-top"><div className="call-label"><span className="online-dot" /> PAISA KAHAN ASSISTANT</div><div className="call-time">{active ? timeLabel(call.duration) : "VOICE CALL"}</div></div>
        <div className="assistant-portrait"><div className={`portrait-glow ${active ? "is-active" : ""}`}><span className="portrait-center"><AudioLines size={38} strokeWidth={1.8} /></span></div><div className="portrait-caption"><span className={active ? "live-dot" : ""} /> {status}</div></div>

        {call.output && call.output.card !== "neutral" ? <StatusCard colour={call.output.card} title={call.output.cardTitle} reply={call.output.reply} /> :
          <div className="welcome-card"><span className="sparkle">✦</span><h2>{call.stage === "idle" ? "Hello, I’m here to help." : call.output?.reply || "Connecting you..."}</h2><p>{call.stage === "idle" ? "Tap the microphone and tell me what happened to your payment." : "Speak naturally. I’m listening."}</p></div>}

        {call.error && <div className="error-banner" role="alert">{call.error}</div>}
        <div className="call-controls">
          <div className="waveform" aria-hidden="true">{Array.from({ length: 23 }, (_, i) => <i key={i} style={{ height: `${8 + call.waveLevel * (8 + (i * 13) % 27)}px` }} className={call.stage === "listening" ? "wave-on" : ""} />)}</div>
          <button className={`mic-button ${active ? "mic-active" : ""}`} onClick={active ? call.stop : call.start} aria-label={active ? "End conversation" : "Start voice conversation"}>{active ? <PhoneOff size={30} /> : <Mic size={32} />}</button>
          <span className="control-hint">{active ? "Tap to end" : call.stage === "finished" ? "Tap to start again" : "Tap to start speaking"}</span>
          {!call.supported && <span className="browser-hint">For voice input, use Chrome or Edge.</span>}
        </div>
        {call.messages.length > 0 && <details className="conversation"><summary>Conversation <ChevronDown size={16} /></summary><div className="conversation-scroll">{call.messages.map((message) => <div key={message.id} className={`message message-${message.role}`}><span>{message.role === "caller" ? "You" : "Paisa Kahan"}</span><p>{message.text}</p></div>)}</div></details>}
        <div className="call-panel-bottom"><span><Volume2 size={15} /> Answers are spoken aloud</span><span><LockKeyhole size={15} /> No PIN or OTP</span></div>
      </section>
    </div>

    <section id="how-it-works" className="how-section"><div className="section-heading"><span className="eyebrow">SIMPLE BY DESIGN</span><h2>A little clarity goes a long way.</h2></div><div className="steps"><article><span className="step-number">01</span><Headphones size={27} /><h3>Tell us what happened</h3><p>Say the amount, shop, or when you paid. Whatever you remember is enough to begin.</p></article><article><span className="step-number">02</span><AudioLines size={27} /><h3>We check the payment</h3><p>We match your payment and explain what happened in your language.</p></article><article><span className="step-number">03</span><Check size={27} /><h3>Know your next step</h3><p>Hear when money comes back, or get help with a refund or complaint.</p></article></div></section>
    <div className="safety-strip"><ShieldCheck size={21} /><span>Your safety comes first. Never share a UPI PIN, OTP, CVV, or card number with anyone.</span></div>

    {demo && <aside className="dev-panel"><button className="dev-toggle" onClick={() => setDevOpen(!devOpen)}>Demo controls <ChevronDown size={15} /></button>{devOpen && <div className="dev-body"><p>Start a call first, then send a sample phrase.</p><div className="dev-phrases">{phrases.map((phrase) => <button key={phrase.title} disabled={!active} onClick={() => void call.send({ text: phrase.text, confidence })}><span>{phrase.title}</span><ArrowRight size={14} /></button>)}</div><label>Confidence {confidence.toFixed(2)}<input type="range" min="0" max="1" step="0.05" value={confidence} onChange={(event) => setConfidence(Number(event.target.value))} /></label><button className="dev-action" disabled={!active} onClick={() => void call.send({ silence: true })}>Send silence</button><button className="dev-action" onClick={async () => { await apiReset(); call.stop(); }}>Reset demo data <RotateCcw size={14} /></button></div>}</aside>}
  </main>;
}

async function apiReset() { try { await api.reset(); } catch { /* available only when the server enables demo routes */ } }
