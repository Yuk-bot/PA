import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GripVertical,
  Loader,
  Plus,
  RefreshCw,
  Trash2,
  Pencil,
  Check,
  X,
  CalendarDays,
  Zap,
  Coffee,
} from "lucide-react";
import {
  generatePlan,
  getLatestPlan,
  reorderSubtasks,
  updateSubtask,
  addSubtask,
  deleteSubtask,
  regeneratePlan,
  generateSubtasks,
  schedulePlan,
  generateMixedSchedule,
} from "@/services/planningService";

function fmt(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function fmtDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function fmtMins(mins) {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

const PRIORITY_STYLES = {
  high: "bg-red-500/100/15 text-red-300 border-red-500/30",
  medium: "bg-amber-500/100/15 text-amber-300 border-amber-500/30",
  low: "bg-emerald-500/100/15 text-emerald-300 border-emerald-500/30",
};

function SummaryCard({ summary, planId }) {
  if (!summary) return null;
  const { total_tasks, tasks_scheduled, tasks_cannot_complete, total_subtasks, scheduled_subtasks, unscheduled_subtasks, total_scheduled_hours, breaks_inserted, schedule_days_span, warnings } = summary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
        {[
          { label: "tasks planned", value: total_tasks },
          { label: "fully scheduled", value: tasks_scheduled },
          { label: "hours booked", value: `${total_scheduled_hours}h` },
          { label: "days covered", value: schedule_days_span || 1 },
        ].map(({ label, value }) => (
          <p key={label} className="text-base text-[#9A8F84]">
            <span className="text-2xl font-semibold text-[#F3EBE0] mr-2 tabular-nums">{value}</span>
            {label}
          </p>
        ))}
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2 text-base">
        <span className="flex items-center gap-1.5 text-[#C9BCAE]">
          <Zap className="w-3.5 h-3.5 text-[#FFB27A]" />
          {scheduled_subtasks} of {total_subtasks} subtasks scheduled
        </span>
        {breaks_inserted > 0 && (
          <span className="flex items-center gap-1.5 text-[#C9BCAE]">
            <Coffee className="w-3.5 h-3.5 text-amber-500" />
            {breaks_inserted} breaks auto-inserted
          </span>
        )}
        {unscheduled_subtasks > 0 && (
          <span className="flex items-center gap-1.5 text-red-300 font-medium">
            <AlertCircle className="w-3.5 h-3.5" />
            {unscheduled_subtasks} subtasks couldn't be scheduled
          </span>
        )}
      </div>

      {warnings.length > 0 && (
        <div className="space-y-2">
          {tasks_cannot_complete > 0 && (
            <div className="flex items-start gap-3 p-3 rounded-lg bg-red-500/10 border border-red-500/30">
              <AlertTriangle className="w-4 h-4 text-red-300 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-red-300">
                  {tasks_cannot_complete} task{tasks_cannot_complete !== 1 ? "s" : ""} cannot be completed on time
                </p>
                <p className="text-xs text-red-300 mt-0.5">
                  Lower-priority tasks were deferred. See task cards below for details.
                </p>
              </div>
            </div>
          )}
          {warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30">
              <AlertCircle className="w-3.5 h-3.5 text-amber-300 mt-0.5 shrink-0" />
              <p className="text-xs text-amber-200">{w}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const DIFFICULTY_COLORS = {
  hard: "bg-red-500/10 text-red-300 border-red-500/25",
  medium: "bg-amber-500/10 text-amber-300 border-amber-500/25",
  easy: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25"
};

function SortableSubtaskCard({ subtask, planId, taskId, token, onDeleted, onUpdated, difficulty, isGrouped, parentTaskTitle, hideGrip }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: subtask.subtask_id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(subtask.title);
  const [editMins, setEditMins] = useState(subtask.estimated_minutes);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const saveEdit = async () => {
    setSaving(true);
    try {
      await updateSubtask(token, planId, subtask.subtask_id, taskId, {
        title: editTitle.trim() || subtask.title,
        estimated_minutes: Math.max(15, Math.min(180, parseInt(editMins) || 30)),
      });
      onUpdated();
      setEditing(false);
    } catch {
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteSubtask(token, planId, subtask.subtask_id, taskId);
      onDeleted(subtask.subtask_id);
    } catch {
      setDeleting(false);
    }
  };

  const isScheduled = !!subtask.scheduled_start;

  return (
    <div ref={hideGrip ? null : setNodeRef} style={hideGrip ? {} : style} className="group">
      <div className={`flex items-start gap-3 px-3 py-3.5 rounded-lg transition-colors duration-150 ${isDragging
        ? "bg-[#FF8A3D]/10"
        : "hover:bg-white/[0.04]"
        }`}>
        {!hideGrip && (
          <button
            {...attributes}
            {...listeners}
            className="mt-0.5 p-0.5 text-white/30 hover:text-[#F3EBE0] cursor-grab active:cursor-grabbing touch-none shrink-0"
          >
            <GripVertical className="w-4 h-4" />
          </button>
        )}

        <div className="flex-1 min-w-0">
          {parentTaskTitle && (
            <p className="text-[10px] uppercase font-bold tracking-wider text-[#FFB27A] mb-0.5">{parentTaskTitle}</p>
          )}
          {editing ? (
            <div className="space-y-1.5">
              <Input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="h-7 text-sm border-white/15"
                autoFocus
              />
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#9A8F84]">Duration (min):</span>
                <Input
                  type="number"
                  value={editMins}
                  onChange={(e) => setEditMins(e.target.value)}
                  className="h-6 w-20 text-xs border-white/15"
                  min={15}
                  max={180}
                />
              </div>
            </div>
          ) : (
            <p className="text-lg text-[#F3EBE0] leading-snug">{subtask.title}</p>
          )}

          <div className="flex items-center gap-3 mt-1.5 flex-wrap">
            {isScheduled ? (
              <span className="text-sm flex items-center gap-1.5" style={{ color: '#FFB27A' }}>
                <Clock className="w-3.5 h-3.5" />
                {fmt(subtask.scheduled_start)} – {new Date(subtask.scheduled_end).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true })}
              </span>
            ) : (
              <span className="text-sm text-[#8A7F74] italic">Not yet scheduled</span>
            )}
            <span className="text-sm text-[#8A7F74]">{fmtMins(subtask.estimated_minutes)}</span>
            {difficulty && (
              <Badge variant="outline" className={`text-[9px] px-1.5 py-0 h-4 uppercase ${DIFFICULTY_COLORS[difficulty] || ""}`}>
                {difficulty}
              </Badge>
            )}
            {isGrouped && (
              <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 bg-blue-50 text-blue-700 border-blue-100">
                Group
              </Badge>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {editing ? (
            <>
              <Button size="icon-xs" variant="ghost" onClick={saveEdit} disabled={saving} className="w-6 h-6 text-emerald-300 hover:bg-emerald-500/100/10">
                {saving ? <Loader className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
              </Button>
              <Button size="icon-xs" variant="ghost" onClick={() => { setEditing(false); setEditTitle(subtask.title); setEditMins(subtask.estimated_minutes); }} className="w-6 h-6 text-[#8A7F74] hover:bg-white/10">
                <X className="w-3 h-3" />
              </Button>
            </>
          ) : (
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => setEditing(true)}
              className="w-6 h-6 text-white/30 hover:text-[#F3EBE0] hover:bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <Pencil className="w-3 h-3" />
            </Button>
          )}
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={handleDelete}
            disabled={deleting}
            className="w-6 h-6 text-white/30 hover:text-red-300 hover:bg-red-500/100/10 opacity-0 group-hover:opacity-100 transition-opacity"
          >
            {deleting ? <Loader className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
          </Button>
        </div>
      </div>
    </div>
  );
}

function AddSubtaskForm({ planId, taskId, token, onAdded }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [mins, setMins] = useState(30);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (!title.trim()) return;
    setLoading(true);
    try {
      await addSubtask(token, planId, {
        title: title.trim(),
        estimated_minutes: Math.max(15, parseInt(mins) || 30),
        task_id: taskId,
      });
      setTitle("");
      setMins(30);
      setOpen(false);
      onAdded();
    } catch {
    } finally {
      setLoading(false);
    }
  };

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="w-full text-xs hover:bg-white/5 border border-dashed border-white/15 hover:border-[#FF8A3D]/40 mt-1"
        style={{ color: '#FFB27A' }}
      >
        <Plus className="w-3.5 h-3.5 mr-1" />
        Add subtask
      </Button>
    );
  }

  return (
    <div className="mt-2 p-3 rounded-lg border space-y-2" style={{ borderColor: 'rgba(255,138,61,0.3)', background: 'rgba(255,255,255,0.04)' }}>
      <Input
        placeholder="Subtask title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        className="h-8 text-sm border-white/15"
        autoFocus
      />
      <div className="flex items-center gap-2">
        <span className="text-xs text-[#9A8F84] whitespace-nowrap">Duration (min):</span>
        <Input
          type="number"
          value={mins}
          onChange={(e) => setMins(e.target.value)}
          className="h-7 w-20 text-xs border-white/15"
          min={15}
          max={180}
        />
        <div className="flex gap-1 ml-auto">
          <Button size="xs" onClick={submit} disabled={loading || !title.trim()} className="h-7 text-xs text-white" style={{ background: '#FF8A3D', color: '#1a0d04' }}>
            {loading ? <Loader className="w-3 h-3 animate-spin" /> : "Add"}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setOpen(false)} className="h-7 text-xs">
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

function TaskPlanCard({ taskPlan, planId, token, onReorder, onMutate, plan, index }) {
  const [collapsed, setCollapsed] = useState(false);
  const [subtasks, setSubtasks] = useState(taskPlan.subtasks ?? []);

  useEffect(() => {
    setSubtasks(taskPlan.subtasks ?? []);
  }, [taskPlan]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = async ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const oldIdx = subtasks.findIndex((s) => s.subtask_id === active.id);
    const newIdx = subtasks.findIndex((s) => s.subtask_id === over.id);
    const reordered = arrayMove(subtasks, oldIdx, newIdx);
    setSubtasks(reordered);
    try {
      await reorderSubtasks(token, planId, taskPlan.task_id, reordered.map((s) => s.subtask_id));
    } catch {
      setSubtasks(subtasks);
    }
    onReorder();
  };

  const handleDeleted = (subtaskId) => {
    setSubtasks((prev) => prev.filter((s) => s.subtask_id !== subtaskId));
  };

  const priorityStyle = PRIORITY_STYLES[taskPlan.task_priority] || PRIORITY_STYLES.medium;

  return (
    <section className="text-[#F3EBE0] rounded-xl border border-white/10 bg-white/[0.03] p-5 sm:p-6">
      <div
        className="flex items-start gap-4 cursor-pointer select-none"
        onClick={() => setCollapsed((p) => !p)}
      >
        <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 text-sm font-medium text-[#C9BCAE] tabular-nums">
          {(index ?? 0) + 1}
        </span>
        <div className="flex-1 min-w-0">
          <h3 className="text-xl sm:text-2xl font-semibold leading-snug text-[#F3EBE0]">{taskPlan.task_title}</h3>
          <div className="flex items-center gap-x-4 gap-y-1 mt-1.5 text-[15px] text-[#9A8F84] flex-wrap">
            <span className={taskPlan.task_priority === "high" ? "text-red-300" : taskPlan.task_priority === "low" ? "text-emerald-300" : "text-amber-300"}>
              {taskPlan.task_priority} priority
            </span>
            {taskPlan.task_deadline && <span>Due {fmtDate(taskPlan.task_deadline)}</span>}
            <span>{subtasks.length} subtasks</span>
            <span>Score {taskPlan.priority_score.toFixed(2)}</span>
            {taskPlan.can_complete_on_time ? (
              <span className="flex items-center gap-1 text-emerald-300">
                <CheckCircle2 className="w-4 h-4" /> On time
              </span>
            ) : (
              <span className="flex items-center gap-1 text-red-300">
                <AlertTriangle className="w-4 h-4" /> At risk
              </span>
            )}
          </div>
          {taskPlan.warning && (
            <p className="text-sm text-red-300 mt-2 flex items-start gap-1.5">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              {taskPlan.warning}
            </p>
          )}
        </div>
        <button className="text-[#8A7F74] hover:text-[#C9BCAE] shrink-0 mt-1" aria-label={collapsed ? "Expand" : "Collapse"}>
          {collapsed ? <ChevronDown className="w-5 h-5" /> : <ChevronUp className="w-5 h-5" />}
        </button>
      </div>

      {!collapsed && (
        <div className="mt-4 pt-3 border-t border-white/[0.08] space-y-0.5">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={subtasks.map((s) => s.subtask_id)} strategy={verticalListSortingStrategy}>
              {subtasks.map((subtask) => (
                <SortableSubtaskCard
                  key={subtask.subtask_id}
                  subtask={subtask}
                  planId={planId}
                  taskId={taskPlan.task_id}
                  token={token}
                  onDeleted={handleDeleted}
                  onUpdated={onMutate}
                  difficulty={plan?.difficulty_levels?.[subtask.subtask_id]}
                  isGrouped={plan?.dependency_groups?.some(groupStr => groupStr.split(",").includes(subtask.subtask_id))}
                />
              ))}
            </SortableContext>
          </DndContext>
          <AddSubtaskForm planId={planId} taskId={taskPlan.task_id} token={token} onAdded={onMutate} />
        </div>
      )}
    </section>
  );
}

export default function PlanPage() {
  const token = localStorage.getItem("token");
  const navigate = useNavigate();

  const [plan, setPlan] = useState(null);
  const [scheduleMode, setScheduleMode] = useState("sequential");
  const [generatingMixed, setGeneratingMixed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generatingSubtasks, setGeneratingSubtasks] = useState(false);
  const [schedulingPlan, setSchedulingPlan] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [workflowProgress, setWorkflowProgress] = useState(null);
  const [reorderNotice, setReorderNotice] = useState(false);

  const flash = (msg) => {
    setSuccess(msg);
    setTimeout(() => setSuccess(null), 4000);
  };

  const updateWorkflowProgress = (event) => {
    if (event.type === "agent_started") {
      setWorkflowProgress(`Running ${event.agent}...`);
    } else if (event.type === "workflow_started") {
      setWorkflowProgress(`Starting ${(event.workflow || "workflow").replace(/_/g, " ")}...`);
    } else if (event.type === "agent_completed") {
      setWorkflowProgress(`Completed ${event.agent}.`);
    } else if (event.type === "agent_failed") {
      setWorkflowProgress(`Failed ${event.agent}.`);
    } else {
      setWorkflowProgress("Finishing workflow...");
    }
  };

  const loadPlan = useCallback(async () => {
    if (!token) return;
    try {
      const p = await getLatestPlan(token);
      setPlan(p);
    } catch {
      setPlan(null);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPlan();
  }, [loadPlan]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    setWorkflowProgress("Starting plan generation...");
    try {
      const result = await generatePlan(token, updateWorkflowProgress);
      setPlan(result.plan);
      flash("Plan generated successfully!");
    } catch (err) {
      setError(err.message || "Failed to generate plan");
    } finally {
      setGenerating(false);
      setWorkflowProgress(null);
    }
  };

  const handleGenerateSubtasks = async () => {
    setGeneratingSubtasks(true);
    setError(null);
    setWorkflowProgress("Starting subtask generation...");
    try {
      const result = await generateSubtasks(token, updateWorkflowProgress);
      setPlan(result.plan);
      flash("Subtasks generated! Now generate your plan to schedule them.");
    } catch (err) {
      setError(err.message || "Failed to generate subtasks");
    } finally {
      setGeneratingSubtasks(false);
      setWorkflowProgress(null);
    }
  };

  const handleSchedulePlan = async () => {
    if (!plan) return;
    setSchedulingPlan(true);
    setError(null);
    setWorkflowProgress("Starting schedule generation...");
    try {
      const result = await schedulePlan(token, plan.plan_id, updateWorkflowProgress);
      setPlan(result.plan);
      flash("Plan scheduled successfully!");
    } catch (err) {
      setError(err.message || "Failed to schedule plan");
    } finally {
      setSchedulingPlan(false);
      setWorkflowProgress(null);
    }
  };

  const handleRegenerate = async () => {
    if (!plan) return;
    setRegenerating(true);
    setError(null);
    setReorderNotice(false);
    setWorkflowProgress("Starting schedule regeneration...");
    try {
      const result = await regeneratePlan(token, plan.plan_id, updateWorkflowProgress);
      setPlan(result.plan);
      flash("Schedule regenerated!");
    } catch (err) {
      setError(err.message || "Failed to regenerate");
    } finally {
      setRegenerating(false);
      setWorkflowProgress(null);
    }
  };

  const handleMutate = () => {
    setReorderNotice(true);
  };

  const handleReorder = () => {
    setReorderNotice(true);
  };

  const handleGenerateMixed = async () => {
    if (!plan) return;
    setGeneratingMixed(true);
    setError(null);
    setWorkflowProgress("Starting engagement schedule...");
    try {
      await generateMixedSchedule(token, updateWorkflowProgress);
      await loadPlan();
      flash("Engagement schedule generated successfully!");
    } catch (err) {
      setError(err.message || "Failed to generate mixed schedule");
    } finally {
      setGeneratingMixed(false);
      setWorkflowProgress(null);
    }
  };

  const getMixedFlatSchedule = () => {
    const scheduled = [];
    const unscheduled = [];
    (plan?.mixed_task_plans ?? []).forEach((tp) => {
      (tp.subtasks ?? []).forEach((sub) => {
        const item = {
          ...sub,
          taskId: tp.task_id,
          parentTaskTitle: tp.task_title,
          priority: tp.task_priority,
        };
        if (sub.scheduled_start) {
          scheduled.push(item);
        } else {
          unscheduled.push(item);
        }
      });
    });
    scheduled.sort((a, b) => new Date(a.scheduled_start) - new Date(b.scheduled_start));
    return { scheduled, unscheduled };
  };

  if (loading) {
    return (
      <main className="flex-1 overflow-y-auto">
        <div className="p-6 md:p-8 flex items-center justify-center min-h-[60vh]">
          <div className="flex flex-col items-center gap-3 text-[#8A7F74]">
            <Loader className="w-8 h-8 animate-spin" />
            <p className="text-sm">Loading your plan…</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="my-6 md:my-10 mx-4 md:mx-auto max-w-4xl rounded-2xl border border-white/10 bg-[#0d0907]/85 backdrop-blur-md p-6 md:p-10 space-y-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-3xl md:text-4xl font-semibold text-[#F3EBE0] tracking-tight">
              Your Plan
            </h2>
            <p className="text-base text-[#9A8F84] mt-1.5">
              {plan
                ? `${plan.task_plans?.length ?? 0} tasks · Generated ${new Date(plan.created_at * 1000).toLocaleDateString()}`
                : "No plan yet — generate one from your pending tasks"}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {plan && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleRegenerate}
                disabled={regenerating}
                className="gap-2 bg-transparent border-white/20 text-[#F3EBE0] hover:bg-white/10 hover:text-[#F3EBE0]"
              >
                {regenerating ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Regenerate
              </Button>
            )}
            {plan && plan.status === "draft" && (
              <Button
                size="sm"
                onClick={handleSchedulePlan}
                disabled={schedulingPlan}
                className="bg-[#FF8A3D] hover:bg-[#FF8A3D] hover:brightness-110 text-[#1a0d04]"
              >
                {schedulingPlan ? "Saving Plan..." : "Save Plan"}
              </Button>
            )}
            {plan && plan.status === "active" && (
              <Button
                size="sm"
                disabled
                className="bg-white/5 text-[#9A8F84] border border-white/10 cursor-not-allowed gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                Saved & Active
              </Button>
            )}
            <Button
              size="sm"
              onClick={handleGenerateSubtasks}
              disabled={generatingSubtasks}
              className="gap-2 text-white"
              style={{ background: '#FF8A3D', color: '#1a0d04' }}
            >
              {generatingSubtasks ? <Loader className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              {generatingSubtasks ? "Generating..." : plan ? "Regenerate Subtasks" : "Generate Subtasks"}
            </Button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-300 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}

        {success && (
          <div className="flex items-center gap-2 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-emerald-300 text-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {success}
          </div>
        )}

        {workflowProgress && (
          <div className="text-sm text-[#FFC895]" role="status" aria-live="polite">
            {workflowProgress}
          </div>
        )}

        {reorderNotice && (
          <div className="flex items-center justify-between p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg">
            <div className="flex items-center gap-2 text-amber-200 text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              You've made edits — regenerate to update the schedule timing.
            </div>
            <Button size="xs" variant="outline" onClick={handleRegenerate} disabled={regenerating} className="text-xs border-amber-500/40 text-amber-200 hover:bg-amber-500/100/15">
              {regenerating ? <Loader className="w-3 h-3 animate-spin" /> : "Regenerate now"}
            </Button>
          </div>
        )}

        {!plan && !generating && (
          <Card className="text-[#F3EBE0] border-white/10 bg-gradient-to-br from-white/[0.04] to-white/[0.02] p-12">
            <div className="flex flex-col items-center text-center gap-5">
              <div className="w-20 h-20 rounded-2xl flex items-center justify-center" style={{ background: 'rgba(255,138,61,0.1)', border: '1px solid rgba(255,138,61,0.3)' }}>
                <Zap className="w-10 h-10" style={{ color: '#FFB27A' }} />
              </div>
              <div>
                <h3 className="text-xl font-semibold text-[#F3EBE0]">No plan yet</h3>
                <p className="text-[#9A8F84] text-sm mt-2 max-w-sm">
                  Click "Generate Subtasks" to let the AI analyze all your pending tasks and calendar events, break them down into actionable subtasks, and prepare your schedule.
                </p>
              </div>
              <Button onClick={handleGenerateSubtasks} disabled={generatingSubtasks} className="gap-2 text-white px-6" style={{ background: '#FF8A3D', color: '#1a0d04' }}>
                {generatingSubtasks ? <Loader className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                {generatingSubtasks ? "Generating..." : "Generate Subtasks"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => navigate("/tasks")} className="text-[#9A8F84] hover:text-[#F3EBE0] text-xs">
                Go to Tasks →
              </Button>
            </div>
          </Card>
        )}

        {plan && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-2 border border-white/10 rounded-lg p-1 bg-white/[0.06] w-fit">
                <Button
                  size="sm"
                  onClick={() => setScheduleMode("sequential")}
                  className={`text-xs h-7 px-3 font-medium ${scheduleMode === "sequential" ? "bg-[#FF8A3D] text-[#1a0d04] shadow-sm hover:bg-[#FF8A3D]" : "bg-transparent text-[#C9BCAE] hover:bg-white/10 hover:text-[#F3EBE0]"}`}
                >
                  Sequential View
                </Button>
                <Button
                  size="sm"
                  onClick={() => setScheduleMode("mixed")}
                  className={`text-xs h-7 px-3 font-medium ${scheduleMode === "mixed" ? "bg-[#FF8A3D] text-[#1a0d04] shadow-sm hover:bg-[#FF8A3D]" : "bg-transparent text-[#C9BCAE] hover:bg-white/10 hover:text-[#F3EBE0]"}`}
                >
                  Mixed (Engagement)
                </Button>
              </div>
              {scheduleMode === "mixed" && plan.engagement_score !== undefined && (
                <div className="text-xs text-[#9A8F84] font-medium">
                  Engagement Score: <span className="text-violet-600 font-bold text-sm">{plan.engagement_score}%</span>
                </div>
              )}
              {scheduleMode === "mixed" && plan.mixed_task_plans?.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleGenerateMixed}
                  disabled={generatingMixed}
                  className="gap-2 border-white/10 text-[#C9BCAE] hover:bg-white/10 hover:text-[#F3EBE0]"
                >
                  {generatingMixed ? <Loader className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  {generatingMixed ? "Regenerating..." : "Regenerate Mixed Schedule"}
                </Button>
              )}
            </div>
            <SummaryCard summary={plan.summary} planId={plan.plan_id} />
            <div className="space-y-1 pt-2 border-t border-white/10">
              <h3 className="pt-6 text-xl font-semibold text-[#F3EBE0]">Task by task</h3>
              <p className="text-sm text-[#9A8F84]">
                Sorted by priority · drag subtasks to reorder · hover to edit or delete
              </p>
            </div>
            {scheduleMode === "mixed" && (!plan.mixed_task_plans || plan.mixed_task_plans.length === 0) ? (
              <Card className="text-[#F3EBE0] border-white/10 p-12" style={{ background: 'rgba(255,255,255,0.04)' }}>
                <div className="flex flex-col items-center text-center gap-5">
                  <div className="w-20 h-20 rounded-2xl flex items-center justify-center" style={{ background: 'rgba(255,138,61,0.1)', border: '1px solid rgba(255,138,61,0.3)' }}>
                    <Zap className="w-10 h-10" style={{ color: '#FFB27A' }} />
                  </div>
                  <div>
                    <h3 className="text-xl font-semibold text-[#F3EBE0]">No mixed schedule yet</h3>
                    <p className="text-[#9A8F84] text-sm mt-2 max-w-sm">
                      Generate an alternative schedule optimized for engagement and reduced cognitive fatigue.
                    </p>
                  </div>
                  <Button onClick={handleGenerateMixed} disabled={generatingMixed} className="gap-2 text-white px-6" style={{ background: '#FF8A3D', color: '#1a0d04' }}>
                    {generatingMixed ? <Loader className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                    {generatingMixed ? "Generating..." : "Generate Mixed Schedule"}
                  </Button>
                </div>
              </Card>
            ) : generatingMixed ? (
              <div className="space-y-4">
                {[1, 2, 3].map((i) => (
                  <Card key={i} className="p-4 border-white/10 bg-white/5 animate-pulse">
                    <div className="h-4 bg-slate-200 rounded w-1/3 mb-2"></div>
                    <div className="h-3 bg-slate-200 rounded w-1/4 mb-4"></div>
                    <div className="space-y-2">
                      <div className="h-8 bg-slate-100 rounded"></div>
                      <div className="h-8 bg-slate-100 rounded"></div>
                    </div>
                  </Card>
                ))}
              </div>
            ) : scheduleMode === "mixed" ? (
              <div className="space-y-6">
                {(() => {
                  const { scheduled, unscheduled } = getMixedFlatSchedule();
                  return (
                    <>
                      {scheduled.length > 0 && (
                        <div className="space-y-3">
                          <h4 className="text-sm font-semibold text-[#C9BCAE]">Timeline</h4>
                          {scheduled.map((subtask) => (
                            <SortableSubtaskCard
                              key={subtask.subtask_id}
                              subtask={subtask}
                              planId={plan.plan_id}
                              taskId={subtask.taskId}
                              token={token}
                              onDeleted={handleMutate}
                              onUpdated={loadPlan}
                              difficulty={plan?.difficulty_levels?.[subtask.subtask_id]}
                              isGrouped={plan?.dependency_groups?.some(groupStr => groupStr.split(",").includes(subtask.subtask_id))}
                              parentTaskTitle={subtask.parentTaskTitle}
                              hideGrip={true}
                            />
                          ))}
                        </div>
                      )}
                      {unscheduled.length > 0 && (
                        <div className="space-y-3 pt-4 border-t border-white/10">
                          <h4 className="text-sm font-semibold text-[#9A8F84] italic">Unscheduled Subtasks</h4>
                          {unscheduled.map((subtask) => (
                            <SortableSubtaskCard
                              key={subtask.subtask_id}
                              subtask={subtask}
                              planId={plan.plan_id}
                              taskId={subtask.taskId}
                              token={token}
                              onDeleted={handleMutate}
                              onUpdated={loadPlan}
                              difficulty={plan?.difficulty_levels?.[subtask.subtask_id]}
                              isGrouped={plan?.dependency_groups?.some(groupStr => groupStr.split(",").includes(subtask.subtask_id))}
                              parentTaskTitle={subtask.parentTaskTitle}
                              hideGrip={true}
                            />
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="space-y-4">
                {(plan.task_plans ?? []).map((tp, idx) => (
                  <TaskPlanCard
                    key={tp.task_id}
                    index={idx}
                    taskPlan={tp}
                    planId={plan.plan_id}
                    token={token}
                    onReorder={handleReorder}
                    onMutate={handleMutate}
                    plan={plan}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}