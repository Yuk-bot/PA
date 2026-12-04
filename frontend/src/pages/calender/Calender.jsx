import { useState, useEffect, useCallback } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Calendar,
  RefreshCw,
  Clock,
  MapPin,
  Users,
  Link as LinkIcon,
  CalendarX,
  CheckCircle2,
  AlertCircle,
  Loader,
  Unplug,
  Mail,
  Zap,
  Trash2,
  CheckSquare,
} from "lucide-react";
import {
  connectCalendar,
  checkCalendarStatus,
  getEvents,
  getFreeSlots,
  disconnectCalendar,
} from "@/services/calendarService";
import {
  checkGmailStatus,
  getGmailSuggestions,
  dismissGmailSuggestion,
  syncGmail,
} from "@/services/gmailService";
import { Separator } from "@/components/ui/separator";
import { API_BASE } from "@/services/apiConfig";
import { getLatestPlan } from "@/services/planningService";


const GHOST_ACCENT_BTN =
  "gap-2 border border-[rgba(255,154,77,0.35)] bg-[rgba(255,154,77,0.10)] text-[#FFC895] font-semibold " +
  "hover:bg-[rgba(255,154,77,0.18)] hover:text-[#FFE0C2] hover:border-[rgba(255,154,77,0.55)] backdrop-blur-md transition-all";

function formatTime(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDuration(startStr, endStr) {
  if (!startStr || !endStr) return "";
  const diff = (new Date(endStr) - new Date(startStr)) / 60000;
  if (diff < 60) return `${diff} min`;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function formatFreeMinutes(mins) {
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function groupItemsByDate(events, tasks, latestPlan) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  const groups = {};

  const addToGroup = (dateMs, item) => {
    const d = new Date(dateMs);
    d.setHours(0, 0, 0, 0);
    const key = d.toISOString();
    if (!groups[key]) {
      let label;
      if (d.getTime() === today.getTime()) label = "Today";
      else if (d.getTime() === tomorrow.getTime()) label = "Tomorrow";
      else
        label = d.toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
        });
      groups[key] = { label, dateKey: key, items: [] };
    }
    groups[key].items.push(item);
  };

  for (const event of events) {
    addToGroup(new Date(event.start).getTime(), { ...event, itemType: "event" });
  }

  for (const task of tasks) {
    if (!task.deadline) continue;
    const deadlineMs = new Date(task.deadline).getTime();
    if (isNaN(deadlineMs)) continue;
    addToGroup(deadlineMs, { ...task, itemType: "task" });
  }

  if (latestPlan && latestPlan.task_plans) {
    for (const tp of latestPlan.task_plans) {
      if (tp.task_id.startsWith("event_")) continue;
      
      for (const subtask of tp.subtasks) {
        if (!subtask.scheduled_start) continue;
        const startMs = new Date(subtask.scheduled_start).getTime();
        if (isNaN(startMs)) continue;
        
        addToGroup(startMs, {
          id: subtask.subtask_id,
          task_id: tp.task_id,
          title: `${tp.task_title}: ${subtask.title}`,
          description: subtask.description || "",
          start: subtask.scheduled_start,
          end: subtask.scheduled_end,
          priority: tp.task_priority,
          status: subtask.status,
          itemType: "scheduled_subtask",
        });
      }
    }
  }

  return Object.values(groups).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );
}


