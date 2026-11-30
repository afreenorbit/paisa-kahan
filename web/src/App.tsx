import { ArrowUpRight, Menu, X } from "lucide-react";
import { useState } from "react";
import { Brand } from "./Brand";
import CallerScreen from "./caller/CallerScreen";
import Dashboard from "./dashboard/Dashboard";
import Metrics from "./dashboard/Metrics";

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  if (location.pathname.startsWith("/dashboard/metrics")) return <Metrics />;
  if (location.pathname.startsWith("/dashboard")) return <Dashboard />;
  const close = () => setMenuOpen(false);
  return <>
    <header className="pk-header"><Brand /><nav className={menuOpen ? "is-open" : ""}><a href="#meet-the-callers" onClick={close}>Example calls</a><a href="#how-it-works" onClick={close}>How it works</a><a className="pk-owner-link" href="/dashboard">For shop owners <ArrowUpRight size={16} /></a></nav><button className="pk-menu" aria-label={menuOpen ? "Close menu" : "Open menu"} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X /> : <Menu />}</button></header>
    <CallerScreen />
    <footer className="pk-footer"><span>© {new Date().getFullYear()} Paisa Kahan</span><span>A voice helpline for every UPI payment that went missing.</span><a href="/dashboard">Shop owner dashboard <ArrowUpRight size={14} /></a></footer>
  </>;
}
