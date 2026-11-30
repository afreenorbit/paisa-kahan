import { useRef, useState } from "react";
import { ArrowRight, AudioLines, Play, Square, Check, ChevronDown, CircleHelp, Headphones, LockKeyhole, Mic, PhoneOff, RotateCcw, ShieldCheck, Volume2 } from "lucide-react";
import { api } from "../lib/api";
import { useCall } from "./useCall";
import type { CardColour, Lang } from "../lib/api";
import { useCardPop, useHeroMotion, useScrollInk, useTicker } from "../lib/motion";

const phrases = [
  // Story scenes used in the demo video; each one plays out on the seeded payments.
  { title: "Sunita · Hindi · ₹450 medical store", text: "Kal shaam medical store pe saade chaar sau rupaye kate, par dukaan wale bol rahe hain paisa nahi aaya" },
  { title: "Murugan · Tamil · ₹120 kirana", text: "இன்னைக்கு காலையில ரவி கிராணால 120 ரூபாய் போச்சு, சாமான் கிடைக்கல" },
  { title: "Ramesh · Kannada · ₹2,400 phone", text: "ಮೊನ್ನೆ ಲಕ್ಷ್ಮಿ ಮೊಬೈಲ್ಸ್ ಅಲ್ಲಿ 2400 ರೂಪಾಯಿ ಕಟ್ ಆಯ್ತು, ಫೋನ್ ಸಿಗಲಿಲ್ಲ" },
  { title: "Dadi · Safety · says her PIN", text: "Beta mera UPI PIN hai 4 7 2 9, ab paisa wapas kar do" },
  { title: "Yes · Tamil / Kannada", text: "ஆமா" },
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

// Public story mode: each caller's real call, replayed with one tap (no microphone needed).
const stories: { id: string; name: string; initial: string; who: string; lang: Lang; langLabel: string; tone: string; amount: string; problem: string; outcome: string; lines: string[]; said: string }[] = [
  { id: "sunita", name: "Sunita", initial: "सु", who: "Homemaker, first-time UPI user", lang: "hi", langLabel: "हिंदी · Hindi", tone: "mint", amount: "₹450", problem: "Money cut at Shree Medical. The shop says it never arrived.", outcome: "Hears her money is safe, the date it returns, and not to pay again.", said: "“Yesterday evening ₹450 was cut at the medical store, but the shop says it never came.”", lines: [phrases[0].text, "haan"] },
  { id: "murugan", name: "Murugan", initial: "மு", who: "Auto driver, Chennai", lang: "ta", langLabel: "தமிழ் · Tamil", tone: "lilac", amount: "₹120", problem: "Paid at Ravi Kirana, the order failed, no groceries.", outcome: "Gets ₹120 refunded during the call.", said: "“This morning ₹120 went at Ravi Kirana and I didn’t get my things.”", lines: [phrases[1].text, "ஆமா"] },
  { id: "ramesh", name: "Ramesh", initial: "ರ", who: "Delivery rider, Bengaluru", lang: "kn", langLabel: "ಕನ್ನಡ · Kannada", tone: "yellow", amount: "₹2,400", problem: "Paid for a phone at Lakshmi Mobiles. The order failed.", outcome: "Case goes to the shop owner, who approves the refund in one tap.", said: "“Day before yesterday ₹2,400 was cut at Lakshmi Mobiles and I didn’t get the phone.”", lines: [phrases[2].text, "ಹೌದು"] },
  { id: "dadi", name: "Kamla Dadi", initial: "क", who: "Retired teacher, 74", lang: "hi", langLabel: "हिंदी · Hindi", tone: "rose", amount: "PIN", problem: "Starts reading out her UPI PIN to get help.", outcome: "Stopped mid-sentence. The digits are never stored.", said: "“Beta, my UPI PIN is 4 7 2 9, now give my money back.”", lines: [phrases[3].text] },
];

function timeLabel(seconds: number) { return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`; }

function StatusCard({ colour, title, reply }: { colour: CardColour; title: string; reply: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useCardPop(ref, `${colour}${title}`);
  return <div ref={ref} className={`status-card status-${colour}`} aria-live="polite">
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
  const [playing, setPlaying] = useState<string | null>(null);
  const playStory = async (story: (typeof stories)[number]) => {
    if (playing === story.id) { call.stop(); setPlaying(null); return; }
    call.stop();
    setPlaying(story.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
    await apiReset();
    try { await call.play(story.lines, story.lang); } finally { setPlaying((id) => (id === story.id ? null : id)); }
  };
  const active = !["idle", "finished"].includes(call.stage);
  const heroRef = useRef<HTMLDivElement>(null);
  const howRef = useRef<HTMLElement>(null);
  const tickerRef = useRef<HTMLDivElement>(null);
  useHeroMotion(heroRef);
  useScrollInk(howRef);
  useTicker(tickerRef);
  const status = call.stage === "listening" ? "Listening to you" : call.stage === "speaking" ? "Speaking to you" : call.stage === "thinking" ? "Finding your payment" : call.stage === "connecting" ? "Connecting" : call.stage === "finished" ? "Conversation ended" : "Ready when you are";

  return <main className="caller-page">
    <div className="caller-grid" ref={heroRef}>
      <section className="intro-panel">
        <div className="hero-badge"><span className="badge-dot" /> VOICE HELP FOR UPI PAYMENTS</div>
        <h1 aria-label="Money left your account. Let’s find out where it went.">
          <span className="hero-mask" aria-hidden="true"><span className="hero-line">Money left your account.</span></span>
          <span className="hero-mask" aria-hidden="true"><span className="hero-line">Let’s <span className="filler">um,<i className="filler-strike" /></span>find out</span></span>
          <span className="hero-mask" aria-hidden="true"><span className="hero-line"><em>where it went.</em></span></span>
        </h1>
        <span className="filler-note" aria-hidden="true">Filler removed</span>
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
          <button className={`mic-button ${active ? "mic-active" : ""}`} onClick={active ? call.stop : () => void call.start()} aria-label={active ? "End conversation" : "Start voice conversation"}>{active ? <PhoneOff size={30} /> : <Mic size={32} />}</button>
          <span className="control-hint">{active ? "Tap to end" : call.stage === "finished" ? "Tap to start again" : "Tap to start speaking"}</span>
          {!call.supported && <span className="browser-hint">For voice input, use Chrome or Edge.</span>}
        </div>
        {call.messages.length > 0 && <details className="conversation"><summary>Conversation <ChevronDown size={16} /></summary><div className="conversation-scroll">{call.messages.map((message) => <div key={message.id} className={`message message-${message.role}`}><span>{message.role === "caller" ? "You" : "Paisa Kahan"}</span><p>{message.text}</p></div>)}</div></details>}
        <div className="call-panel-bottom"><span><Volume2 size={15} /> Answers are spoken aloud</span><span><LockKeyhole size={15} /> No PIN or OTP</span></div>
      </section>
    </div>

    <section id="meet-the-callers" className="stories-section"><div className="section-heading"><span className="eyebrow">Try it without a microphone</span><h2>Meet the callers. <em>Hear their calls.</em></h2><p className="stories-lead">Four real situations, played through the live assistant with real voices. Tap a caller to hear the whole call.</p></div>
      <div className="story-grid">{stories.map((story) => <article key={story.id} className={`story-card tone-${story.tone} ${playing === story.id ? "is-playing" : ""}`}>
        <div className="story-top"><span className="story-avatar">{story.initial}</span><div><h3>{story.name}</h3><small>{story.who}</small></div><span className="story-amount">{story.amount}</span></div>
        <span className="story-lang">{story.langLabel}</span>
        <p className="story-problem">{story.problem}</p>
        <p className="story-said">{story.said}</p>
        <p className="story-outcome"><Check size={15} /> {story.outcome}</p>
        <button className="story-play" onClick={() => void playStory(story)}>{playing === story.id ? <><Square size={15} /> Stop</> : <><Play size={15} /> Play {story.name}’s call</>}</button>
      </article>)}</div>
    </section>

    <section id="how-it-works" className="how-section" ref={howRef}><div className="section-heading"><span className="eyebrow">How a call goes</span><h2 className="ink-heading" aria-label="Tell it the way you’d tell a friend. We’ll find the payment."><span aria-hidden="true"><span className="ink-word">Tell</span> <span className="ink-word">it</span> <span className="ink-word">the</span> <span className="ink-word">way</span> <span className="ink-word">you’d</span> <span className="ink-word">tell</span> <span className="ink-word">a</span> <span className="ink-word">friend.</span> <span className="ink-word">We’ll</span> <span className="ink-word">find</span> <span className="ink-word">the</span> <span className="ink-word">payment.</span></span></h2></div><div className="steps"><article><span className="step-sign"><span className="step-number">1</span>You speak</span><Headphones size={27} /><h3>Tell us what happened</h3><p>Say the amount, the shop, or roughly when you paid. Whatever you remember is enough to begin.</p></article><article><span className="step-sign"><span className="step-number">2</span>We check</span><AudioLines size={27} /><h3>We find the payment</h3><p>We match it against your last ten days of payments and explain what happened in your language.</p></article><article><span className="step-sign"><span className="step-number">3</span>You know</span><Check size={27} /><h3>Hear your next step</h3><p>When the money comes back, a refund on the call, or a person who will call you back.</p></article></div></section>
    <div className="safety-ticker" ref={tickerRef}><p className="sr-only">Your safety comes first. Never share a UPI PIN, OTP, CVV, or card number with anyone.</p><div className="ticker-track" aria-hidden="true">{[0, 1].map((copy) => <span key={copy} className="ticker-set">{["Never share your UPI PIN", "We never ask for an OTP", "No reference number needed", "हिंदी · ಕನ್ನಡ · தமிழ் · English", "Answers in under two minutes"].map((item) => <span key={item}><ShieldCheck size={18} />{item}</span>)}</span>)}</div></div>

    {demo && <aside className="dev-panel"><button className="dev-toggle" onClick={() => setDevOpen(!devOpen)}>Demo controls <ChevronDown size={15} /></button>{devOpen && <div className="dev-body"><p>Start a call first, then send a sample phrase.</p><div className="dev-phrases">{phrases.map((phrase) => <button key={phrase.title} disabled={!active} onClick={() => void call.send({ text: phrase.text, confidence })}><span>{phrase.title}</span><ArrowRight size={14} /></button>)}</div><label>Confidence {confidence.toFixed(2)}<input type="range" min="0" max="1" step="0.05" value={confidence} onChange={(event) => setConfidence(Number(event.target.value))} /></label><button className="dev-action" disabled={!active} onClick={() => void call.send({ silence: true })}>Send silence</button><button className="dev-action" onClick={async () => { await apiReset(); call.stop(); }}>Reset demo data <RotateCcw size={14} /></button></div>}</aside>}
  </main>;
}

async function apiReset() { try { await api.reset(); } catch { /* available only when the server enables demo routes */ } }