function getMeetingLink(event) {
  const desc = event.description || "";
  const match = desc.match(/https?:\/\/[^\s<"]+/);
  return match ? match[0] : null;
}

function TaskCard({ task, subtasks }) {
  const [expanded, setExpanded] = useState(false);
  const priorityColor =
    task.priority === "high"
      ? "text-[#FF8A8A] bg-[rgba(255,77,77,0.12)] border-[rgba(255,77,77,0.35)]"
      : task.priority === "low"
      ? "text-[#A9EEE8] bg-[rgba(122,223,214,0.10)] border-[rgba(122,223,214,0.32)]"
      : "text-[#FFC895] bg-[rgba(255,154,77,0.12)] border-[rgba(255,154,77,0.35)]";

  return (
    <Card className="glass-card overflow-hidden transition-all duration-200 hover:border-[rgba(255,154,77,0.4)]">
      <div className="p-4 flex items-start gap-3 cursor-pointer select-none" onClick={() => setExpanded(p => !p)}>
        <CheckSquare className="w-4 h-4 mt-0.5 shrink-0" style={{ color: '#FF9A4D' }} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="font-semibold text-[#F3EBE0] truncate">{task.title}</h4>
            <Badge className="text-[10px] border shrink-0" style={{ background: 'rgba(255,154,77,0.12)', color: '#FFC895', borderColor: 'rgba(255,154,77,0.35)' }}>
              Task
            </Badge>
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${priorityColor} shrink-0 uppercase`}
            >
              {task.priority}
            </span>
          </div>
          {task.description && (
            <p className="text-xs text-[rgba(243,235,224,0.55)] mt-1 line-clamp-2">{task.description}</p>
          )}
          <div className="flex items-center gap-1 mt-1.5 text-xs" style={{ color: '#FFC895' }}>
            <Clock className="w-3 h-3" />
            Due:{" "}
            {new Date(task.deadline).toLocaleString("en-US", {
              hour: "numeric",
              minute: "2-digit",
              hour12: true,
            })}
          </div>
          {expanded && subtasks && subtasks.length > 0 && (
            <div className="mt-3 pt-3 border-t border-[rgba(255,154,77,0.18)]">
              <p className="text-[10px] font-semibold uppercase tracking-wider mb-2" style={{ color: '#FFC895' }}>
                Subtasks
              </p>
              <div className="space-y-1.5 px-3 py-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)' }}>
                {subtasks.map((s) => (
                  <div key={s.subtask_id} className="flex items-center gap-2 text-xs text-[rgba(243,235,224,0.85)]">
                    <div className={`w-1 h-1 rounded-full ${s.status === 'completed' ? 'bg-[rgba(243,235,224,0.3)]' : 'bg-[#FF9A4D]'}`} />
                    <span className={s.status === 'completed' ? 'line-through text-[rgba(243,235,224,0.45)]' : ''}>
                      {s.title}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {expanded && (
        <div className="px-4 pb-3 border-t pt-2 flex justify-end" style={{ borderColor: 'rgba(255,154,77,0.14)', background: 'rgba(255,154,77,0.04)' }}>
          <Link to="/plan" className="text-xs font-medium hover:underline" style={{ color: '#FFC895' }}>
            View on Plan Page →
          </Link>
        </div>
      )}
    </Card>
  );
}

function SkeletonCard() {
  return (
    <div className="glass-card p-4 animate-pulse">
      <div className="flex items-start justify-between">
        <div className="flex-1 space-y-2">
          <div className="h-4 bg-[rgba(255,154,77,0.14)] rounded w-3/5" />
          <div className="flex gap-3">
            <div className="h-3 bg-[rgba(255,255,255,0.06)] rounded w-16" />
            <div className="h-3 bg-[rgba(255,255,255,0.06)] rounded w-12" />
          </div>
        </div>
        <div className="h-8 bg-[rgba(255,255,255,0.06)] rounded w-16 ml-4" />
      </div>
    </div>
  );
}

function SkeletonSection() {
  return (
    <div className="space-y-3">
      <div className="space-y-1 animate-pulse">
        <div className="h-5 bg-[rgba(255,154,77,0.14)] rounded w-24" />
        <div className="h-3 bg-[rgba(255,255,255,0.06)] rounded w-16" />
      </div>
      <div className="space-y-2">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    </div>
  );
}

function EventCard({ event, subtasks }) {
  const [expanded, setExpanded] = useState(false);
  const meetingLink = getMeetingLink(event);

  return (
    <Card className="glass-card transition-all duration-200 cursor-pointer overflow-hidden hover:border-[rgba(255,154,77,0.4)]">
      <div className="p-4" onClick={() => setExpanded((p) => !p)}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-semibold text-[#F3EBE0] truncate">
                {event.title}
              </h4>
              {event.is_all_day && (
                <Badge className="text-xs shrink-0 bg-[rgba(255,154,77,0.12)] text-[#FFC895] border border-[rgba(255,154,77,0.3)]">
                  All day
                </Badge>
              )}
            </div>

            <div className="flex items-center flex-wrap gap-3 mt-2 text-sm text-[rgba(243,235,224,0.7)]">
              {!event.is_all_day && (
                <span className="flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  {formatTime(event.start)} – {formatTime(event.end)}
                </span>
              )}
              {!event.is_all_day && (
                <span className="text-[rgba(243,235,224,0.45)] text-xs">
                  {formatDuration(event.start, event.end)}
                </span>
              )}
              {event.location && (
                <span className="flex items-center gap-1 truncate max-w-xs">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{event.location}</span>
                </span>
              )}
              {event.attendees && event.attendees.length > 0 && (
                <span className="flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  {event.attendees.length} attendee
                  {event.attendees.length !== 1 ? "s" : ""}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {meetingLink && (
              <a
                href={meetingLink}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-1 text-xs font-semibold text-[#A9EEE8] hover:text-[#D4F7F3] bg-[rgba(122,223,214,0.10)] hover:bg-[rgba(122,223,214,0.18)] border border-[rgba(122,223,214,0.35)] px-2.5 py-1.5 rounded-md transition-colors"
              >
                <LinkIcon className="w-3 h-3" />
                Join
              </a>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="text-[#FFC895] hover:text-[#FFE0C2] hover:bg-[rgba(255,154,77,0.12)] text-xs"
            >
              {expanded ? "Less" : "Details"}
            </Button>
          </div>
        </div>

        {expanded && (
          <div className="mt-3 pt-3 border-t border-[rgba(255,154,77,0.14)] space-y-2">
            {event.description && (
              <p className="text-sm text-[rgba(243,235,224,0.7)] whitespace-pre-line line-clamp-4">
                {event.description}
              </p>
            )}
            {event.attendees && event.attendees.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {event.attendees.slice(0, 5).map((email) => (
                  <span
                    key={email}
                    className="text-xs bg-[rgba(255,255,255,0.06)] border border-[rgba(255,255,255,0.08)] text-[rgba(243,235,224,0.7)] px-2 py-0.5 rounded-full"
                  >
                    {email}
                  </span>
                ))}
                {event.attendees.length > 5 && (
                  <span className="text-xs text-[rgba(243,235,224,0.45)] px-1 py-0.5">
                    +{event.attendees.length - 5} more
                  </span>
                )}
              </div>
            )}
            {subtasks && subtasks.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[rgba(255,154,77,0.14)]">
                <p className="text-xs font-semibold text-[rgba(243,235,224,0.55)] uppercase tracking-wider mb-2">
                  Generated Subtasks
                </p>
                <div className="space-y-1.5 px-3 py-2 rounded-lg" style={{ background: 'rgba(255,255,255,0.04)' }}>
                  {subtasks.map((s) => (
                    <div key={s.subtask_id} className="flex items-center gap-2 text-xs text-[rgba(243,235,224,0.7)]">
                      <div className={`w-1 h-1 rounded-full ${s.status === 'completed' ? 'bg-[rgba(243,235,224,0.3)]' : 'bg-[#FF9A4D]'}`} />
                      <span className={s.status === 'completed' ? 'line-through text-[rgba(243,235,224,0.45)]' : ''}>
                        {s.title}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

function FreeSlotCard({ slot }) {
  return (
    <div className="flex items-center justify-between p-3 rounded-lg bg-[rgba(122,223,214,0.06)] border border-[rgba(122,223,214,0.22)] hover:bg-[rgba(122,223,214,0.12)] transition-colors">
      <div className="flex items-center gap-2">
        <div className="w-2 h-2 rounded-full bg-[#7ADFD6] shrink-0" />
        <span className="text-sm font-medium text-[#F3EBE0]">
          {formatTime(slot.start)} – {formatTime(slot.end)}
        </span>
      </div>
      <span className="text-xs text-[#A9EEE8] font-semibold bg-[rgba(122,223,214,0.12)] px-2 py-1 rounded-full">
        {formatFreeMinutes(slot.duration_minutes)} free
      </span>
    </div>
  );
}

export default function CalendarPage() {
  const token = localStorage.getItem("token");
  const [searchParams, setSearchParams] = useSearchParams();

  const [isConnected, setIsConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [events, setEvents] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [freeSlots, setFreeSlots] = useState(null);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [latestPlan, setLatestPlan] = useState(null);
  const [isGmailConnected, setIsGmailConnected] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [isGmailSyncing, setIsGmailSyncing] = useState(false);
  const [gmailRunProgress, setGmailRunProgress] = useState(null);

  const oauthConnected = searchParams.get("calendar_connected");
  const oauthError = searchParams.get("error");
  const oauthEmail = searchParams.get("email");

  const loadCalendarData = useCallback(async () => {
    if (!token) return;
    setError(null);

    try {
      const [eventsResult, slotsResult, gmailStatus] = await Promise.all([
        getEvents(token, 30, 30),
        getFreeSlots(token),
        checkGmailStatus(token),
      ]);

      if (!eventsResult.connected) {
        setIsConnected(false);
        setEvents([]);
        setTasks([]);
        setFreeSlots(null);
        setIsGmailConnected(false);
        setSuggestions([]);
        return;
      }

      setIsConnected(true);
      setEvents(eventsResult.events);
      setFreeSlots(slotsResult.connected ? slotsResult : null);

      // Fetch Firestore tasks to overlay on calendar (non-critical)
      try {
        const tasksRes = await fetch(`${API_BASE}/tasks`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (tasksRes.ok) {
          const tasksData = await tasksRes.json();
          setTasks(
            (tasksData.tasks || []).filter(
              (t) => t.deadline && t.status !== "completed"
            )
          );
        }
      } catch {}
      try {
        const p = await getLatestPlan(token);
        setLatestPlan(p);
      } catch {}

      setIsGmailConnected(gmailStatus.connected);
      if (gmailStatus.connected) {
        const suggs = await getGmailSuggestions(token);
        setSuggestions(suggs.suggestions || []);
      } else {
        setSuggestions([]);
      }
    } catch (err) {
      setError(err.message || "Failed to load calendar data");
    }
  }, [token]);

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      await loadCalendarData();
      setLoading(false);
    };
    init();
  }, [loadCalendarData]);

  useEffect(() => {
    if (oauthConnected === "true") {
      setSuccessMessage(
        oauthEmail
          ? `Connected as ${oauthEmail}`
          : "Google Calendar connected successfully!"
      );
      setSearchParams({}, { replace: true });
      setIsConnected(true);
      loadCalendarData();

      const t = setTimeout(() => setSuccessMessage(null), 5000);
      return () => clearTimeout(t);
    }

    if (oauthError) {
      const readable =
        oauthError === "missing_code"
          ? "OAuth was cancelled or the code was missing."
          : oauthError === "missing_state"
            ? "OAuth state was invalid. Please try again."
            : `OAuth error: ${oauthError}`;
      setError(readable);
      setSearchParams({}, { replace: true });
    }
  }, [
    oauthConnected,
    oauthError,
    oauthEmail,
    setSearchParams,
    loadCalendarData,
  ]);

  const handleSync = async () => {
    if (!token) return;

    if (!isConnected) {
      setSyncing(true);
      setError(null);
      try {
        const { authorization_url } = await connectCalendar(token);
        window.location.href = authorization_url;
      } catch (err) {
        setError(err.message || "Failed to start Google Calendar connection");
        setSyncing(false);
      }
    } else {
      setSyncing(true);
      setError(null);
      try {
        await loadCalendarData();
        setSuccessMessage("Calendar refreshed");
        setTimeout(() => setSuccessMessage(null), 3000);
      } catch (err) {
        setError(err.message || "Failed to refresh calendar");
      } finally {
        setSyncing(false);
      }
    }
  };

  const handleDisconnect = async () => {
    if (!token) return;
    setSyncing(true);
    setError(null);
    try {
      await disconnectCalendar(token);
      setIsConnected(false);
      setEvents([]);
      setFreeSlots(null);
      setIsGmailConnected(false);
      setSuggestions([]);
      setSuccessMessage("Calendar disconnected");
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      setError(err.message || "Failed to disconnect calendar");
    } finally {
      setSyncing(false);
    }
  };

  const handleGmailSync = async (deep = false) => {
    if (!token) return;
    setIsGmailSyncing(true);
    setGmailRunProgress("Starting inbox sync...");
    setError(null);
    try {
      const res = await syncGmail(token, deep, (event) => {
        if (event.type === "agent_started") {
          setGmailRunProgress(`Running ${event.agent}...`);
        } else if (event.type === "agent_completed") {
          setGmailRunProgress(`Completed ${event.agent}.`);
        } else {
          setGmailRunProgress("Finishing inbox sync...");
        }
      });
      if (res.success) {
        const suggs = await getGmailSuggestions(token);
        setSuggestions(suggs.suggestions || []);
        setSuccessMessage(deep ? "Gmail deep sync completed" : "Gmail suggestions synced");
        setTimeout(() => setSuccessMessage(null), 3000);
      } else {
        setError(res.error || "Gmail sync failed");
      }
    } catch (err) {
      setError(err.message || "Gmail sync failed");
    } finally {
      setIsGmailSyncing(false);
      setGmailRunProgress(null);
    }
  };

  const handleAddTask = async (sug) => {
    if (!token) return;
    try {
      const deadline = sug.due_date
        ? new Date(sug.due_date).toISOString()
        : null;
      const res = await fetch(`${API_BASE}/tasks`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: sug.title,
          description: sug.description || "",
          priority: sug.urgency || "medium",
          deadline: deadline,
          estimated_hours: 1,
          tags: [],
        }),
      });

      if (!res.ok) throw new Error("Failed to create task");

      await dismissGmailSuggestion(token, sug.suggestion_id);
      setSuggestions((prev) =>
        prev.filter((s) => s.suggestion_id !== sug.suggestion_id)
      );
      setSuccessMessage("Task added successfully");
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      setError(err.message || "Failed to add task");
    }
  };

  const handleAddToCalendar = async (sug) => {
    if (!token) return;
    try {
      const deadline = sug.due_date
        ? new Date(sug.due_date).toISOString()
        : null;
      const res = await fetch(`${API_BASE}/tasks`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: sug.title,
          description: sug.description || "",
          priority: sug.urgency || "medium",
          deadline: deadline,
          estimated_hours: 1,
          tags: ["calendar"],
        }),
      });

      if (!res.ok) throw new Error("Failed to schedule event");

      await dismissGmailSuggestion(token, sug.suggestion_id);
      setSuggestions((prev) =>
        prev.filter((s) => s.suggestion_id !== sug.suggestion_id)
      );
      setSuccessMessage("Event added to calendar successfully");
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      setError(err.message || "Failed to schedule event");
    }
  };

  const handleDismissSuggestion = async (suggestionId) => {
    if (!token) return;
    try {
      await dismissGmailSuggestion(token, suggestionId);
      setSuggestions((prev) =>
        prev.filter((s) => s.suggestion_id !== suggestionId)
      );
      setSuccessMessage("Suggestion dismissed");
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      setError("Failed to dismiss suggestion");
    }
  };

  const groupedItems = groupItemsByDate(events, tasks, latestPlan);
  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="p-6 md:p-8 space-y-6 max-w-[1240px] mx-auto">
        <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4 pt-6">
          <div>
            <p style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'rgba(255,190,140,0.75)', marginBottom: '12px' }}>{'// schedule.sync'}</p>
            <h2 className="text-4xl font-extrabold text-balance" style={{ color: '#F3EBE0', letterSpacing: '-0.03em' }}>My <span style={{ color: '#FF9A4D' }}>Calendar</span></h2>
            <p className="text-sm mt-2 text-[rgba(243,235,224,0.62)]">
              {loading
                ? "Loading…"
                : isConnected
                  ? `${events.length} event${events.length !== 1 ? "s" : ""}${tasks.length > 0 ? `, ${tasks.length} task deadline${tasks.length !== 1 ? "s" : ""}` : ""}`
                  : "Connect your Google Calendar to get started"}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isConnected && !loading && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDisconnect}
                disabled={syncing}
                className="h-9 px-3.5 gap-1.5 border-[rgba(255,77,77,0.35)] bg-[rgba(255,77,77,0.08)] text-[#FF8A8A] hover:bg-[rgba(255,77,77,0.16)] hover:text-[#FFB0B0] hover:border-[rgba(255,77,77,0.55)] backdrop-blur-md transition-colors"
              >
                <Unplug className="w-3.5 h-3.5" />
                Disconnect
              </Button>
            )}

            <Button
              variant={isConnected ? "outline" : "accent"}
              onClick={handleSync}
              disabled={syncing || loading}
              className={
                isConnected
                  ? `h-9 px-3.5 ${GHOST_ACCENT_BTN}`
                  : "h-9 px-3.5 gap-2"
              }
            >
              {syncing ? (
                <Loader className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              {syncing
                ? isConnected
                  ? "Refreshing…"
                  : "Connecting…"
                : isConnected
                  ? "Refresh"
                  : "Sync Google Calendar"}
            </Button>
          </div>
        </div>

        {successMessage && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-[10px] text-sm backdrop-blur-md border border-[rgba(122,223,214,0.35)] bg-[rgba(122,223,214,0.10)] text-[#A9EEE8]">
            <CheckCircle2 className="w-4 h-4 text-[#7ADFD6] shrink-0" />
            {successMessage}
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-[10px] text-sm backdrop-blur-md border border-[rgba(255,77,77,0.35)] bg-[rgba(255,77,77,0.10)] text-[#FF8A8A]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {!loading && !isConnected && (
          <Card className="glass-card p-10">
            <div className="flex flex-col items-center justify-center text-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-[rgba(255,154,77,0.10)] border border-[rgba(255,154,77,0.3)] flex items-center justify-center">
                <Calendar className="w-8 h-8 text-[#FF9A4D]" />
              </div>
              <div>
                <h3 className="font-semibold text-[#F3EBE0] text-lg">
                  No calendar connected
                </h3>
                <p className="text-[rgba(243,235,224,0.55)] text-sm mt-1 max-w-xs">
                  Click{" "}
                  <span className="font-medium text-[rgba(243,235,224,0.85)]">
                    Sync Google Calendar
                  </span>{" "}
                  to connect your account and see your events here.
                </p>
              </div>
              <Button
                onClick={handleSync}
                disabled={syncing}
                variant="accent"
                className="h-10 px-4 gap-2 mt-2"
              >
                {syncing ? (
                  <Loader className="w-4 h-4 animate-spin" />
                ) : (
                  <Calendar className="w-4 h-4" />
                )}
                {syncing ? "Connecting…" : "Connect Google Calendar"}
              </Button>
            </div>
          </Card>
        )}

        {loading && (
          <div className="space-y-6">
            <SkeletonSection />
            <SkeletonSection />
          </div>
        )}

        {!loading && isConnected && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-6">
              {groupedItems.length === 0 ? (
                <Card className="glass-card p-8">
                  <div className="flex flex-col items-center text-center gap-3">
                    <CalendarX className="w-10 h-10 text-[rgba(255,154,77,0.4)]" />
                    <div>
                      <p className="font-medium text-[rgba(243,235,224,0.85)]">
                        No upcoming events or task deadlines
                      </p>
                      <p className="text-sm text-[rgba(243,235,224,0.45)] mt-0.5">
                        Your next 30 days look free.
                      </p>
                    </div>
                  </div>
                </Card>
              ) : (
                groupedItems.map(({ label, dateKey, items }) => (
                  <div key={dateKey} className="space-y-3">
                    <div>
                      <h3 className="text-lg font-semibold text-[#F3EBE0]">
                        {label}
                      </h3>
                      <p className="text-xs text-[rgba(243,235,224,0.55)] mt-0.5">
                        {items.filter((i) => i.itemType === "event").length > 0 &&
                          `${items.filter((i) => i.itemType === "event").length} event${items.filter((i) => i.itemType === "event").length !== 1 ? "s" : ""}`}
                        {items.filter((i) => i.itemType === "event").length > 0 &&
                          (items.filter((i) => i.itemType === "task").length > 0 || items.filter((i) => i.itemType === "scheduled_subtask").length > 0) && " · "}
                        {items.filter((i) => i.itemType === "task").length > 0 &&
                          `${items.filter((i) => i.itemType === "task").length} task deadline${items.filter((i) => i.itemType === "task").length !== 1 ? "s" : ""}`}
                        {items.filter((i) => i.itemType === "task").length > 0 &&
                          items.filter((i) => i.itemType === "scheduled_subtask").length > 0 && " · "}
                        {items.filter((i) => i.itemType === "scheduled_subtask").length > 0 &&
                          `${items.filter((i) => i.itemType === "scheduled_subtask").length} work session${items.filter((i) => i.itemType === "scheduled_subtask").length !== 1 ? "s" : ""}`}
                      </p>
                    </div>

                    <div className="space-y-2">
                      {items.map((item) => {
                        if (item.itemType === "task") {
                          const taskSubtasks = latestPlan?.task_plans?.find((tp) => tp.task_id === item.id)?.subtasks || [];
                          return <TaskCard key={`task-${item.id}`} task={item} subtasks={taskSubtasks} />;
                        } else if (item.itemType === "scheduled_subtask") {
                          return (
                            <Card key={`subtask-${item.id}`} className="glass-card transition-all duration-200 p-4 hover:border-[rgba(122,223,214,0.4)]">
                              <div className="flex items-start gap-3">
                                <CheckCircle2 className={`w-4 h-4 mt-0.5 shrink-0 ${item.status === 'completed' ? 'text-[rgba(122,223,214,0.45)]' : 'text-[#7ADFD6]'}`} />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <h4 className={`font-semibold text-[#F3EBE0] truncate ${item.status === 'completed' ? 'line-through text-[rgba(243,235,224,0.45)]' : ''}`}>
                                      {item.title}
                                    </h4>
                                    <Badge className="text-[10px] bg-[rgba(122,223,214,0.10)] text-[#A9EEE8] border border-[rgba(122,223,214,0.32)] shrink-0">
                                      Schedule Block
                                    </Badge>
                                    {item.priority && (
                                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-[rgba(122,223,214,0.32)] bg-[rgba(122,223,214,0.08)] text-[#A9EEE8] shrink-0 uppercase">
                                        {item.priority}
                                      </span>
                                    )}
                                  </div>
                                  {item.description && (
                                    <p className="text-xs text-[rgba(243,235,224,0.55)] mt-1 line-clamp-2">{item.description}</p>
                                  )}
                                  <div className="flex items-center gap-3 mt-2 text-sm text-[rgba(243,235,224,0.7)]">
                                    <span className="flex items-center gap-1">
                                      <Clock className="w-3.5 h-3.5 shrink-0" />
                                      {formatTime(item.start)} – {formatTime(item.end)}
                                    </span>
                                    <span className="text-[rgba(243,235,224,0.45)] text-xs">
                                      {formatDuration(item.start, item.end)}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </Card>
                          );
                        } else {
                          const eventSubtasks = latestPlan?.task_plans?.find((tp) => tp.task_id === "event_" + item.event_id)?.subtasks || [];
                          return <EventCard key={item.event_id} event={item} subtasks={eventSubtasks} />;
                        }
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-4">
              <Card className="glass-card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-semibold text-[#F3EBE0] flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#FF9A4D]" />
                      Free Time Today
                    </h3>
                    <p className="text-xs text-[rgba(243,235,224,0.55)] mt-0.5">{today}</p>
                  </div>
                  {freeSlots && freeSlots.total_free_minutes > 0 && (
                    <Badge
                      variant="outline"
                      className="text-[#A9EEE8] border-[rgba(122,223,214,0.35)] bg-[rgba(122,223,214,0.10)] text-xs font-semibold"
                    >
                      {formatFreeMinutes(freeSlots.total_free_minutes)} total
                    </Badge>
                  )}
                </div>

                {!freeSlots ? (
                  <div className="space-y-2 animate-pulse">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-10 bg-[rgba(255,255,255,0.06)] rounded-lg" />
                    ))}
                  </div>
                ) : freeSlots.free_slots.length === 0 ? (
                  <div className="text-center py-6">
                    <p className="text-sm text-[rgba(243,235,224,0.55)]">
                      No free slots today
                    </p>
                    <p className="text-xs text-[rgba(243,235,224,0.45)] mt-0.5">
                      Looks like a fully packed day!
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {freeSlots.free_slots.map((slot, i) => (
                      <FreeSlotCard key={i} slot={slot} />
                    ))}
                  </div>
                )}
              </Card>

              {isGmailConnected && (
                <Card className="glass-card p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[#FF9A4D]" />
                      <h3 className="font-semibold text-[#F3EBE0]">
                        Gmail Suggestions
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => handleGmailSync(false)}
                        disabled={isGmailSyncing}
                        className="text-[#FFC895] hover:text-[#FFE0C2] hover:bg-[rgba(255,154,77,0.12)]"
                        title="Sync Gmail (Incremental)"
                      >
                        {isGmailSyncing ? (
                          <Loader className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => handleGmailSync(true)}
                        disabled={isGmailSyncing}
                        className="text-xs border-[rgba(255,154,77,0.35)] bg-[rgba(255,154,77,0.10)] text-[#FFC895] hover:bg-[rgba(255,154,77,0.18)] hover:text-[#FFE0C2]"
                      >
                        Deep Sync
                      </Button>
                    </div>
                  </div>

                  <Separator className="bg-[rgba(255,154,77,0.14)]" />

                  {gmailRunProgress && (
                    <p className="text-xs text-[#FFC895]" role="status" aria-live="polite">
                      {gmailRunProgress}
                    </p>
                  )}

                  {suggestions.length > 0 ? (
                    <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                      {suggestions.map((s) => (
                        <div
                          key={s.suggestion_id}
                          className="p-3 rounded-lg border border-[rgba(255,154,77,0.16)] bg-[rgba(255,255,255,0.03)] space-y-2"
                        >
                          <div>
                            <p className="font-semibold text-[#F3EBE0] text-xs">
                              {s.title}
                            </p>
                            {s.description && (
                              <p className="text-[11px] text-[rgba(243,235,224,0.7)] mt-0.5 leading-relaxed">
                                {s.description}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1">
                            {s.due_date && (
                              <span className="text-[9px] font-medium bg-[rgba(255,255,255,0.05)] border border-[rgba(255,255,255,0.1)] text-[rgba(243,235,224,0.75)] px-1 rounded">
                                Due: {s.due_date}
                              </span>
                            )}
                            {s.urgency && (
                              <span
                                className={`text-[9px] font-semibold px-1 rounded uppercase ${s.urgency === "high"
                                  ? "bg-[rgba(255,77,77,0.12)] text-[#FF8A8A] border border-[rgba(255,77,77,0.35)]"
                                  : s.urgency === "medium"
                                    ? "bg-[rgba(255,154,77,0.12)] text-[#FFC895] border border-[rgba(255,154,77,0.35)]"
                                    : "bg-[rgba(122,223,214,0.10)] text-[#A9EEE8] border border-[rgba(122,223,214,0.32)]"
                                  }`}
                              >
                                {s.urgency}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 pt-1">
                            <Button
                              size="xs"
                              variant="accent"
                              onClick={() => handleAddToCalendar(s)}
                              className="text-[10px]"
                            >
                              Add to Calendar
                            </Button>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => handleAddTask(s)}
                              className="text-[10px] border-[rgba(255,154,77,0.35)] bg-transparent text-[#FFC895] hover:bg-[rgba(255,154,77,0.12)] hover:text-[#FFE0C2]"
                            >
                              Add to Task
                            </Button>
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              onClick={() =>
                                handleDismissSuggestion(s.suggestion_id)
                              }
                              className="ml-auto text-[rgba(243,235,224,0.45)] hover:text-[#FF4D4D] hover:bg-[rgba(255,77,77,0.12)]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-6 space-y-3">
                      <div className="space-y-1">
                        <CheckCircle2 className="w-6 h-6 text-[#7ADFD6] mx-auto" />
                        <p className="text-xs font-semibold text-[#F3EBE0]">
                          All caught up
                        </p>
                        <p className="text-[10px] text-[rgba(243,235,224,0.55)]">
                          No actionable tasks in emails.
                        </p>
                      </div>
                      <Button
                        size="xs"
                        onClick={() => handleGmailSync(false)}
                        disabled={isGmailSyncing}
                        variant="accent"
                        className="mx-auto gap-1 text-[10px]"
                      >
                        {isGmailSyncing ? (
                          <Loader className="w-3 h-3 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3 h-3" />
                        )}
                        Sync Gmail
                      </Button>
                    </div>
                  )}
                </Card>
              )}

              <Card className="glass-card p-4">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-[#7ADFD6] animate-pulse" />
                  <span className="text-xs font-medium text-[rgba(243,235,224,0.85)]">
                    Google Calendar connected
                  </span>
                </div>
                <p className="text-xs text-[rgba(243,235,224,0.45)] mt-1 pl-4">
                  Events sync automatically on refresh
                </p>
              </Card>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}