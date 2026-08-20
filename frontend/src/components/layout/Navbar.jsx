// src/components/layout/Navbar.jsx
import { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  LayoutDashboard, CheckSquare2, Calendar, Settings,
  Zap, Bell, LogOut, User, Menu, X, Plus,
} from "lucide-react";
import { API_BASE } from "@/services/apiConfig";

const NAV_ITEMS = [
  { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
  { label: "Tasks",     path: "/tasks",     icon: CheckSquare2   },
  { label: "Calendar",  path: "/calendar",  icon: Calendar       },
  { label: "Plan",      path: "/plan",      icon: Zap            },
  { label: "Settings",  path: "/settings",  icon: Settings       },
];

export function Navbar() {
  const navigate   = useNavigate();
  const location   = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profile, setProfile] = useState({ name: "Yukta", email: "you@example.com" });
  const token = localStorage.getItem("token");

  useEffect(() => {
    if (!token) return;
    fetch(`${API_BASE}/users/profile`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        if (d) setProfile({ name: d.profile?.name || "Yukta", email: d.email || "you@example.com" });
      })
      .catch(console.error);
  }, [token]);

  const isActive = (path) => location.pathname === path;
  const handleLogout = () => { localStorage.removeItem("token"); navigate("/"); };
  const initials = profile.name.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2);

  return (
    <>
      <header style={{
        position: "sticky", top: 0, zIndex: 50, width: "100%",
        background: "rgba(10,6,4,0.72)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        borderBottom: "1px solid rgba(255,255,255,0.1)",
      }}>
        <div style={{
          maxWidth: "1240px", margin: "0 auto", padding: "0 32px",
          height: "56px", display: "flex", alignItems: "center", gap: "24px",
        }}>
          {/* Brand */}
          <button
            onClick={() => navigate("/dashboard")}
            style={{
              display: "flex", alignItems: "center", gap: "8px",
              background: "none", border: "none", cursor: "pointer", flexShrink: 0,
            }}
          >
            <span style={{
              fontFamily: "'Inter', sans-serif",
              fontWeight: 800, fontSize: "17px",
              letterSpacing: "-0.02em", color: "#F3EBE0",
            }}>
              Momentum
            </span>
            <span style={{
              background: "#FF9A4D", color: "#180a02",
              fontSize: "10px", fontWeight: 800,
              padding: "2px 6px", borderRadius: "5px",
              letterSpacing: "0.03em",
            }}>
              AI
            </span>
          </button>

          {/* Desktop nav links */}
          <nav style={{ display: "flex", gap: "2px", flex: 1 }} className="hidden md:flex">
            {NAV_ITEMS.map(({ label, path }) => (
              <button
                key={path}
                onClick={() => navigate(path)}
                style={{
                  padding: "8px 14px",
                  borderRadius: "8px",
                  fontSize: "13px",
                  fontWeight: isActive(path) ? 600 : 500,
                  color: isActive(path) ? "#FFC895" : "rgba(243,235,224,0.6)",
                  background: isActive(path) ? "rgba(255,154,77,0.14)" : "transparent",
                  border: "none", cursor: "pointer",
                  fontFamily: "'Inter', sans-serif",
                  transition: "all 0.15s ease",
                }}
                onMouseEnter={(e) => {
                  if (!isActive(path)) {
                    e.currentTarget.style.color = "#F3EBE0";
                    e.currentTarget.style.background = "rgba(255,255,255,0.06)";
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isActive(path)) {
                    e.currentTarget.style.color = "rgba(243,235,224,0.6)";
                    e.currentTarget.style.background = "transparent";
                  }
                }}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Right side */}
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "10px" }}>
            {/* AI pulse */}
            <div
              className="hidden sm:flex"
              style={{
                alignItems: "center", gap: "6px",
                padding: "4px 10px", borderRadius: "20px", fontSize: "11px", fontWeight: 700,
                fontFamily: "'IBM Plex Mono', monospace",
                background: "rgba(122,223,214,0.12)",
                color: "#7ADFD6",
                border: "1px solid rgba(122,223,214,0.25)",
              }}
            >
              <span style={{
                width: "6px", height: "6px", borderRadius: "50%",
                background: "#7ADFD6",
                animation: "pulse 2s ease-in-out infinite",
                display: "inline-block",
              }} />
              AI Active
            </div>

            {/* Bell */}
            <button style={{
              width: "32px", height: "32px", borderRadius: "8px",
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.1)",
              color: "rgba(243,235,224,0.6)",
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer", transition: "all 0.15s",
            }}
              onMouseEnter={(e) => { e.currentTarget.style.color = "#F3EBE0"; e.currentTarget.style.background = "rgba(255,255,255,0.12)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = "rgba(243,235,224,0.6)"; e.currentTarget.style.background = "rgba(255,255,255,0.06)"; }}
            >
              <Bell size={14} />
            </button>

            {/* Add task */}
            <button
              onClick={() => navigate("/tasks")}
              style={{
                background: "#FF9A4D", color: "#180a02",
                border: "none", padding: "8px 16px",
                borderRadius: "8px", fontWeight: 700, fontSize: "13px",
                fontFamily: "'Inter', sans-serif",
                cursor: "pointer",
                boxShadow: "0 8px 20px -8px rgba(255,154,77,0.55)",
                transition: "transform 0.15s ease",
                display: "flex", alignItems: "center", gap: "4px",
              }}
              className="hidden sm:flex"
              onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-1px)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; }}
            >
              <Plus size={13} />
              Add task
            </button>

            {/* Avatar dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                  <Avatar style={{
                    width: "32px", height: "32px", borderRadius: "50%",
                    background: "rgba(255,255,255,0.1)",
                    border: "1px solid rgba(255,255,255,0.18)",
                  }}>
                    <AvatarFallback style={{
                      background: "transparent", color: "#F3EBE0",
                      fontSize: "13px", fontWeight: 700,
                    }}>
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 mt-1">
                <div className="px-3 py-2">
                  <p className="text-sm font-semibold">{profile.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{profile.email}</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate("/profile")}>
                  <User className="w-4 h-4 mr-2" /> Profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate("/settings")}>
                  <Settings className="w-4 h-4 mr-2" /> Settings
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-red-500 focus:text-red-500">
                  <LogOut className="w-4 h-4 mr-2" /> Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Mobile hamburger */}
            <button
              className="md:hidden"
              onClick={() => setMobileOpen(!mobileOpen)}
              style={{
                width: "32px", height: "32px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: "8px", color: "#F3EBE0",
                display: "flex", alignItems: "center", justifyContent: "center",
                cursor: "pointer",
              }}
            >
              {mobileOpen ? <X size={16} /> : <Menu size={16} />}
            </button>
          </div>
        </div>

        {/* Mobile dropdown */}
        {mobileOpen && (
          <div style={{
            background: "rgba(10,6,4,0.96)",
            borderTop: "1px solid rgba(255,255,255,0.08)",
            padding: "12px 24px 16px",
          }} className="md:hidden">
            {NAV_ITEMS.map(({ label, path, icon: Icon }) => (
              <button
                key={path}
                onClick={() => { navigate(path); setMobileOpen(false); }}
                style={{
                  width: "100%", display: "flex", alignItems: "center",
                  gap: "12px", padding: "10px 12px", borderRadius: "8px",
                  fontSize: "14px", fontWeight: isActive(path) ? 600 : 400,
                  color: isActive(path) ? "#FFC895" : "rgba(243,235,224,0.6)",
                  background: isActive(path) ? "rgba(255,154,77,0.12)" : "transparent",
                  border: "none", cursor: "pointer", textAlign: "left",
                  fontFamily: "'Inter', sans-serif",
                  marginBottom: "2px",
                }}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
        )}
      </header>
    </>
  );
}
