"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { useRef } from "react";

gsap.registerPlugin(useGSAP, MotionPathPlugin);

const SEEN_KEY = "nomadia-intro-seen";

/** Script que corre ANTES de pintar: si ya se vio en esta sesión, oculta la intro sin parpadeo. */
export const INTRO_GUARD_SCRIPT = `try{if(sessionStorage.getItem("${SEEN_KEY}"))document.documentElement.setAttribute("data-intro-seen","1")}catch(e){}`;

/**
 * Intro de bienvenida (GSAP), una vez por sesión del navegador:
 * un avión recorre una ruta que se dibuja entre dos destinos, aparece el nombre y la
 * cortina se levanta. Se puede saltar con un clic y se omite con "reducir movimiento".
 * Mientras suena, la página de debajo ya se está cargando.
 *
 * Estado inicial: el CSS (globals.css) oculta letras, lema, ruta, puntos y avión desde el HTML del
 * servidor, así no hay un destello del texto antes de que GSAP se cargue. Por eso se usa fromTo
 * con valores finales explícitos (from() leería el estado oculto como destino).
 */
export function IntroSplash() {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const finish = () => {
        try {
          sessionStorage.setItem(SEEN_KEY, "1");
        } catch {}
        el.style.display = "none";
        document.documentElement.setAttribute("data-intro-seen", "1");
      };
      if (document.documentElement.hasAttribute("data-intro-seen")) return finish();

      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: reduce)", () => finish());
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const path = el.querySelector<SVGPathElement>("#intro-path")!;
        const len = path.getTotalLength();
        gsap.set(path, { strokeDasharray: len, strokeDashoffset: len, autoAlpha: 1 });
        gsap.set("#intro-plane", { autoAlpha: 0 });

        const tl = gsap.timeline({ defaults: { ease: "power3.out" }, onComplete: finish });
        tl.fromTo(".intro-dot", { scale: 0, autoAlpha: 1 }, { scale: 1, autoAlpha: 1, transformOrigin: "50% 50%", duration: 0.4, stagger: 0.15, ease: "back.out(2)" })
          .set("#intro-plane", { autoAlpha: 1 }, 0.2)
          .to(path, { strokeDashoffset: 0, duration: 1.3, ease: "power1.inOut" }, 0.2)
          .to(
            "#intro-plane",
            {
              motionPath: { path, align: path, alignOrigin: [0.5, 0.5], autoRotate: true },
              duration: 1.3,
              ease: "power1.inOut",
            },
            0.2,
          )
          .fromTo(".intro-letter", { yPercent: 110, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.55, stagger: 0.045 }, 0.7)
          .fromTo(".intro-tag", { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.5 }, 1.25)
          .to("#intro-plane", { autoAlpha: 0, scale: 0.4, duration: 0.3 }, 1.55)
          .to(el, { yPercent: -100, duration: 0.75, ease: "power4.inOut" }, "+=0.45");

        // Clic = saltar: acelera hasta la cortina final.
        const skip = () => tl.timeScale(6);
        el.addEventListener("click", skip);
        return () => el.removeEventListener("click", skip);
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <div
      ref={root}
      role="presentation"
      className="intro-splash fixed inset-0 z-[100] flex cursor-pointer flex-col items-center justify-center bg-gradient-to-br from-slate-950 via-teal-950 to-teal-800 text-white"
    >
      <svg viewBox="0 0 400 200" className="w-[min(88vw,520px)] overflow-visible" aria-hidden="true">
        <path
          id="intro-path"
          d="M20 190 A180 180 0 0 1 380 190"
          fill="none"
          stroke="rgb(94 234 212)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="1 7"
        />
        <circle className="intro-dot" cx="20" cy="190" r="6" fill="rgb(94 234 212)" />
        <circle className="intro-dot" cx="380" cy="190" r="6" fill="white" />
        <g id="intro-plane">
          <path d="M14 0 L-11 -9 L-6 0 L-11 9 Z" fill="white" />
        </g>
      </svg>
      <h1 className="mt-6 flex overflow-hidden text-5xl font-semibold tracking-tight sm:text-6xl" aria-label="Nomadia">
        {"Nomadia".split("").map((c, i) => (
          <span key={i} className="intro-letter inline-block" aria-hidden="true">
            {c}
          </span>
        ))}
      </h1>
      <p className="intro-tag mt-3 pl-[0.3em] text-sm uppercase tracking-[0.3em] text-teal-200">Mesa de soporte</p>
      <p className="absolute bottom-6 text-xs text-teal-200/60">Haz clic para saltar</p>
    </div>
  );
}
