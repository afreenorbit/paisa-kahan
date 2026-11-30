import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowDownLeft, ArrowRight, Check, CheckCircle2, Clock3, Headphones, Inbox, LayoutDashboard, LoaderCircle, PhoneCall, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { api, type CaseRow, type Partner } from "../lib/api";
import Login from "./Login";
import { useCountUp } from "../lib/motion";

function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLElement>(null);
  useCountUp(ref, value);
  return <strong ref={ref}>{value}</strong>;
}

type Filter = "all" | "REFUND_APPROVAL" | "HUMAN_CALLBACK" | "BANK_DELAY";
const rupees = (value: number | null) => value == null ? "—" : `₹${value.toLocaleString("en-IN")}`;
const dateTime = (value: number) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(value);
const kinds: Record<CaseRow["kind"], { label: string; icon: typeof ArrowDownLeft; tone: string }> = {
  REFUND_APPROVAL: { label: "Refund approval", icon: ArrowDownLeft, tone: "amber" },
  HUMAN_CALLBACK: { label: "Call back", icon: PhoneCall, tone: "blue" },
  BANK_DELAY: { label: "Bank delay", icon: Clock3, tone: "red" },
};

function CaseCard({ item, busy, onAction }: { item: CaseRow; busy: boolean; onAction: (item: CaseRow) => void }) {
  const kind = kinds[item.kind];
  const Icon = kind.icon;
  const isOpen = item.status === "OPEN";
  return <article className="case-card">
    <div className="case-head"><span className={`kind-pill tone-${kind.tone}`}><Icon size={15} />{kind.label}</span><span className="case-id">{item.id}</span></div>
    <div className="case-content"><div><span className="case-shop">{item.shopName || "Payment case"}</span><h3>{item.summaryLine1}</h3><p>{item.summaryLine2}</p></div><strong className="case-amount">{rupees(item.amount)}</strong></div>
    <div className="case-foot"><div className="case-meta"><span><Clock3 size={14} />{dateTime(item.createdAt)}</span><span>{item.callerPhone ? `•••• ${item.callerPhone.slice(-4)}` : ""}</span></div>{isOpen ? <button className="case-action" onClick={() => onAction(item)} disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : item.kind === "REFUND_APPROVAL" ? <Check size={17} /> : item.kind === "BANK_DELAY" ? <Check size={17} /> : <PhoneCall size={16} />}{item.kind === "REFUND_APPROVAL" ? "Approve refund" : item.kind === "BANK_DELAY" ? "Mark reviewed" : "Mark called"}</button> : <span className="resolved-pill"><CheckCircle2 size={15} />{item.status === "REFUNDED" ? "Refunded" : item.status === "CALLED" ? "Called" : "Closed"}</span>}</div>
  </article>;
}

