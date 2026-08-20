// src/components/layout/DashboardLayout.jsx
import { Navbar } from "./Navbar";
import { MomentumBackground } from "./MomentumBackground";

export function DashboardLayout({ children }) {
  return (
    <div
      style={{
        background: "#0a0604",
        minHeight: "100vh",
        position: "relative",
        fontFamily: "'Inter', sans-serif",
        color: "#F3EBE0",
        overflowX: "hidden",
      }}
    >
      {/* Fixed background layers — always in DOM, never unmount */}
      <MomentumBackground />

      {/* Content stack above background */}
      <div style={{ position: "relative", zIndex: 10 }}>
        <Navbar />
        <main style={{ flex: 1, width: "100%" }}>
          {children}
        </main>
      </div>
    </div>
  );
}
