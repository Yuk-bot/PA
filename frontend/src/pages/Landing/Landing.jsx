// src/pages/Landing/Landing.jsx
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDayNightCycle } from "@/hooks/useDayNightCycle";

const FEATURES = ["Smart task capture", "AI prioritisation", "Auto scheduling"];

const css = `
.pa-rise { opacity: 0; animation: pa-rise .8s cubic-bezier(.2,.7,.2,1) forwards; }
@keyframes pa-rise { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }

.fc { position: relative; width: 84px; height: 112px; font-size: 68px; perspective: 600px;
  font-family: 'IBM Plex Mono', monospace; font-weight: 700; color: #F3EBE0; }
@media (min-width: 640px) { .fc { width: 124px; height: 164px; font-size: 100px; } }

.fc-half { position: absolute; left: 0; right: 0; height: 50%; overflow: hidden;
  background: #150d08; border: 1px solid rgba(255,154,77,.22); backface-visibility: hidden; }
.fc-top { top: 0; border-radius: 12px 12px 0 0; border-bottom: 0; transform-origin: bottom; }
.fc-bot { bottom: 0; border-radius: 0 0 12px 12px; border-top: 1px solid rgba(0,0,0,.7);
  background: #110a06; transform-origin: top; }
.fc-num { position: absolute; left: 0; right: 0; height: 200%; display: flex;
  align-items: center; justify-content: center; line-height: 1; }
.fc-top .fc-num { top: 0; }
.fc-bot .fc-num { top: -100%; }

.fc-flap-top { animation: fc-top .32s ease-in forwards; z-index: 3; }
.fc-flap-bot { animation: fc-bot .32s ease-out .32s both; z-index: 3; transform: rotateX(90deg); }
@keyframes fc-top { from { transform: rotateX(0); } to { transform: rotateX(-90deg); } }
@keyframes fc-bot { from { transform: rotateX(90deg); } to { transform: rotateX(0); } }

.fc-seam { position: absolute; left: 0; right: 0; top: 50%; height: 2px; margin-top: -1px;
  background: #000; z-index: 5; }

.pa-bar-sweep { position: absolute; inset: 0; width: 30%;
  background: linear-gradient(90deg, transparent, rgba(255,255,255,.45), transparent);
  animation: pa-sweep 3.2s ease-in-out infinite; }
@keyframes pa-sweep { from { transform: translateX(-100%); } to { transform: translateX(380%); } }

@media (prefers-reduced-motion: reduce) {
  .pa-rise, .fc-flap-top, .fc-flap-bot, .pa-bar-sweep { animation: none; opacity: 1; }
}
`;

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Half({ value, position, className = "" }) {
  return (
    <div className={`fc-half fc-${position} ${className}`}>
      <span className="fc-num">{value}</span>
    </div>
  );
}

function FlipCard({ value, label }) {
  const [curr, setCurr] = useState(value);
  const [prev, setPrev] = useState(value);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (value !== curr) {
      setPrev(curr);
      setCurr(value);
      setTick((t) => t + 1);
    }
  }, [value, curr]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="fc" role="img" aria-label={`${label} ${value}`}>
        <Half value={curr} position="top" />
        <Half value={prev} position="bot" />
        {tick > 0 && (
          <>
            <Half key={`t${tick}`} value={prev} position="top" className="fc-flap-top" />
            <Half key={`b${tick}`} value={curr} position="bot" className="fc-flap-bot" />
          </>
        )}
        <div className="fc-seam" />
      </div>
      <span
        className="text-[10px] sm:text-xs tracking-[0.25em] uppercase"
        style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--mo-muted)" }}
      >
        {label}
      </span>
    </div>
  );
}

function Colon() {
  return (
    <div className="flex flex-col gap-3 sm:gap-4 pb-8" aria-hidden="true">
      <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full" style={{ background: "var(--mo-accent)" }} />
      <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full" style={{ background: "var(--mo-accent)" }} />
    </div>
  );
}

function DayDrain({ now }) {
  const secondsIntoDay = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const left = 86400 - secondsIntoDay;
  const pct = (left / 86400) * 100;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);

  return (
    <div className="w-full mt-8">
      <div
        className="flex justify-between text-xs mb-2"
        style={{ fontFamily: "'IBM Plex Mono', monospace", color: "var(--mo-muted)" }}
      >
        <span>{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</span>
        <span style={{ color: "var(--mo-accent-soft)" }}>{h}h {m}m left today</span>
      </div>
      <div className="relative h-1.5 w-full rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.08)" }}>
        <div
          className="absolute inset-y-0 left-0 rounded-full overflow-hidden"
          style={{
            width: `${pct}%`,
            background: "linear-gradient(90deg, #FF7A2E, #FF9A4D)",
            transition: "width 1s linear",
          }}
        >
          <div className="pa-bar-sweep" />
        </div>
      </div>
    </div>
  );
}

