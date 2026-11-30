// GSAP motion, styled after the India Runs on Voice site: one orchestrated hero moment
// (the "um," filler gets removed), a scroll-coloured headline, a safety ticker, and
// feedback motion when a call result arrives. Everything is skipped under reduced motion.
import { useLayoutEffect, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useHeroMotion(scope: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!scope.current || reduced()) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.from(".hero-badge", { y: 14, opacity: 0, duration: 0.5 })
        .from(".hero-line", { yPercent: 110, opacity: 0, duration: 0.8, stagger: 0.12 }, "-=0.2")
        .from(".call-panel", { y: 40, rotate: 1.5, opacity: 0, duration: 0.9 }, "<0.1")
        // The filler word lights up, gets struck through, then collapses out of the sentence.
        .fromTo(".filler", { backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%", duration: 0.45, ease: "power2.inOut" }, "+=0.35")
        .to(".filler-strike", { scaleX: 1, duration: 0.3, ease: "power2.in" }, "+=0.35")
        .to(".filler", { width: 0, opacity: 0, marginRight: 0, duration: 0.45, ease: "power3.inOut" }, "+=0.15")
        .from(".filler-note", { y: 8, opacity: 0, duration: 0.4 }, "<0.2")
        .from([".hero-copy", ".promise-list > div"], { y: 16, opacity: 0, duration: 0.5, stagger: 0.08 }, "-=0.3");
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
