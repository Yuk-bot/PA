// src/components/layout/DashboardLayout.jsx

import { Navbar } from './Navbar';

export function DashboardLayout({ children }) {
  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'oklch(0.975 0.003 80)' }}>
      {/* Subtle dot background */}
      <div
        className="fixed inset-0 -z-10 pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(circle, oklch(0.82 0.005 80) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
          opacity: 0.45,
        }}
      />

      {/* Top Navigation Bar */}
      <Navbar />

      {/* Page Content */}
      <main className="flex-1 w-full">
        {children}
      </main>
    </div>
  );
}