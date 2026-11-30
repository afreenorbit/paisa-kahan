// GSAP motion: one orchestrated hero moment (problem slip → answer slip) and feedback
// motion when a call result arrives. Everything is skipped under reduced motion.
import { useLayoutEffect, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useHeroMotion(scope: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!scope.current || reduced()) return;
    const ctx = gsap.context(() => {
      // The situation, then its resolution: the bank slip lands, the shop's "not received"
      // stamp thumps down, then Paisa Kahan's answer slides in and its own stamp lands.
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.from(".pk-kicker", { y: 10, opacity: 0, duration: 0.45 })
        .from(".pk-line", { y: 28, opacity: 0, duration: 0.7, stagger: 0.12 }, "-=0.2")
        .from(".pk-phone", { y: 36, opacity: 0, duration: 0.8 }, "<0.15")
        .from([".pk-lead", ".pk-sub"], { y: 14, opacity: 0, duration: 0.5, stagger: 0.08 }, "-=0.4")
        .from(".pk-slip-bank", { y: -30, rotate: -4, opacity: 0, duration: 0.6, ease: "back.out(1.6)" }, "-=0.1")
        .from(".pk-stamp-bad", { scale: 2.2, opacity: 0, duration: 0.35, ease: "power4.in" }, "+=0.1")
        .from(".pk-slip-arrow", { x: -14, opacity: 0, duration: 0.4 }, "+=0.25")
        .from(".pk-slip-answer", { x: 40, opacity: 0, duration: 0.6, ease: "back.out(1.4)" }, "-=0.1")
        .from(".pk-stamp-good", { scale: 2.2, opacity: 0, duration: 0.35, ease: "power4.in" }, "+=0.1")
        .from(".pk-trust li", { y: 10, opacity: 0, duration: 0.4, stagger: 0.07 }, "-=0.2");
    }, scope);
    return () => ctx.revert();
  }, [scope]);
}

/** Words go from faded to ink as the heading scrolls through the viewport. */
export function useScrollInk(scope: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!scope.current || reduced()) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(".ink-word", { opacity: 0.18 }, {
        opacity: 1, stagger: 0.1, ease: "none",
        scrollTrigger: { trigger: ".ink-heading", start: "top 85%", end: "top 45%", scrub: true },
      });
      gsap.from(".steps article", {
        y: 50, rotate: (i: number) => (i - 1) * 2, opacity: 0, duration: 0.8, stagger: 0.12, ease: "back.out(1.4)",
        scrollTrigger: { trigger: ".steps", start: "top 80%" },
      });
    }, scope);
    return () => ctx.revert();
  }, [scope]);
}

export function useTicker(scope: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!scope.current || reduced()) return;
    const track = scope.current.querySelector<HTMLElement>(".ticker-track");
    if (!track) return;
    const tween = gsap.to(track, { xPercent: -50, duration: 28, ease: "none", repeat: -1 });
    return () => { tween.kill(); };
  }, [scope]);
}

/** Feedback when a call result card appears or changes. */
export function useCardPop(ref: RefObject<HTMLElement | null>, key: unknown) {
  useLayoutEffect(() => {
    if (!ref.current || reduced()) return;
    const tween = gsap.from(ref.current, { y: 14, scale: 0.96, rotate: -0.8, opacity: 0, duration: 0.55, ease: "back.out(1.7)" });
    return () => { tween.kill(); };
  }, [ref, key]);
}

/** Counts a dashboard number up from zero the first time it renders. */
export function useCountUp(ref: RefObject<HTMLElement | null>, value: number) {
  useLayoutEffect(() => {
    if (!ref.current || reduced()) return;
    const el = ref.current;
    const state = { n: 0 };
    const tween = gsap.to(state, { n: value, duration: 0.9, ease: "power2.out", onUpdate: () => { el.textContent = String(Math.round(state.n)); } });
    return () => { tween.kill(); el.textContent = String(value); };
  }, [ref, value]);
}

export { gsap };
