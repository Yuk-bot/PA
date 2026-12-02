import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useDayNightCycle } from "@/hooks/useDayNightCycle";

export function AuthBackground() {
  const { dayOpacity, nightOpacity } = useDayNightCycle();
  return (
    <>
      <div style={{ position: "fixed", inset: 0, zIndex: 1, pointerEvents: "none", opacity: dayOpacity, transition: "opacity 1.4s ease" }}>
        <div style={{ position: "absolute", inset: 0, background: "#0a0604" }} />
        <div className="mo-circuit" />
        <div style={{ position: "absolute", top: "-10%", left: "50%", transform: "translateX(-50%)", width: "90vw", height: "70vh",
          background: "radial-gradient(ellipse at center, rgba(255,140,40,0.22), transparent 65%)" }} />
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

export const authInput =
  "h-10 bg-white/5 border-white/10 text-[#F3EBE0] placeholder:text-white/30 focus-visible:ring-1 focus-visible:ring-[#FF9A4D] focus-visible:border-[#FF9A4D] [color-scheme:dark]";
export const authLabel = "text-sm font-medium text-[#F3EBE0]";
export const authPrimaryBtn =
  "w-full h-11 rounded-lg font-semibold bg-[#FF8A3D] text-[#1a0d04] hover:bg-[#FF8A3D] hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed";
export const authGhostBtn =
  "w-full h-11 rounded-lg font-semibold bg-transparent border border-[rgba(255,154,77,0.4)] text-[#FFC9A0] hover:bg-white/10 hover:text-[#FFC9A0]";

export default function AuthShell({ title, subtitle, children, footer, wide = false }) {
  return (
    <div style={{ background: "#0a0604", minHeight: "100vh", position: "relative", fontFamily: "'Inter', sans-serif", color: "#F3EBE0", overflowX: "hidden" }}>
      <AuthBackground />

      <Link
        to="/"
        aria-label="Back to home"
        className="absolute top-6 left-6 p-2 rounded-lg hover:bg-white/10 transition-colors"
        style={{ zIndex: 20, color: "var(--mo-muted)" }}
      >
        <ArrowLeft className="w-5 h-5" />
      </Link>

      <main className="relative min-h-screen flex items-center justify-center px-4 py-16" style={{ zIndex: 10 }}>
        <div className={`glass-card w-full ${wide ? "max-w-xl" : "max-w-md"} p-8 sm:p-10`}>
          <div className="mb-8 text-center">
            <h1 className="text-3xl font-bold tracking-tight" style={{ color: "var(--mo-text)" }}>{title}</h1>
            <p className="text-sm mt-2" style={{ color: "var(--mo-muted)" }}>{subtitle}</p>
          </div>
          {children}
          <p className="text-center text-sm mt-6" style={{ color: "var(--mo-muted)" }}>{footer}</p>
        </div>
      </main>
    </div>
  );
}