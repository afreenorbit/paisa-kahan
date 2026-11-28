import { ArrowUpRight, Menu, X } from "lucide-react";
import { useState } from "react";
import CallerScreen from "./caller/CallerScreen";
import Dashboard from "./dashboard/Dashboard";
import Metrics from "./dashboard/Metrics";

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  if (location.pathname.startsWith("/dashboard/metrics")) return <Metrics />;
  if (location.pathname.startsWith("/dashboard")) return <Dashboard />;
  return <><header className="site-header"><a className="site-brand" href="/"><span className="brand-mark">₹</span><span>Paisa<span className="brand-accent">Kahan?</span><small>WHERE IS MY MONEY?</small></span></a><nav className={menuOpen ? "nav-open" : ""}><a href="#how-it-works" onClick={() => setMenuOpen(false)}>How it works</a><a href="/dashboard">For shop owners <ArrowUpRight size={16} /></a></nav><button className="mobile-menu" aria-label={menuOpen ? "Close menu" : "Open menu"} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X /> : <Menu />}</button></header><CallerScreen /><footer className="site-footer"><span>© {new Date().getFullYear()} Paisa Kahan?</span><span>Made with care for every payment that matters.</span><a href="/dashboard">Partner dashboard <ArrowUpRight size={14} /></a></footer></>;
}
