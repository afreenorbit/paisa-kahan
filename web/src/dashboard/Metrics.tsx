import { useEffect, useState } from "react";
import { Activity, ArrowLeft, Clock3, Headphones, ShieldCheck } from "lucide-react";
import { api, type Partner, type PilotMetrics } from "../lib/api";
import Login from "./Login";

const percent = (part: number, total: number) => total ? `${Math.round(part / total * 100)}%` : "—";

export default function Metrics() {
  const [partner, setPartner] = useState<Partner | null | undefined>();
  const [data, setData] = useState<PilotMetrics | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void api.me().then(setPartner).catch(() => setPartner(null)); }, []);
  useEffect(() => { if (partner?.role !== "operator") return; void api.metrics().then(setData).catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load metrics.")); }, [partner]);
  if (partner === undefined) return <div className="login-page"><div className="spin login-loader" /></div>;
  if (partner === null) return <Login onLogin={setPartner} />;
  if (partner.role !== "operator") return <main className="login-page"><section className="login-card"><h1>Operations access only</h1><p>This page contains pilot-wide data. Ask an operator for access.</p><a href="/dashboard">Back to cases</a></section></main>;
  return <main className="dashboard-page"><div className="dashboard-shell">
    <aside className="dashboard-sidebar"><a className="dash-brand" href="/"><span className="brand-mark">₹</span><span>Paisa<span className="brand-accent">Kahan?</span><small>PARTNER SPACE</small></span></a><div className="sidebar-menu"><span className="sidebar-caption">WORKSPACE</span><a className="sidebar-link" href="/dashboard"><ArrowLeft size={19} /> Cases</a><a className="sidebar-link selected" href="/dashboard/metrics"><Activity size={19} /> Pilot metrics</a><a className="sidebar-link" href="/"><Headphones size={19} /> Caller experience</a></div><div className="sidebar-bottom"><ShieldCheck size={18} /><p>Helping people find answers, one payment at a time.</p></div></aside>
    <div className="dashboard-main"><header className="dashboard-header"><a className="dash-mobile-brand" href="/dashboard"><ArrowLeft size={16} /> Cases</a><span className="owner-badge">PK <span>Operations ·••••{partner.phone.slice(-4)}</span></span></header><div className="dashboard-body"><span className="eyebrow">PILOT PERFORMANCE</span><h1 className="metrics-title">Every answer counts.</h1><p className="metrics-subtitle">Live measures from the voice helpline and week-later follow-ups.</p>
      {error && <div className="dashboard-error" role="alert">{error}</div>}
      {!data ? <div className="empty-cases"><Clock3 size={28} /><p>Loading metrics…</p></div> : <><div className="metrics-grid">
        <article><span>Calls handled</span><strong>{data.calls}</strong><small>{data.answered} received a payment answer</small></article>
        <article><span>Answered within two minutes</span><strong>{percent(data.answeredUnder2Min, data.answered)}</strong><small>Target: 90% of answered calls</small></article>
        <article><span>Average time to answer</span><strong>{data.avgSecondsToAnswer === null ? "—" : `${data.avgSecondsToAnswer}s`}</strong><small>From call start to payment answer</small></article>
        <article><span>Resolved without a person</span><strong>{percent(data.resolvedWithoutHuman, data.answered)}</strong><small>{data.neededHuman} calls needed a person</small></article>
        <article><span>Possible repeat payments avoided</span><strong>{data.possibleDuplicatePaymentsAvoided}</strong><small>Estimate: no same-shop repeat within 30 minutes</small></article>
        <article><span>Money confirmed back</span><strong>{percent(data.moneyConfirmedArrived, data.followupsAnswered)}</strong><small>{data.followupsAnswered} replies from {data.followupsSent} week-later messages</small></article>
      </div><p className="metrics-footnote">Repeat payments avoided is an estimate from observed transactions. The week-later rate uses only callers who replied.</p></>}
    </div></div>
  </div></main>;
}
