// src/components/layout/MomentumBackground.jsx
import { useRef, useEffect } from "react";
import { useDayNightCycle } from "@/hooks/useDayNightCycle";

// ── Beam data (x position, y2 height, animation-delay) ───────────────────
const BEAMS = [
  { x: 17.8, y2: 18, d: 1.42 }, { x: 29.0, y2: 46, d: 3.37 },
  { x: 47.6, y2: 25, d: 0.62 }, { x: 52.6, y2: 52, d: 0.05 },
  { x: 91.5, y2: 32, d: 0.24 }, { x: 78.2, y2: 46, d: 3.13 },
  { x: 68.6, y2: 32, d: 3.39 }, { x: 72.9, y2: 32, d: 2.09 },
  { x: 5.3,  y2: 40, d: 1.84 }, { x: 68.6, y2: 18, d: 3.24 },
  { x: 37.4, y2: 46, d: 2.52 }, { x: 10.5, y2: 52, d: 1.54 },
  { x: 55.0, y2: 40, d: 1.36 }, { x: 16.5, y2: 18, d: 0.13 },
  { x: 85.1, y2: 46, d: 0.25 }, { x: 20.9, y2: 18, d: 3.29 },
  { x: 87.8, y2: 25, d: 3.36 }, { x: 8.8,  y2: 25, d: 1.62 },
  { x: 81.4, y2: 46, d: 1.16 }, { x: 16.0, y2: 25, d: 1.39 },
  { x: 37.1, y2: 32, d: 1.70 }, { x: 32.5, y2: 32, d: 1.31 },
];

// ── Network mesh lines (x1,y1 → x2,y2) ───────────────────────────────────
const NETWORK = [
  [2.7,9.3,18.1,17.0],[2.7,9.3,6.9,33.8],[71.8,99.3,89.9,98.3],
  [71.8,99.3,89.9,95.8],[49.6,49.2,55.6,62.3],[49.6,49.2,34.7,59.7],
  [55.0,74.8,55.6,62.3],[55.0,74.8,68.3,67.6],[22.2,60.9,34.7,59.7],
  [22.2,60.9,6.9,80.5],[55.6,62.3,55.0,74.8],[55.6,62.3,68.3,67.6],
  [18.1,17.0,25.8,29.0],[18.1,17.0,30.7,10.3],[34.8,92.7,40.7,98.9],
  [34.8,92.7,55.0,74.8],[34.7,59.7,22.2,60.9],[34.7,59.7,49.6,49.2],
  [30.7,10.3,42.0,17.1],[30.7,10.3,18.1,17.0],[6.6,81.4,6.9,80.5],
  [6.6,81.4,22.2,60.9],[77.7,37.5,77.4,48.3],[77.7,37.5,88.3,49.1],
  [68.3,67.6,55.6,62.3],[68.3,67.6,55.0,74.8],[89.9,95.8,89.9,98.3],
  [89.9,95.8,71.8,99.3],[40.7,98.9,34.8,92.7],[96.1,59.1,88.3,49.1],
  [96.1,59.1,77.4,48.3],[88.3,49.1,77.4,48.3],[88.3,49.1,96.1,59.1],
  [37.6,24.7,42.0,17.1],[37.6,24.7,25.8,29.0],[87.6,16.2,83.7,5.2],
  [87.6,16.2,77.7,37.5],[6.9,80.5,6.6,81.4],[6.9,80.5,22.2,60.9],
  [77.4,48.3,77.7,37.5],[77.4,48.3,88.3,49.1],[83.7,5.2,87.6,16.2],
  [25.8,29.0,37.6,24.7],[25.8,29.0,18.1,17.0],[42.0,17.1,37.6,24.7],
  [42.0,17.1,30.7,10.3],[6.9,33.8,25.8,29.0],[6.9,33.8,18.1,17.0],
  [89.9,98.3,89.9,95.8],[89.9,98.3,71.8,99.3],
];

const TUNNEL_DELAYS = [0, 0.8, 1.6, 2.4, 3.2, 4.0];

const SKYLINE_POINTS =
  "0,300 0,180 40,180 40,140 90,140 90,190 140,190 140,110 145,110 " +
  "145,60 200,60 200,150 260,150 260,120 310,120 310,200 370,200 370,90 " +
  "375,90 375,50 430,50 430,170 480,170 480,130 540,130 540,210 600,210 " +
  "600,100 650,100 650,160 700,160 700,70 705,70 705,40 760,40 760,180 " +
  "820,180 820,140 870,140 870,220 930,220 930,90 985,90 985,150 1040,150 " +
  "1040,120 1095,120 1095,200 1150,200 1150,160 1200,160 1200,300";

