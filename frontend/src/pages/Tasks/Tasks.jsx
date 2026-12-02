

import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { CheckSquare2, Plus, Filter, Trash2, Loader, Zap, Pencil, ChevronDown, ChevronUp, AlertCircle } from 'lucide-react';
import { generateSubtasks, getLatestPlan } from '@/services/planningService';

import { API_BASE } from '@/services/apiConfig';

export default function Tasks() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState([]);
  const [filter, setFilter] = useState('all');
  const [newTask, setNewTask] = useState('');
  const [newDeadline, setNewDeadline] = useState('');
  const [newPriority, setNewPriority] = useState('medium');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [planGenerating, setPlanGenerating] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDeadline, setEditDeadline] = useState('');
  const [editPriority, setEditPriority] = useState('medium');
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [latestPlan, setLatestPlan] = useState(null);
  const [expandedTasks, setExpandedTasks] = useState({});

  const handleStartEdit = (task) => {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditDeadline(task.deadline ? new Date(task.deadline).toISOString().slice(0, 16) : '');
    setEditPriority(task.priority);
    setEditDialogOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!editTitle.trim()) return;
    try {
      const response = await fetch(`${API_BASE}/tasks/${editingTask.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: editTitle.trim(),
          deadline: editDeadline ? new Date(editDeadline).toISOString() : null,
          priority: editPriority,
        }),
      });
      if (response.ok) {
        setTasks(
          tasks.map((t) =>
            t.id === editingTask.id
              ? { ...t, title: editTitle.trim(), deadline: editDeadline ? new Date(editDeadline).toISOString() : '', priority: editPriority }
              : t
          )
        );
        setEditDialogOpen(false);
        setEditingTask(null);
      }
    } catch (err) {
      console.error('Error updating task:', err);
    }
  };

  const handleGenerateSubtasks = async () => {
    setPlanGenerating(true);
    setError(null);
    try {
      await generateSubtasks(token);
      navigate('/plan');
    } catch (err) {
      setError(err.message || 'Failed to generate subtasks');
    } finally {
      setPlanGenerating(false);
    }
  };

  // Get token from localStorage
  const token = localStorage.getItem('token');

//fetching from backend
  const fetchTasks = async () => {
    try {
      setLoading(true);
      const response = await fetch(`${API_BASE}/tasks`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to fetch tasks');
      }

      const data = await response.json();
      setTasks(data.tasks || []);
      setError(null);
    } catch (err) {
      setError(err.message);
      console.error('Error fetching tasks:', err);
    } finally {
      setLoading(false);
    }
  };
  const fetchLatestPlan = async () => {
    try {
      const p = await getLatestPlan(token);
      setLatestPlan(p);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchTasks();
    fetchLatestPlan();
  }, []);



  const handleToggleTask = async (id) => {
    const task = tasks.find((t) => t.id === id);
    const newStatus = task.status === 'completed' ? 'todo' : 'completed';

    try {
      const response = await fetch(`${API_BASE}/tasks/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ status: newStatus }),
      });

      if (response.ok) {
        setTasks(
          tasks.map((t) =>
            t.id === id ? { ...t, status: newStatus } : t
          )
        );
      }
    } catch (err) {
      console.error('Error updating task:', err);
    }
  };

  const handleDeleteTask = async (id) => {
    try {
      const response = await fetch(`${API_BASE}/tasks/${id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });

      if (response.ok) {
        setTasks(tasks.filter((t) => t.id !== id));
      }
    } catch (err) {
      console.error('Error deleting task:', err);
    }
  };

  const handleAddTask = async () => {
    if (!newTask.trim()) return;

    try {
      const body = {
        title: newTask.trim(),
        description: '',
        priority: newPriority,
        estimated_hours: 1,
        tags: [],
      };

      // Only include deadline if the user set one
      if (newDeadline) {
        body.deadline = new Date(newDeadline).toISOString();
      }

      const response = await fetch(`${API_BASE}/tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        setNewTask('');
        setNewDeadline('');
        setNewPriority('medium');
        setDialogOpen(false);
        fetchTasks(); // Refresh list
      } else {
        const err = await response.json().catch(() => ({}));
        console.error('Add task failed:', err);
      }
    } catch (err) {
      console.error('Error adding task:', err);
    }
  };

 //filter and display

  const filteredTasks = tasks.filter((task) => {
    if (filter === 'completed') return task.status === 'completed';
    if (filter === 'pending') return task.status !== 'completed';
    return true;
  });

  const PRIORITY_STYLES = {
    high:   { dot: '#FF4D4D', bg: 'rgba(255,77,77,0.12)',   border: 'rgba(255,77,77,0.35)',   text: '#FF8A8A' },
    medium: { dot: '#FF9A4D', bg: 'rgba(255,154,77,0.12)',  border: 'rgba(255,154,77,0.35)',  text: '#FFC895' },
    low:    { dot: '#7ADFD6', bg: 'rgba(122,223,214,0.10)', border: 'rgba(122,223,214,0.32)', text: '#A9EEE8' },
  };

  const priorityTextClass = (priority) =>
    priority === 'high'
      ? 'text-[#FF8A8A] hover:text-[#FF8A8A] aria-expanded:text-[#FF8A8A]'
      : priority === 'medium'
      ? 'text-[#FFC895] hover:text-[#FFC895] aria-expanded:text-[#FFC895]'
      : 'text-[#A9EEE8] hover:text-[#A9EEE8] aria-expanded:text-[#A9EEE8]';

  const monoSm = {
    fontFamily: "'IBM Plex Mono', monospace",
    fontSize: '11px',
    fontWeight: 700,
    letterSpacing: '0.08em',
    textTransform: 'uppercase',
  };

  const ghostAccentBtn =
    'gap-2 border border-[rgba(255,154,77,0.35)] bg-[rgba(255,154,77,0.10)] text-[#FFC895] font-semibold ' +
    'hover:bg-[rgba(255,154,77,0.18)] hover:text-[#FFE0C2] hover:border-[rgba(255,154,77,0.55)] ' +
    'aria-expanded:bg-[rgba(255,154,77,0.18)] aria-expanded:text-[#FFE0C2] backdrop-blur-md transition-all';

  const dialogClass =
    'sm:max-w-md p-6 gap-6 rounded-2xl [&_[data-slot=dialog-close]]:top-4 [&_[data-slot=dialog-close]]:right-4 ' +
    'bg-[rgba(20,12,6,0.94)] text-[#F3EBE0] ring-1 ring-[rgba(255,154,77,0.25)] backdrop-blur-xl ' +
    'shadow-[0_30px_60px_-20px_rgba(0,0,0,0.8)] [&_[data-slot=dialog-close]]:text-[rgba(243,235,224,0.6)] ' +
    '[&_[data-slot=dialog-close]:hover]:bg-[rgba(255,154,77,0.12)] [&_[data-slot=dialog-close]:hover]:text-[#FFC895]';

  const inputClass =
    'h-10 px-3 rounded-lg border-[rgba(255,154,77,0.22)] bg-[rgba(255,255,255,0.04)] text-[#F3EBE0] [color-scheme:dark] ' +
    'placeholder:text-[rgba(243,235,224,0.35)] focus-visible:border-[#FF9A4D] focus-visible:ring-[rgba(255,154,77,0.3)]';

  const menuClass =
    'bg-[rgba(20,12,6,0.96)] text-[#F3EBE0] ring-1 ring-[rgba(255,154,77,0.25)] backdrop-blur-xl';

  const menuItemClass =
    'focus:bg-[rgba(255,154,77,0.14)] focus:text-[#FFE0C2] cursor-pointer';

  const labelClass = 'text-sm font-medium text-[rgba(243,235,224,0.8)]';

  const renderPriorityPicker = (value, onChange) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className={`w-full h-10 px-3 rounded-lg justify-between font-normal border-[rgba(255,154,77,0.22)] bg-[rgba(255,255,255,0.04)] hover:bg-[rgba(255,154,77,0.10)] aria-expanded:bg-[rgba(255,154,77,0.10)] ${priorityTextClass(value)}`}
        >
          <span className="flex items-center gap-2">
            <span
              className="inline-block w-2 h-2 rounded-full"
              style={{ background: (PRIORITY_STYLES[value] || PRIORITY_STYLES.medium).dot }}
            />
            {value.charAt(0).toUpperCase() + value.slice(1)}
          </span>
          <Filter className="w-3.5 h-3.5 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className={`w-full ${menuClass}`}>
        {['high', 'medium', 'low'].map((p) => (
          <DropdownMenuItem
            key={p}
            onClick={() => onChange(p)}
            className={`${priorityTextClass(p)} ${menuItemClass}`}
          >
            <span className="inline-block w-2 h-2 rounded-full" style={{ background: PRIORITY_STYLES[p].dot }} />
            {p.charAt(0).toUpperCase() + p.slice(1)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const pendingCount = tasks.filter((t) => t.status !== 'completed').length;

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="p-6 md:p-8 space-y-6 max-w-[1240px] mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4 pt-6">
          <div>
            <p style={{ ...monoSm, color: 'rgba(255,190,140,0.75)', marginBottom: '12px' }}>
              {'// task.queue'}
            </p>
            <h2
              className="text-4xl font-extrabold text-balance"
              style={{ color: '#F3EBE0', letterSpacing: '-0.03em' }}
            >
              My <span style={{ color: '#FF9A4D' }}>Tasks</span>
            </h2>
            <p className="text-sm mt-2" style={{ color: 'rgba(243,235,224,0.62)' }}>
              <span style={{ color: '#F3EBE0', fontWeight: 600 }}>{tasks.length}</span> total
              <span className="mx-2" style={{ color: 'rgba(255,154,77,0.6)' }}>•</span>
              <span style={{ color: '#FFC895', fontWeight: 600 }}>{pendingCount}</span> pending
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={handleGenerateSubtasks}
              disabled={planGenerating || pendingCount === 0}
              className={`h-9 px-3.5 ${ghostAccentBtn}`}
            >
              {planGenerating ? (
                <Loader className="w-4 h-4 animate-spin" />
              ) : (
                <Zap className="w-4 h-4" />
              )}
              {planGenerating ? 'Generating Subtasks...' : 'Generate Subtasks'}
            </Button>

            {/* Add Task Dialog */}
            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="accent" className="h-9 px-3.5 gap-2">
                  <Plus className="w-4 h-4" />
                  Add Task
                </Button>
              </DialogTrigger>
            <DialogContent className={dialogClass}>
              <DialogHeader className="gap-1.5 pr-8 pb-5 border-b border-[rgba(255,154,77,0.14)]">
                <DialogTitle className="text-lg font-semibold text-[#F3EBE0]">Create New Task</DialogTitle>
                <DialogDescription className="text-[rgba(243,235,224,0.55)]">Add a new task to your list</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-5">
                {/* Title */}
                <div className="flex flex-col gap-2">
                  <label className={labelClass}>Title <span className="text-[#FF4D4D]">*</span></label>
                  <Input
                    placeholder="What needs to get done today?"
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddTask()}
                    className={inputClass}
                    autoFocus
                  />
                </div>

                {/* Priority */}
                <div className="flex flex-col gap-2">
                  <label className={labelClass}>Priority</label>
                  {renderPriorityPicker(newPriority, setNewPriority)}
                </div>

                {/* Deadline (optional) */}
                <div className="flex flex-col gap-2">
                  <label className={labelClass}>
                    Deadline <span className="text-[rgba(243,235,224,0.4)] font-normal">(optional)</span>
                  </label>
                  <Input
                    type="datetime-local"
                    value={newDeadline}
                    onChange={(e) => setNewDeadline(e.target.value)}
                    className={inputClass}
                    min={new Date(new Date() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}
                  />
                </div>

                <Button
                  variant="accent"
                  onClick={handleAddTask}
                  className="w-full h-11 mt-1 rounded-lg text-[15px] font-semibold disabled:opacity-40"
                  disabled={!newTask.trim()}
                >
                  Add Task
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

        {/* Filters */}
        <div className="flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className={`h-8 px-3 ${ghostAccentBtn}`}>
                <Filter className="w-4 h-4" />
                Filter: {filter === 'all' ? 'All' : filter === 'completed' ? 'Completed' : 'Pending'}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className={`min-w-40 ${menuClass}`}>
              <DropdownMenuItem className={menuItemClass} onClick={() => setFilter('all')}>
                All Tasks
              </DropdownMenuItem>
              <DropdownMenuItem className={menuItemClass} onClick={() => setFilter('pending')}>
                Pending
              </DropdownMenuItem>
              <DropdownMenuItem className={menuItemClass} onClick={() => setFilter('completed')}>
                Completed
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Error Message */}
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 px-4 py-3 rounded-[10px] text-sm backdrop-blur-md"
            style={{
              background: 'rgba(255,77,77,0.12)',
              border: '1px solid rgba(255,77,77,0.35)',
              color: '#FF8A8A',
            }}
          >
            <AlertCircle className="w-4 h-4 shrink-0" style={{ color: '#FF4D4D' }} />
            <p>{error}</p>
          </div>
        )}

        {/* Task List */}
        <div className="glass-card overflow-hidden">
          {loading ? (
            <div className="p-12 flex items-center justify-center">
              <Loader className="w-6 h-6 animate-spin" style={{ color: '#FF9A4D' }} />
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="p-12 text-center">
              <CheckSquare2 className="w-12 h-12 mx-auto mb-4" style={{ color: 'rgba(255,154,77,0.4)' }} />
              <p style={{ color: 'rgba(243,235,224,0.55)' }}>
                {filter === 'completed'
                  ? 'No completed tasks yet'
                  : filter === 'pending'
                  ? 'No pending tasks. Great job!'
                  : 'No tasks yet. Create one to get started.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[rgba(255,255,255,0.07)]">
              {filteredTasks.map((task) => {
                const subtasks = latestPlan?.task_plans?.find((tp) => tp.task_id === task.id)?.subtasks || [];
                const isExpanded = !!expandedTasks[task.id];
                const pr = PRIORITY_STYLES[task.priority] || PRIORITY_STYLES.medium;
                const done = task.status === 'completed';
                return (
                  <div
                    key={task.id}
                    className="p-4 px-5 hover:bg-[rgba(255,154,77,0.06)] transition-colors flex items-start gap-4 group"
                  >
                  <input
                    type="checkbox"
                    checked={done}
                    onChange={() => handleToggleTask(task.id)}
                    aria-label={`Mark "${task.title}" as ${done ? 'not completed' : 'completed'}`}
                    className="w-[18px] h-[18px] mt-0.5 rounded cursor-pointer"
                    style={{ accentColor: '#FF9A4D' }}
                  />

                  <div className="flex-1 min-w-0">
                    <p
                      className={`font-medium ${done ? 'line-through' : ''}`}
                      style={{ color: done ? 'rgba(243,235,224,0.45)' : '#F3EBE0' }}
                    >
                      {task.title}
                    </p>
                    <p
                      className="text-xs mt-1"
                      style={{ color: 'rgba(243,235,224,0.5)', fontFamily: "'IBM Plex Mono', monospace" }}
                    >
                      {task.deadline
                        ? new Date(task.deadline).toLocaleString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                            hour12: true,
                          })
                        : 'No date'}
                    </p>
                    {subtasks.length > 0 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedTasks(prev => ({ ...prev, [task.id]: !prev[task.id] }));
                        }}
                        className="text-xs font-medium mt-1.5 -ml-2 select-none flex items-center gap-1 text-[#FFC895] hover:text-[#FFE0C2] hover:bg-[rgba(255,154,77,0.12)]"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        {isExpanded ? 'Hide Subtasks' : `Show Subtasks (${subtasks.length})`}
                      </Button>
                    )}
                    {isExpanded && subtasks.length > 0 && (
                      <div className="mt-2 px-3 py-2 rounded-lg space-y-1.5 animate-fadeIn" style={{ background: 'rgba(255,255,255,0.04)' }}>
                        {subtasks.map((s) => (
                          <div key={s.subtask_id} className="flex items-center gap-2 text-xs" style={{ color: 'rgba(243,235,224,0.7)' }}>
                            <div
                              className="w-1 h-1 rounded-full"
                              style={{ background: s.status === 'completed' ? 'rgba(243,235,224,0.3)' : '#FF9A4D' }}
                            />
                            <span
                              className={s.status === 'completed' ? 'line-through' : ''}
                              style={s.status === 'completed' ? { color: 'rgba(243,235,224,0.4)' } : undefined}
                            >
                              {s.title}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <span
                    className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap capitalize"
                    style={{ background: pr.bg, border: `1px solid ${pr.border}`, color: pr.text }}
                  >
                    <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ background: pr.dot }} />
                    {task.priority}
                  </span>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleStartEdit(task)}
                    aria-label={`Edit "${task.title}"`}
                    className="text-[rgba(243,235,224,0.45)] hover:text-[#FFC895] hover:bg-[rgba(255,154,77,0.12)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                  >
                    <Pencil className="w-4 h-4" />
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDeleteTask(task.id)}
                    aria-label={`Delete "${task.title}"`}
                    className="text-[rgba(243,235,224,0.45)] hover:text-[#FF4D4D] hover:bg-[rgba(255,77,77,0.12)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className={dialogClass}>
          <DialogHeader className="gap-1.5 pr-8 pb-5 border-b border-[rgba(255,154,77,0.14)]">
            <DialogTitle className="text-lg font-semibold text-[#F3EBE0]">Edit Task</DialogTitle>
            <DialogDescription className="text-[rgba(243,235,224,0.55)]">Modify task details</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <label className={labelClass}>Title <span className="text-[#FF4D4D]">*</span></label>
              <Input
                placeholder="What needs to get done today?"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSaveEdit()}
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-2">
              <label className={labelClass}>Priority</label>
              {renderPriorityPicker(editPriority, setEditPriority)}
            </div>
            <div className="flex flex-col gap-2">
              <label className={labelClass}>Deadline</label>
              <Input
                type="datetime-local"
                value={editDeadline}
                onChange={(e) => setEditDeadline(e.target.value)}
                className={inputClass}
              />
            </div>
            <Button
              variant="accent"
              onClick={handleSaveEdit}
              className="w-full h-11 mt-1 rounded-lg text-[15px] font-semibold disabled:opacity-40"
              disabled={!editTitle.trim()}
            >
              Save Changes
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}