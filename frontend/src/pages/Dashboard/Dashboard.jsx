import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CheckSquare2, Loader2, AlertCircle } from "lucide-react";
import { generateSubtasks } from "@/services/planningService";
import { API_BASE as backend_api } from "@/services/apiConfig";
import { useDayNightCycle } from "@/hooks/useDayNightCycle";

function getGreetWord(h) {
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  return "evening";
}

function getEyebrow() {
  const d = new Date();
  const weekday = d.toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `// ${weekday}.${mm}.${dd}`;
}

const PRIORITY = {
  high:   { dot: "#FF4D4D", label: "High"   },
  medium: { dot: "#FF9A4D", label: "Medium" },
  low:    { dot: "#7ADFD6", label: "Low"    },
};

function GridBox() {
  return (
    <div style={{
      position: "absolute", inset: 0, borderRadius: "16px", overflow: "hidden",
      background: "#0a0604",
    }}>
      <div style={{
        position: "absolute", inset: "14px",
        backgroundImage:
          "linear-gradient(rgba(255,122,46,0.35) 1px, transparent 1px), " +
          "linear-gradient(90deg, rgba(255,122,46,0.35) 1px, transparent 1px)",
        backgroundSize: "14px 14px",
        boxShadow:
          "inset 0 0 0 2px rgba(255,150,60,0.8), inset 0 0 30px rgba(255,120,40,0.4)",
        borderRadius: "8px",
      }} />
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const token    = localStorage.getItem("token");
  const { mode, hourFloat } = useDayNightCycle();

  const [tasks, setTasks]           = useState([]);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState(null);
  const [planGenerating, setPlanGenerating] = useState(false);
  const [userName, setUserName]     = useState("");
  const [clockTime, setClockTime]   = useState("");

  useEffect(() => {
    const tick = () => setClockTime(new Date().toTimeString().slice(0, 8));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const fetchTasks = async () => {
      try {
        setLoading(true);
        const res = await fetch(`${backend_api}/tasks`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error("Failed to fetch tasks");
        const data = await res.json();
        setTasks(data.tasks || []);
        setError(null);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    const fetchProfile = async () => {
      try {
        const res = await fetch(`${backend_api}/users/profile`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (data.profile?.name) setUserName(data.profile.name.split(" ")[0]);
        }
      } catch (e) {
        console.error(e);
      }
    };

    fetchTasks();
    fetchProfile();
  }, [token]);

  const handleGenerateSubtasks = async () => {
    setPlanGenerating(true);
    setError(null);
    try {
      await generateSubtasks(token);
      navigate("/plan");
    } catch (err) {
      setError(err.message || "Failed to generate subtasks");
    } finally {
      setPlanGenerating(false);
    }
  };

  const completedCount = tasks.filter((t) => t.status === "completed").length;
  const pendingCount   = tasks.filter((t) => t.status !== "completed").length;
  const completionRate = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;
  const recentTasks    = tasks.slice(0, 8);
  const greetWord      = getGreetWord(Math.floor(hourFloat || new Date().getHours()));

  const monoSm = {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: "11px", fontWeight: 700,
    letterSpacing: "0.08em", textTransform: "uppercase",
  };

  if (loading) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "60vh" }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: "#FF9A4D" }} />
      </div>
    );
  }

  return (
    <div style={{
      maxWidth: "1240px", margin: "0 auto",
      padding: "0 32px 120px",
      fontFamily: "'Inter', sans-serif",
    }}>
      <div style={{ padding: "64px 0 44px", position: "relative" }}>
        <p style={{ ...monoSm, color: "rgba(255,190,140,0.75)", marginBottom: "18px" }}>
          {getEyebrow()}
        </p>

        <h1 style={{
          fontSize: "clamp(34px, 5vw, 54px)",
          fontWeight: 800,
          letterSpacing: "-0.03em",
          lineHeight: 1.05,
          margin: "0 0 18px",
          color: "#F3EBE0",
        }}>
          Good {greetWord},{" "}
          <span style={{ color: "#FF9A4D" }}>
            {userName || "there"}.
          </span>
        </h1>

        <p style={{
          fontSize: "16px", color: "rgba(243,235,224,0.65)",
          fontWeight: 500, maxWidth: "520px", lineHeight: 1.5,
        }}>
          {pendingCount > 0
            ? `You have ${pendingCount} task${pendingCount > 1 ? "s" : ""} pending. Signal's live — let's move something forward.`
            : "All tasks completed — well done. You're ahead of the game."}
        </p>

        <div style={{
          position: "absolute", right: 0, bottom: "28px",
          ...monoSm, color: "rgba(255,154,77,0.7)",
          fontSize: "10px",
        }}>
          {mode}
        </div>

        <div style={{
          position: "absolute", right: 0, bottom: 0,
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: "13px", letterSpacing: "0.05em",
          color: "rgba(243,235,224,0.55)",
        }}>
          {clockTime}
        </div>
      </div>

      {error && (
        <div style={{
          display: "flex", alignItems: "center", gap: "8px",
          padding: "12px 16px", borderRadius: "10px", marginBottom: "18px",
          background: "rgba(255,77,77,0.12)",
          border: "1px solid rgba(255,77,77,0.35)",
          color: "#FF4D4D", fontSize: "14px",
        }}>
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          {error}
        </div>
      )}

      <div className="mo-dash-grid" style={{
        display: "grid", gridTemplateColumns: "2fr 1fr",
        gap: "18px", marginBottom: "18px",
      }}>
        <div className="glass-card" style={{ padding: "24px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "22px" }}>
            <p style={{ ...monoSm, color: "rgba(255,190,140,0.85)" }}>Total Tasks</p>
            <div style={{
              display: "flex", alignItems: "center", gap: "5px",
              fontSize: "12px", fontWeight: 600, color: "#FFC895",
              background: "rgba(255,154,77,0.14)",
              padding: "4px 9px", borderRadius: "20px",
            }}>
              ↑ {completedCount} completed
            </div>
          </div>
          <p style={{
            fontSize: "56px", fontWeight: 800,
            letterSpacing: "-0.03em", color: "#F3EBE0", lineHeight: 1,
          }}>
            {tasks.length}
          </p>
          <div style={{
            display: "flex", alignItems: "center",
            justifyContent: "space-between", marginTop: "26px",
          }}>
            <div style={{
              flex: 1, height: "4px",
              background: "rgba(255,255,255,0.12)",
              borderRadius: "4px", overflow: "hidden",
              marginRight: "16px",
            }}>
              <div style={{
                width: `${completionRate}%`, height: "100%",
                background: "#FF9A4D", borderRadius: "4px",
                boxShadow: "0 0 10px rgba(255,154,77,0.6)",
                transition: "width 0.6s ease",
              }} />
            </div>
            <span style={{ ...monoSm, color: "rgba(243,235,224,0.5)", fontSize: "11px" }}>
              {completionRate}%
            </span>
          </div>
        </div>

        <div className="glass-card" style={{
          position: "relative", padding: 0,
          minHeight: "180px",
          display: "flex", flexDirection: "column", justifyContent: "flex-end",
        }}>
          <GridBox />
          <div style={{ position: "relative", zIndex: 2, padding: "22px" }}>
            <div style={{
              color: "#FFC895", fontSize: "32px",
              fontWeight: 800, fontFamily: "Georgia, serif", lineHeight: 1,
            }}>
              &rdquo;
            </div>
            <p style={{
              fontSize: "17px", fontWeight: 500, fontStyle: "italic",
              lineHeight: 1.5, margin: "14px 0 16px",
              color: "#F3EBE0",
            }}>
              "The secret of getting ahead is getting started."
            </p>
            <p style={{ color: "#FFC895", fontSize: "13px", fontWeight: 600 }}>
              — Mark Twain
            </p>
          </div>
        </div>
      </div>

      <div className="mo-dash-grid" style={{
        display: "grid", gridTemplateColumns: "2fr 1fr", gap: "18px",
      }}>
        <div className="glass-card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            padding: "20px 24px 8px",
          }}>
            <p style={{
              fontSize: "15px", fontWeight: 700,
              letterSpacing: "-0.01em", color: "#F3EBE0",
            }}>
              Recent Tasks
            </p>
            <button
              onClick={() => navigate("/tasks")}
              style={{
                fontSize: "13px", fontWeight: 600, color: "#FFC895",
                background: "none", border: "none", cursor: "pointer",
              }}
            >
              View all
            </button>
          </div>

          {recentTasks.length === 0 ? (
            <div style={{ padding: "40px 24px", textAlign: "center" }}>
              <CheckSquare2 size={28} style={{ color: "rgba(255,255,255,0.15)", margin: "0 auto 8px" }} />
              <p style={{ color: "rgba(243,235,224,0.45)", fontSize: "14px" }}>
                No tasks yet.{" "}
                <button
                  onClick={() => navigate("/tasks")}
                  style={{ color: "#FFC895", background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}
                >
                  Create one
                </button>
              </p>
            </div>
          ) : (
            recentTasks.map((task) => {
              const pr   = PRIORITY[task.priority] || PRIORITY.medium;
              const done = task.status === "completed";
              return (
                <div
                  key={task.id}
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    padding: "16px 24px",
                    borderBottom: "1px solid rgba(255,255,255,0.07)",
                    transition: "background 0.15s ease, transform 0.15s ease",
                    cursor: "pointer",
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "rgba(255,154,77,0.06)";
                    e.currentTarget.style.transform  = "translateX(2px)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "transparent";
                    e.currentTarget.style.transform  = "translateX(0)";
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div style={{
                      width: "18px", height: "18px", borderRadius: "6px",
                      border: done ? "none" : "1.5px solid rgba(255,255,255,0.25)",
                      background: done ? "#FF9A4D" : "transparent",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      flexShrink: 0,
                    }}>
                      {done && (
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none"
                          stroke="#180a02" strokeWidth="3"
                          strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </div>
                    <span style={{
                      fontSize: "14px", fontWeight: 500,
                      color: done ? "rgba(243,235,224,0.45)" : "#F3EBE0",
                      textDecoration: done ? "line-through" : "none",
                    }}>
                      {task.title}
                    </span>
                  </div>
                  <div style={{
                    display: "flex", alignItems: "center", gap: "7px",
                    fontSize: "13px", fontWeight: 500,
                    color: "rgba(243,235,224,0.6)",
                    flexShrink: 0,
                  }}>
                    <span style={{
                      width: "7px", height: "7px",
                      borderRadius: "50%",
                      background: pr.dot,
                      display: "inline-block",
                    }} />
                    {pr.label}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="glass-card" style={{ padding: "24px" }}>
          <p style={{
            fontSize: "15px", fontWeight: 700,
            letterSpacing: "-0.01em", color: "#F3EBE0",
            marginBottom: "16px",
          }}>
            Actions
          </p>
          <Button
            variant="accent"
            onClick={handleGenerateSubtasks}
            disabled={planGenerating}
            style={{
              width: "100%", padding: "14px 18px",
              borderRadius: "10px", fontSize: "14px",
              height: "auto",
            }}
          >
            {planGenerating
              ? <Loader2 className="w-4 h-4 animate-spin" />
              : "Generate Daily Plan"}
          </Button>

          <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "6px" }}>
            {[
              { label: "→ Open Tasks",    path: "/tasks"    },
              { label: "→ View Calendar", path: "/calendar" },
              { label: "→ View Plan",     path: "/plan"     },
            ].map(({ label, path }) => (
              <button
                key={path}
                onClick={() => navigate(path)}
                style={{
                  textAlign: "left", background: "none",
                  border: "none", cursor: "pointer", padding: "6px 0",
                  fontSize: "13px", fontWeight: 500,
                  color: "rgba(243,235,224,0.5)",
                  transition: "color 0.15s",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.color = "#FFC895"; }}
                onMouseLeave={(e) => { e.currentTarget.style.color = "rgba(243,235,224,0.5)"; }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
