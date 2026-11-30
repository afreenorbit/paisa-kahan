import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, AudioLines, Check, ChevronDown, CircleAlert, Clock3, Globe, LockKeyhole, Mic, PhoneOff, Play, RotateCcw, ShieldCheck, Square, Store } from "lucide-react";
import { api } from "../lib/api";
import { useCall } from "./useCall";
import type { CardColour, Lang } from "../lib/api";
import { useCardPop, useHeroMotion } from "../lib/motion";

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
const stories: { id: string; name: string; initial: string; who: string; lang: Lang; langLabel: string; tone: string; amount: string; shop: string; problem: string; outcome: string; stamp: string; lines: string[]; said: string }[] = [
  { id: "sunita", name: "Sunita", initial: "सु", who: "Homemaker · first-time UPI user", lang: "hi", langLabel: "हिंदी", tone: "safe", amount: "₹450", shop: "Shree Medical", problem: "Money cut. Shop says it never arrived.", outcome: "Her money is safe, back by 4 Dec. Don’t pay again.", stamp: "Safe", said: "“Kal shaam medical store pe saade chaar sau kate…”", lines: [phrases[0].text, "haan"] },
  { id: "murugan", name: "Murugan", initial: "மு", who: "Auto driver · Chennai", lang: "ta", langLabel: "தமிழ்", tone: "safe", amount: "₹120", shop: "Ravi Kirana", problem: "Shop got the money, but the order failed.", outcome: "₹120 refunded while he is still on the call.", stamp: "Refunded", said: "“இன்னைக்கு காலையில 120 ரூபாய் போச்சு…”", lines: [phrases[1].text, "ஆமா"] },
  { id: "ramesh", name: "Ramesh", initial: "ರ", who: "Delivery rider · Bengaluru", lang: "kn", langLabel: "ಕನ್ನಡ", tone: "wait", amount: "₹2,400", shop: "Lakshmi Mobiles", problem: "Paid for a phone. The order failed.", outcome: "Sent to the shop owner, who refunds in one tap.", stamp: "With owner", said: "“ಮೊನ್ನೆ 2400 ರೂಪಾಯಿ ಕಟ್ ಆಯ್ತು…”", lines: [phrases[2].text, "ಹೌದು"] },
  { id: "dadi", name: "Kamla Dadi", initial: "क", who: "Retired teacher · 74", lang: "hi", langLabel: "हिंदी", tone: "stop", amount: "PIN", shop: "Any shop", problem: "Starts reading out her UPI PIN for help.", outcome: "Stopped mid-sentence. The digits are never stored.", stamp: "Stopped", said: "“Beta, mera UPI PIN hai 4, 7…”", lines: [phrases[3].text] },
];

const LANGS: { id: Lang; native: string; hello: string; name: string }[] = [
  { id: "hi", native: "हिंदी", hello: "नमस्ते", name: "Hindi" },
  { id: "ta", native: "தமிழ்", hello: "வணக்கம்", name: "Tamil" },
  { id: "kn", native: "ಕನ್ನಡ", hello: "ನಮಸ್ಕಾರ", name: "Kannada" },
  { id: "en", native: "English", hello: "Hello", name: "English" },
];