export function MomentumBackground() {
  const { dayOpacity, nightOpacity } = useDayNightCycle();

  // Refs for elements we update directly from scroll listener
  const scrollFadeRef = useRef(null);
  const skylineRef    = useRef(null);
  const beamsRef      = useRef(null);
  const networkRef    = useRef(null);
  const moonRef       = useRef(null);

  useEffect(() => {
    let raf = null;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        const t = Math.min(1, window.scrollY / 900);
        if (scrollFadeRef.current)
          scrollFadeRef.current.style.opacity = (t * 0.6).toFixed(3);
        if (skylineRef.current)
          skylineRef.current.style.opacity = (0.55 * (1 - t * 0.7)).toFixed(3);
        if (beamsRef.current)
          beamsRef.current.style.opacity = (0.8 * (1 - t * 0.7)).toFixed(3);
        if (networkRef.current)
          networkRef.current.style.opacity = (0.5 * (1 - t * 0.6)).toFixed(3);
        if (moonRef.current)
          moonRef.current.style.transform = `scale(${(1 - t * 0.15).toFixed(3)})`;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll(); // run once on mount
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <>
      {/* ── Day layer: circuit-tunnel ───────────────────────────────────── */}
      <div
        id="mo-dayLayer"
        style={{
          position: "fixed", inset: 0, zIndex: 1, pointerEvents: "none",
          opacity: dayOpacity, transition: "opacity 1.4s ease",
        }}
      >
        <div style={{ position: "absolute", inset: 0, background: "#0a0604" }} />
        <div className="mo-circuit" />
        {/* Warm glow blobs */}
        <div style={{
          position: "absolute", top: "-10%", left: "50%",
          transform: "translateX(-50%)", width: "90vw", height: "70vh",
          background: "radial-gradient(ellipse at center, rgba(255,140,40,0.22), transparent 65%)",
        }} />
        <div style={{
          position: "absolute", bottom: "-20%", right: "-10%",
          width: "60vw", height: "60vw",
          background: "radial-gradient(circle, rgba(255,90,20,0.14), transparent 70%)",
        }} />
        {/* Perspective tunnel */}
        <div className="mo-tunnel-wrap">
          <div className="mo-tunnel">
            {TUNNEL_DELAYS.map((delay, i) => (
              <div key={i} className="mo-frame" style={{ animationDelay: `${delay}s` }} />
            ))}
          </div>
        </div>
      </div>

      {/* ── Night layer: network-skyline ────────────────────────────────── */}
      <div
        id="mo-nightLayer"
        style={{
          position: "fixed", inset: 0, zIndex: 2, pointerEvents: "none",
          opacity: nightOpacity, transition: "opacity 1.4s ease",
        }}
      >
        {/* Sky gradient */}
        <div style={{
          position: "absolute", inset: 0,
          background: "linear-gradient(180deg, #05060c 0%, #0b1020 100%)",
        }} />

        {/* Moon glow */}
        <div ref={moonRef} style={{
          position: "absolute", left: "50%", top: "14%",
          width: "420px", height: "420px", marginLeft: "-210px",
          borderRadius: "50%",
          background: "radial-gradient(circle, #7ADFD6 0%, transparent 70%)",
          filter: "blur(4px)", opacity: 0.5,
        }} />

        {/* Skyline silhouette */}
        <svg
          ref={skylineRef}
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 1200 300"
          preserveAspectRatio="none"
          style={{
            position: "absolute", left: 0, right: 0, bottom: 0,
            width: "100%", height: "38vh", opacity: 0.55,
          }}
        >
          <polygon fill="#05060c" points={SKYLINE_POINTS} />
        </svg>

        {/* Vertical light beams — lines only, no dots */}
        <svg
          ref={beamsRef}
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 100 60"
          preserveAspectRatio="none"
          style={{
            position: "absolute", left: 0, right: 0, bottom: 0,
            width: "100%", height: "60vh", opacity: 0.8,
          }}
        >
          {BEAMS.map((b, i) => (
            <line
              key={i}
              x1={b.x} y1="60" x2={b.x} y2={b.y2}
              stroke="#FFD27A" strokeWidth="0.12"
              className="mo-beam-line"
              style={{ animationDelay: `${b.d}s` }}
            />
          ))}
        </svg>

        {/* Network mesh — dashed lines only, no node circles */}
        <svg
          ref={networkRef}
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{
            position: "absolute", inset: 0,
            width: "100%", height: "100%", opacity: 0.5,
          }}
        >
          {NETWORK.map(([x1, y1, x2, y2], i) => (
            <line
              key={i}
              x1={x1} y1={y1} x2={x2} y2={y2}
              stroke="#7ADFD6" strokeWidth="0.1"
              className="mo-net-line"
            />
          ))}
        </svg>
      </div>

      {/* ── Shared atmosphere ───────────────────────────────────────────── */}
      {/* Radial vignette — always on */}
      <div style={{
        position: "fixed", inset: 0, zIndex: 3, pointerEvents: "none",
        background: "radial-gradient(ellipse at 50% 30%, transparent 40%, rgba(0,0,0,0.5) 100%)",
      }} />

      {/* Scroll-driven black overlay — updated directly via ref */}
      <div ref={scrollFadeRef} style={{
        position: "fixed", inset: 0, zIndex: 4, pointerEvents: "none",
        background: "#000", opacity: 0,
      }} />

      {/* Fine noise grain */}
      <div className="mo-grain" style={{ zIndex: 5 }} />
    </>
  );
}