function LandingBackground() {
  const { dayOpacity, nightOpacity } = useDayNightCycle();
  return (
    <>
      <div style={{ position: "fixed", inset: 0, zIndex: 1, pointerEvents: "none", opacity: dayOpacity, transition: "opacity 1.4s ease" }}>
        <div style={{ position: "absolute", inset: 0, background: "#0a0604" }} />
        <div className="mo-circuit" />
        <div style={{ position: "absolute", top: "-10%", left: "50%", transform: "translateX(-50%)", width: "90vw", height: "70vh",
          background: "radial-gradient(ellipse at center, rgba(255,140,40,0.22), transparent 65%)" }} />
        <div style={{ position: "absolute", bottom: "-20%", right: "-10%", width: "60vw", height: "60vw",
          background: "radial-gradient(circle, rgba(255,90,20,0.14), transparent 70%)" }} />
      </div>

      <div style={{ position: "fixed", inset: 0, zIndex: 2, pointerEvents: "none", opacity: nightOpacity, transition: "opacity 1.4s ease" }}>
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, #05060c 0%, #0b1020 100%)" }} />
        <div style={{ position: "absolute", inset: 0, opacity: 0.18,
          backgroundImage: "linear-gradient(rgba(122,223,214,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(122,223,214,0.5) 1px, transparent 1px)",
          backgroundSize: "56px 56px" }} />
        <div style={{ position: "absolute", left: "50%", top: "10%", width: 520, height: 520, marginLeft: -260, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(122,223,214,0.35) 0%, transparent 70%)", filter: "blur(6px)" }} />
      </div>

      <div style={{ position: "fixed", inset: 0, zIndex: 3, pointerEvents: "none",
        background: "radial-gradient(ellipse at 50% 30%, transparent 40%, rgba(0,0,0,0.5) 100%)" }} />
      <div className="mo-grain" style={{ zIndex: 5 }} />
    </>
  );
}

function FlipClock() {
  const now = useClock();
  const pad = (n) => String(n).padStart(2, "0");

  return (
    <div className="flex flex-col items-center lg:items-start">
      <p
        className="pa-rise mb-8 text-2xl sm:text-3xl font-semibold tracking-tight"
        style={{ color: "var(--mo-accent-soft)", animationDelay: "0.05s" }}
      >
        Time running out? <span style={{ color: "var(--mo-accent)" }}>Let&apos;s plan it.</span>
      </p>

      <div className="pa-rise flex items-start gap-2 sm:gap-4" role="timer" aria-label="Current time" style={{ animationDelay: "0.2s" }}>
        <FlipCard value={pad(now.getHours())} label="Hours" />
        <Colon />
        <FlipCard value={pad(now.getMinutes())} label="Minutes" />
        <Colon />
        <FlipCard value={pad(now.getSeconds())} label="Seconds" />
      </div>

      <div className="pa-rise w-full max-w-md" style={{ animationDelay: "0.35s" }}>
        <DayDrain now={now} />
      </div>
    </div>
  );
}

function HeroText() {
  const navigate = useNavigate();
  const rise = (d) => ({ animationDelay: `${d}s` });

  return (
    <div className="text-center lg:text-left">
      <div
        className="pa-rise inline-block mb-6 px-3 py-1 rounded-full text-xs font-semibold"
        style={{ ...rise(0.1), color: "var(--mo-accent-soft)", border: "1px solid rgba(255,154,77,0.28)" }}
      >
        AI Powered Productivity
      </div>

      <h1 className="text-4xl sm:text-5xl xl:text-6xl font-bold tracking-tight leading-[1.1] mb-6" style={{ color: "var(--mo-text)" }}>
        <span className="pa-rise block" style={rise(0.2)}>Plan Better.</span>
        <span className="pa-rise block" style={rise(0.3)}>Work Smarter.</span>
        <span className="pa-rise block" style={{ ...rise(0.4), color: "var(--mo-accent)" }}>Stay Consistent.</span>
      </h1>

      <p className="pa-rise text-base sm:text-lg leading-relaxed max-w-xl mx-auto lg:mx-0 mb-8" style={{ ...rise(0.5), color: "var(--mo-muted)" }}>
        PA is your personal AI productivity assistant. Organize tasks, plan your schedule,
        prioritize work and keep long-term momentum, all powered by AI agents working together.
      </p>

      <p className="pa-rise mb-10 text-sm" style={{ ...rise(0.6), color: "var(--mo-text)" }}>
        {FEATURES.map((f, i) => (
          <span key={f}>
            {i > 0 && <span className="mx-2" style={{ color: "var(--mo-accent)" }}>/</span>}
            {f}
          </span>
        ))}
      </p>

      <div className="pa-rise flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3" style={rise(0.7)}>
        <button
          onClick={() => navigate("/signup")}
          className="h-12 px-8 rounded-lg text-sm font-semibold transition-colors hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{ background: "#FF8A3D", color: "#1a0d04" }}
        >
          Get Started
        </button>
        <button
          onClick={() => navigate("/login")}
          className="h-12 px-8 rounded-lg text-sm font-semibold transition-colors hover:bg-white/10"
          style={{ border: "1px solid rgba(255,154,77,0.4)", color: "var(--mo-accent-soft)" }}
        >
          Login
        </button>
      </div>
    </div>
  );
}

export default function Landing() {
  return (
    <div style={{ background: "#0a0604", minHeight: "100vh", position: "relative", fontFamily: "'Inter', sans-serif", color: "#F3EBE0", overflowX: "hidden" }}>
      <style>{css}</style>
      <LandingBackground />
      <main className="relative min-h-screen px-6 sm:px-10 lg:px-16 py-16 flex items-center" style={{ zIndex: 10 }}>
        <div className="w-full max-w-6xl mx-auto grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          <FlipClock />
          <HeroText />
        </div>
      </main>
    </div>
  );
}