type Copy = { calm: string; say: string; chips: [string, string, string]; example: string; safety: string; start: string; mic: string; change: string; listening: string; speaking: string; thinking: string; connecting: string; ended: string; end: string; again: string; you: string };
const T: Record<Lang, Copy> = {
  hi: { calm: "घबराइए मत। बस बताइए क्या हुआ।", say: "इनमें से जो याद हो, बताइए", chips: ["कितने रुपये", "किस दुकान पे", "कब"], example: "जैसे: “कल शाम मेडिकल स्टोर पे 450 रुपये कटे”", safety: "हम कभी PIN या OTP नहीं पूछेंगे।", start: "बोलना शुरू करें", mic: "फ़ोन माइक की अनुमति माँगेगा। Allow दबाइए।", change: "भाषा बदलें", listening: "सुन रहे हैं…", speaking: "बता रहे हैं…", thinking: "आपका पेमेंट ढूँढ रहे हैं…", connecting: "जोड़ रहे हैं…", ended: "बात पूरी हुई", end: "कॉल खत्म करें", again: "फिर से शुरू करें", you: "आपने कहा" },
  ta: { calm: "பதற வேண்டாம். என்ன ஆச்சுன்னு சொல்லுங்க.", say: "ஞாபகம் இருக்கறத சொல்லுங்க", chips: ["எவ்வளவு ரூபாய்", "எந்த கடை", "எப்போ"], example: "உதாரணம்: “இன்னைக்கு ரவி கடையில 120 ரூபாய் போச்சு”", safety: "நாங்க PIN அல்லது OTP கேட்கவே மாட்டோம்.", start: "பேச ஆரம்பிங்க", mic: "மைக் அனுமதி கேட்கும். Allow அழுத்துங்க.", change: "மொழியை மாற்று", listening: "கேட்டுக்கிட்டு இருக்கோம்…", speaking: "சொல்லிக்கிட்டு இருக்கோம்…", thinking: "உங்க பேமெண்ட்டை தேடுறோம்…", connecting: "இணைக்கிறோம்…", ended: "அழைப்பு முடிந்தது", end: "அழைப்பை முடி", again: "மீண்டும் தொடங்கு", you: "நீங்க சொன்னது" },
  kn: { calm: "ಗಾಬರಿ ಆಗಬೇಡಿ. ಏನಾಯ್ತು ಅಂತ ಹೇಳಿ.", say: "ನೆನಪಿರೋದನ್ನ ಹೇಳಿ", chips: ["ಎಷ್ಟು ರೂಪಾಯಿ", "ಯಾವ ಅಂಗಡಿ", "ಯಾವಾಗ"], example: "ಉದಾ: “ಮೊನ್ನೆ ಲಕ್ಷ್ಮಿ ಮೊಬೈಲ್ಸ್‌ನಲ್ಲಿ 2400 ರೂಪಾಯಿ ಕಟ್ ಆಯ್ತು”", safety: "ನಾವು ಯಾವತ್ತೂ PIN ಅಥವಾ OTP ಕೇಳಲ್ಲ.", start: "ಮಾತಾಡೋಕೆ ಶುರು ಮಾಡಿ", mic: "ಮೈಕ್ ಅನುಮತಿ ಕೇಳುತ್ತೆ. Allow ಒತ್ತಿ.", change: "ಭಾಷೆ ಬದಲಿಸಿ", listening: "ಕೇಳ್ತಾ ಇದ್ದೀವಿ…", speaking: "ಹೇಳ್ತಾ ಇದ್ದೀವಿ…", thinking: "ನಿಮ್ಮ ಪೇಮೆಂಟ್ ಹುಡುಕ್ತಾ ಇದ್ದೀವಿ…", connecting: "ಸಂಪರ್ಕಿಸುತ್ತಿದ್ದೇವೆ…", ended: "ಕರೆ ಮುಗಿಯಿತು", end: "ಕರೆ ಮುಗಿಸಿ", again: "ಮತ್ತೆ ಶುರು ಮಾಡಿ", you: "ನೀವು ಹೇಳಿದ್ದು" },
  en: { calm: "Don’t worry. Just tell us what happened.", say: "Say whatever you remember", chips: ["How much", "Which shop", "When"], example: "Like: “₹450 was cut at the medical store last evening”", safety: "We will never ask for your PIN or OTP.", start: "Tap and speak", mic: "Your phone will ask to use the mic. Tap Allow.", change: "Change language", listening: "Listening…", speaking: "Speaking…", thinking: "Finding your payment…", connecting: "Connecting…", ended: "Call ended", end: "End call", again: "Start again", you: "You said" },
};

const stampFor: Record<CardColour, string> = { green: "Sorted", amber: "Next step", red: "Stop", neutral: "" };

