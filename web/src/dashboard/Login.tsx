import { useEffect, useState } from "react";
import { ArrowRight, LockKeyhole, ShieldCheck } from "lucide-react";
import { api, type Partner } from "../lib/api";

export default function Login({ onLogin }: { onLogin: (partner: Partner) => void }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [demo, setDemo] = useState(false);
  useEffect(() => { void api.health().then((health) => setDemo(!!health.demoSignin)).catch(() => {}); }, []);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (step === "phone") { const sent = await api.requestCode(phone); if (sent.demoCode) setCode(sent.demoCode); setStep("code"); }
      else onLogin(await api.verifyCode(phone, code));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Please try again."); }
    finally { setBusy(false); }
  };
  return <main className="login-page"><a className="site-brand" href="/"><span className="brand-mark">₹</span><span>Paisa<span className="brand-accent">Kahan?</span><small>PARTNER SPACE</small></span></a>
    <section className="login-card"><span className="login-icon"><LockKeyhole size={27} /></span><span className="eyebrow">FOR SHOP OWNERS</span><h1>Welcome back.</h1><p>Sign in with the mobile number registered for your shop. We’ll send a one-time code to that number.</p>{demo && <p className="login-demo">Demo shop owners: 9000000101 – 9000000104 (code fills in automatically).</p>}
      <form onSubmit={(event) => void submit(event)}>{step === "phone" ? <label>Registered mobile number<input type="tel" inputMode="numeric" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="10-digit mobile number" required minLength={10} maxLength={10} /></label> : <label>6-digit sign-in code<input type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="Enter the code" required minLength={6} maxLength={6} /></label>}
        {error && <div className="login-error" role="alert">{error}</div>}
        <button type="submit" disabled={busy}>{busy ? "Please wait…" : step === "phone" ? "Send code" : "Sign in"}<ArrowRight size={17} /></button>
      </form>{step === "code" && <button className="login-back" onClick={() => { setStep("phone"); setCode(""); }}>Change number</button>}
    </section><p className="login-note"><ShieldCheck size={17} /> We’ll never ask for a caller’s PIN or OTP.</p>
  </main>;
}