export default function Dashboard() {
  const [partner, setPartner] = useState<Partner | null | undefined>(undefined);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await api.cases();
      setCases(Array.isArray(response) ? response : response.cases);
      setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load cases."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void api.me().then(setPartner).catch(() => setPartner(null)); }, []);
  useEffect(() => { if (!partner) return; void refresh(); const timer = window.setInterval(() => void refresh(), 3000); return () => window.clearInterval(timer); }, [refresh, partner]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(null), 3500); return () => window.clearTimeout(timer); }, [toast]);

  const open = cases.filter((item) => item.status === "OPEN");
  const visible = useMemo(() => cases.filter((item) => (filter === "all" || item.kind === filter) && `${item.id} ${item.shopName || ""} ${item.summaryLine1} ${item.summaryLine2}`.toLowerCase().includes(search.toLowerCase())), [cases, filter, search]);
  const action = async (item: CaseRow) => {
    setBusy(item.id);
    try {
      if (item.kind === "REFUND_APPROVAL") await api.approve(item.id);
      else await api.markCalled(item.id);
      setToast(item.kind === "REFUND_APPROVAL" ? "Refund approved successfully" : item.kind === "BANK_DELAY" ? "Case marked reviewed" : "Call marked complete");
      await refresh();
    } catch (cause) { setToast(cause instanceof Error ? cause.message : "Action failed. Try again."); }
    finally { setBusy(null); }
  };

  if (partner === undefined) return <div className="login-page"><div className="spin login-loader" /></div>;
  if (partner === null) return <Login onLogin={setPartner} />;
  return <main className="dashboard-page"><div className="dashboard-shell">
    <aside className="dashboard-sidebar"><a className="dash-brand" href="/"><span className="brand-mark">₹</span><span>Paisa <em className="brand-accent">Kahan?</em><small>Partner space</small></span></a><div className="sidebar-menu"><span className="sidebar-caption">WORKSPACE</span><a className="sidebar-link selected" href="/dashboard"><LayoutDashboard size={19} /> Overview</a>{partner.role === "operator" && <a className="sidebar-link" href="/dashboard/metrics"><Activity size={19} /> Pilot metrics</a>}<a className="sidebar-link" href="/"><Headphones size={19} /> Caller experience <ArrowRight className="sidebar-arrow" size={15} /></a></div><div className="sidebar-bottom"><ShieldCheck size={18} /><p>Helping people find answers, one payment at a time.</p></div></aside>
    <div className="dashboard-main"><header className="dashboard-header"><div className="dash-mobile-brand"><span className="brand-mark">₹</span> Paisa Kahan?</div><span className="dashboard-today">{new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(Date.now())}</span><span className="owner-badge">PK <span>{partner.role === "operator" ? "Operations" : "Shop owner"} ·••••{partner.phone.slice(-4)}</span></span><button className="logout-button" onClick={async () => { await api.logout(); setPartner(null); }}>Sign out</button></header>
      <div className="dashboard-body"><div className="dashboard-title-row"><div><span className="eyebrow">YOUR WORKSPACE</span><h1>Good to see you.</h1><p>Here’s what needs your attention today.</p></div><button className="refresh-button" onClick={() => void refresh()}><RefreshCw size={17} /> Refresh</button></div>
        <div className="metric-grid"><div className="metric-card"><span className="metric-icon amber"><Inbox size={22} /></span><span>Open cases</span><CountUp value={open.length} /><small>Waiting for action</small></div><div className="metric-card"><span className="metric-icon green"><ArrowDownLeft size={22} /></span><span>Refund requests</span><CountUp value={open.filter((item) => item.kind === "REFUND_APPROVAL").length} /><small>Need your approval</small></div><div className="metric-card"><span className="metric-icon blue"><PhoneCall size={22} /></span><span>Callbacks</span><CountUp value={open.filter((item) => item.kind === "HUMAN_CALLBACK").length} /><small>People to contact</small></div></div>
        <section className="cases-section"><div className="cases-heading"><div><h2>Payment cases</h2><p>Every case, clearly explained.</p></div><span className="live-indicator"><span /> Live updates</span></div><div className="cases-toolbar"><div className="filter-tabs">{(["all", "REFUND_APPROVAL", "HUMAN_CALLBACK", "BANK_DELAY"] as Filter[]).map((value) => <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>{value === "all" ? "All cases" : kinds[value].label}</button>)}</div><label className="case-search"><Search size={17} /><input placeholder="Search cases" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search cases" /></label></div>
          {error && <div className="dashboard-error" role="alert">{error} <button onClick={() => void refresh()}>Try again</button></div>}
          {loading ? <div className="empty-cases"><LoaderCircle className="spin" size={28} /><p>Loading cases...</p></div> : visible.length ? <div className="case-list">{visible.map((item) => <CaseCard key={item.id} item={item} busy={busy === item.id} onAction={action} />)}</div> : <div className="empty-cases"><span><CheckCircle2 size={28} /></span><h3>{search || filter !== "all" ? "No matching cases" : "All caught up"}</h3><p>{search || filter !== "all" ? "Try a different search or filter." : "New payment cases will appear here automatically."}</p></div>}</section>
      </div></div>
    </div>{toast && <div className="toast" role="status"><CheckCircle2 size={18} />{toast}</div>}
  </main>;
}