function timeLabel(seconds: number) { return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`; }
const readLang = (): Lang | null => { try { const v = localStorage.getItem("pk-lang"); return LANGS.some((l) => l.id === v) ? (v as Lang) : null; } catch { return null; } };

function ResultReceipt({ colour, title, reply }: { colour: CardColour; title: string; reply: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useCardPop(ref, `${colour}${title}`);
  return <div ref={ref} className={`pk-receipt status-${colour}`} aria-live="polite">
    <div className="pk-receipt-head"><span className="pk-receipt-icon">{colour === "green" ? <Check size={20} /> : colour === "red" ? <CircleAlert size={20} /> : <Clock3 size={20} />}</span><h3>{title}</h3><span className="pk-stamp">{stampFor[colour]}</span></div>
    <p>{reply}</p>
  </div>;
}

export default function CallerScreen() {
  const params = new URLSearchParams(location.search);
  const demo = params.has("dev");
  const call = useCall({ manual: demo && params.has("manual") });
  const [lang, setLang] = useState<Lang | null>(() => (demo ? readLang() ?? "hi" : readLang()));
  const [devOpen, setDevOpen] = useState(false);
  const [confidence, setConfidence] = useState(0.95);
  const [playing, setPlaying] = useState<string | null>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  useHeroMotion(heroRef);
  useEffect(() => { try { if (lang) localStorage.setItem("pk-lang", lang); } catch { /* per-device convenience only */ } }, [lang]);

  const active = !["idle", "finished"].includes(call.stage);
  const t = T[(active || call.stage === "finished") && call.output ? call.output.lang : lang ?? "en"];
  const step = !lang && !active ? 1 : call.output && call.output.card !== "neutral" ? 3 : 2;
  const lastCaller = [...call.messages].reverse().find((m) => m.role === "caller" && m.text && !/^\(/.test(m.text));
  const statusText = call.stage === "listening" ? t.listening : call.stage === "speaking" ? t.speaking : call.stage === "thinking" ? t.thinking : call.stage === "connecting" ? t.connecting : t.ended;

  const begin = () => void call.start(lang ?? undefined);
  const playStory = async (story: (typeof stories)[number]) => {
    if (playing === story.id) { call.stop(); setPlaying(null); return; }
    call.stop();
    setPlaying(story.id);
    document.getElementById("helpline")?.scrollIntoView({ behavior: "smooth", block: "center" });
    await apiReset();
    try { await call.play(story.lines, story.lang); } finally { setPlaying((id) => (id === story.id ? null : id)); }
  };

  return <main className="pk-page">
    <section className="pk-hero" ref={heroRef}>
      <div className="pk-hero-copy">
        <span className="pk-kicker"><span className="pk-dot" /> For UPI payments that went missing</span>
        <h1><span className="pk-line">Paid at the counter.</span> <span className="pk-line">Shop says <mark>not received</mark>?</span></h1>
        <p className="pk-lead">Don’t pay again yet.</p>
        <p className="pk-sub">Call Paisa Kahan and say what happened in your own words, in Hindi, Tamil, Kannada or English. In about two minutes you’ll know where your money is, when it comes back, and what to do next.</p>

        <div className="pk-slips" aria-label="Example: a ₹450 payment the shop did not receive, explained as safe and returning by 4 December">
          <div className="pk-slip pk-slip-bank">
            <span className="pk-slip-from">Bank SMS · 7:40 pm</span>
            <strong>₹450 debited</strong>
            <span>to SHREE MEDICAL · UPI</span>
            <span className="pk-slip-stamp pk-stamp-bad">Shop: not received</span>
          </div>
          <ArrowRight className="pk-slip-arrow" size={28} />
          <div className="pk-slip pk-slip-answer">
            <span className="pk-slip-from">Paisa Kahan · 1 min 48 s</span>
            <strong>Your ₹450 is safe</strong>
            <span>Bank returns it by 4 Dec</span>
            <span className="pk-slip-stamp pk-stamp-good">Don’t pay again</span>
          </div>
        </div>

        <ul className="pk-trust">
          <li><Store size={18} /> No app. No reference number.</li>
          <li><Globe size={18} /> हिंदी · தமிழ் · ಕನ್ನಡ · English</li>
          <li><LockKeyhole size={18} /> Never asks your PIN or OTP</li>
        </ul>
      </div>

      <section id="helpline" className="pk-phone" aria-label="Paisa Kahan voice helpline">
        <header className="pk-phone-top"><span><span className={`pk-dot ${active ? "is-live" : ""}`} /> Paisa Kahan helpline</span><span className="pk-mono">{active ? timeLabel(call.duration) : "Free · 2 min"}</span></header>
        <ol className="pk-steps" aria-label="Steps">{["Language", "Speak", "Your answer"].map((label, i) => <li key={label} className={step === i + 1 ? "is-now" : step > i + 1 ? "is-done" : ""}><span>{step > i + 1 ? <Check size={12} /> : i + 1}</span>{label}</li>)}</ol>

        <div className="pk-phone-body">
          {!active && call.stage !== "finished" && !lang && <div className="pk-onb">
            <h2>Which language do you speak?</h2>
            <p className="pk-onb-native">आप कौन सी भाषा बोलते हैं? · நீங்க எந்த மொழி பேசுவீங்க? · ನೀವು ಯಾವ ಭಾಷೆ ಮಾತಾಡ್ತೀರಾ?</p>
            <div className="pk-langs">{LANGS.map((l) => <button key={l.id} className="pk-lang" onClick={() => setLang(l.id)}><b>{l.native}</b><small>{l.hello}{l.id !== "en" ? ` · ${l.name}` : ""}</small></button>)}</div>
          </div>}

          {!active && call.stage !== "finished" && lang && <div className="pk-onb pk-ready">
            <h2>{t.calm}</h2>
            <p className="pk-say">{t.say}</p>
            <div className="pk-chips">{t.chips.map((c) => <span key={c}>{c}</span>)}</div>
            <p className="pk-example">{t.example}</p>
            <p className="pk-safety"><ShieldCheck size={18} /> {t.safety}</p>
          </div>}

          {(active || call.stage === "finished") && <div className="pk-live">
            <div className="pk-orb" style={{ ["--level" as string]: String(call.waveLevel) }} data-stage={call.stage}><AudioLines size={30} /></div>
            <p className="pk-status">{statusText}</p>
            {lastCaller && <div className="pk-bubble pk-bubble-you"><small>{t.you}</small>{lastCaller.text}</div>}
            {call.output && (call.output.card !== "neutral" ? <ResultReceipt colour={call.output.card} title={call.output.cardTitle} reply={call.output.reply} /> : <div className="pk-bubble pk-bubble-app">{call.output.reply}</div>)}
          </div>}
          {call.error && <div className="pk-error" role="alert">{call.error}</div>}
        </div>

        <div className="pk-phone-controls">
          {(lang || active || call.stage === "finished") && <>
            <div className="pk-wave" aria-hidden="true">{Array.from({ length: 21 }, (_, i) => <i key={i} style={{ height: `${6 + call.waveLevel * (8 + (i * 13) % 26)}px` }} className={call.stage === "listening" ? "on" : ""} />)}</div>
            <button className={`pk-mic mic-button ${active ? "is-active" : ""}`} onClick={active ? call.stop : begin} aria-label={active ? t.end : t.start}>{active ? <PhoneOff size={28} /> : <Mic size={30} />}</button>
            <span className="pk-mic-label">{active ? t.end : call.stage === "finished" ? t.again : t.start}</span>
            {!active && call.stage !== "finished" && <span className="pk-hint">{call.supported ? t.mic : "For voice, open this page in Chrome or Edge."}</span>}
          </>}
          <div className="pk-phone-links">
            {lang && !active && <button className="pk-link" onClick={() => { setLang(null); call.stop(); }}><Globe size={14} /> {t.change}</button>}
            <a className="pk-link" href="#meet-the-callers"><Play size={14} /> No mic? Hear an example call</a>
          </div>
        </div>
        {call.messages.length > 0 && <details className="pk-convo conversation"><summary>Full conversation <ChevronDown size={16} /></summary><div className="conversation-scroll">{call.messages.map((message) => <div key={message.id} className={`message message-${message.role}`}><span>{message.role === "caller" ? t.you : "Paisa Kahan"}</span><p>{message.text}</p></div>)}</div></details>}
      </section>
    </section>

    <section id="meet-the-callers" className="pk-section pk-stories">
      <div className="pk-heading"><span className="pk-kicker">Not sure what to say?</span><h2>Hear four real situations first.</h2><p>Each one plays through the live helpline with real voices. Tap a caller and watch the phone above.</p></div>
      <div className="pk-story-grid">{stories.map((story) => <article key={story.id} className={`pk-story tone-${story.tone} ${playing === story.id ? "is-playing" : ""}`}>
        <div className="pk-story-top"><span className="pk-avatar">{story.initial}</span><div><h3>{story.name}</h3><small>{story.who}</small></div></div>
        <div className="pk-story-slip"><span className="pk-mono">{story.shop}</span><strong className="pk-mono">{story.amount}</strong></div>
        <p className="pk-story-problem">{story.problem}</p>
        <p className="pk-story-said"><span>{story.langLabel}</span>{story.said}</p>
        <p className="pk-story-outcome"><span className="pk-stamp">{story.stamp}</span>{story.outcome}</p>
        <button className="pk-play" onClick={() => void playStory(story)}>{playing === story.id ? <><Square size={15} /> Stop</> : <><Play size={15} /> Play {story.name}’s call</>}</button>
      </article>)}</div>
    </section>

    <section id="how-it-works" className="pk-section pk-how">
      <div className="pk-heading"><span className="pk-kicker">How a call goes</span><h2>Two minutes, start to finish.</h2></div>
      <ol className="pk-timeline">
        <li><span className="pk-mono">0:00</span><h3>You say what happened</h3><p>Amount, shop, roughly when. Mixed languages and half-remembered details are fine.</p></li>
        <li><span className="pk-mono">0:30</span><h3>We find the payment</h3><p>Your words are matched to your last ten days of UPI payments. No reference number needed.</p></li>
        <li><span className="pk-mono">1:30</span><h3>You hear the answer</h3><p>Where the money is, when it returns, and one clear next step: wait, a refund on the call, or the shop owner steps in.</p></li>
      </ol>
      <a className="pk-cta" href="#helpline"><ArrowDown size={18} /> Start a call</a>
    </section>

    <section className="pk-safety-band">
      <ShieldCheck size={34} />
      <div><h2>Never share your UPI PIN or OTP.</h2><p>Not with a shop, not with a caller, not with us. If you start to say one, Paisa Kahan stops you before a single digit is stored.</p>
        <p className="pk-safety-langs">PIN किसी को न बताएँ · PIN-ஐ யாரிடமும் சொல்லாதீங்க · PIN ಯಾರಿಗೂ ಹೇಳಬೇಡಿ</p></div>
    </section>

    {demo && <aside className="dev-panel"><button className="dev-toggle" onClick={() => setDevOpen(!devOpen)}>Demo controls <ChevronDown size={15} /></button>{devOpen && <div className="dev-body"><p>Start a call first, then send a sample phrase.</p><div className="dev-phrases">{phrases.map((phrase) => <button key={phrase.title} disabled={!active} onClick={() => void call.send({ text: phrase.text, confidence })}><span>{phrase.title}</span><ArrowRight size={14} /></button>)}</div><label>Confidence {confidence.toFixed(2)}<input type="range" min="0" max="1" step="0.05" value={confidence} onChange={(event) => setConfidence(Number(event.target.value))} /></label><button className="dev-action" disabled={!active} onClick={() => void call.send({ silence: true })}>Send silence</button><button className="dev-action" onClick={async () => { await apiReset(); call.stop(); }}>Reset demo data <RotateCcw size={14} /></button></div>}</aside>}
  </main>;
}

async function apiReset() { try { await api.reset(); } catch { /* available only when the server enables demo routes */ } }
