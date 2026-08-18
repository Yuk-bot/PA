import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Calendar,
  CheckSquare2,
  Plus,
  Zap,
  Clock,
  ArrowRight,
  Loader2,
  TrendingUp,
  AlertCircle,
} from 'lucide-react';
import { generateSubtasks } from '@/services/planningService';
import { API_BASE as backend_api } from '@/services/apiConfig';

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

export default function Dashboard() {
  const navigate = useNavigate();
  const token = localStorage.getItem('token');

  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [planGenerating, setPlanGenerating] = useState(false);
  const [userName, setUserName] = useState('');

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

  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  useEffect(() => {
    const fetchTasks = async () => {
      try {
        setLoading(true);
        const res = await fetch(`${backend_api}/tasks`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error('Failed to fetch tasks');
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
          if (data.profile?.name) setUserName(data.profile.name.split(' ')[0]);
        }
      } catch (e) {
        console.error(e);
      }
    };

    fetchTasks();
    fetchProfile();
  }, [token]);

  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const pendingCount = tasks.filter((t) => t.status !== 'completed').length;
  const highPriority = tasks.filter((t) => t.priority === 'high' && t.status !== 'completed');
  const recentTasks = tasks.slice(0, 8);
  const completionRate = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;

  const priorityConfig = {
    high: { label: 'High', style: { background: 'oklch(0.96 0.02 25)', color: 'oklch(0.5 0.18 25)', border: '1px solid oklch(0.88 0.05 25)' } },
    medium: { label: 'Medium', style: { background: 'oklch(0.97 0.02 80)', color: 'oklch(0.5 0.1 75)', border: '1px solid oklch(0.88 0.04 80)' } },
    low: { label: 'Low', style: { background: 'oklch(0.96 0.02 145)', color: 'oklch(0.45 0.12 145)', border: '1px solid oklch(0.88 0.04 145)' } },
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
      </div>
    );
  }

  return (
    <div className="max-w-screen-xl mx-auto px-4 md:px-8 py-8 space-y-8">

      {/* ── Header ── */}
      <div className="flex items-end justify-between">
        <div>
          <p className="text-sm text-slate-500 mb-1" style={{ fontFamily: 'Roboto, sans-serif' }}>{today}</p>
          <h1
            className="text-3xl font-bold text-slate-900"
            style={{ fontFamily: 'Roboto, sans-serif', letterSpacing: '-0.02em' }}
          >
            {greeting()}{userName ? `, ${userName}` : ''}.
          </h1>
          <p className="text-slate-500 mt-1 text-sm">
            {pendingCount > 0
              ? `You have ${pendingCount} task${pendingCount > 1 ? 's' : ''} pending.`
              : 'All tasks completed — well done!'}
          </p>
        </div>

        <Button
          onClick={() => navigate('/tasks')}
          className="hidden sm:flex items-center gap-2"
          style={{ background: 'oklch(0.18 0 0)', color: '#fff', fontFamily: 'Roboto, sans-serif' }}
        >
          <Plus className="w-4 h-4" />
          Add task
        </Button>
      </div>

      {error && (
        <div
          className="flex items-center gap-2 px-4 py-3 rounded-lg text-sm"
          style={{ background: 'oklch(0.96 0.02 25)', color: 'oklch(0.45 0.18 25)', border: '1px solid oklch(0.88 0.05 25)' }}
        >
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          {error}
        </div>
      )}

      {/* ── Stats Row ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Total tasks', value: tasks.length, icon: CheckSquare2, iconColor: 'oklch(0.55 0 0)' },
          { label: 'Completed', value: completedCount, icon: TrendingUp, iconColor: 'oklch(0.55 0.12 145)' },
          { label: 'Pending', value: pendingCount, icon: Clock, iconColor: 'oklch(0.55 0.12 260)' },
          { label: 'Completion', value: `${completionRate}%`, icon: Zap, iconColor: 'oklch(0.55 0.12 80)' },
        ].map(({ label, value, icon: Icon, iconColor }) => (
          <Card
            key={label}
            className="p-5 border-0 rounded-xl"
            style={{ background: '#fff', boxShadow: '0 1px 3px oklch(0 0 0 / 0.06), 0 1px 2px oklch(0 0 0 / 0.04)' }}
          >
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
              <Icon className="w-4 h-4" style={{ color: iconColor }} />
            </div>
            <p
              className="text-2xl font-bold text-slate-900"
              style={{ fontFamily: 'Roboto, sans-serif', letterSpacing: '-0.02em' }}
            >
              {value}
            </p>
          </Card>
        ))}
      </div>

      {/* ── Main Grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Task List — 2/3 width */}
        <Card
          className="lg:col-span-2 border-0 rounded-xl overflow-hidden"
          style={{ background: '#fff', boxShadow: '0 1px 3px oklch(0 0 0 / 0.06), 0 1px 2px oklch(0 0 0 / 0.04)' }}
        >
          <div className="flex items-center justify-between px-5 pt-5 pb-3">
            <h2
              className="text-sm font-semibold text-slate-700"
              style={{ fontFamily: 'Roboto, sans-serif' }}
            >
              Recent Tasks
            </h2>
            <button
              onClick={() => navigate('/tasks')}
              className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-700 transition-colors"
            >
              View all <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="divide-y" style={{ borderColor: 'oklch(0.94 0.003 80)' }}>
            {recentTasks.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <CheckSquare2 className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                <p className="text-sm text-slate-400">No tasks yet. Create one to get started.</p>
                <button
                  onClick={() => navigate('/tasks')}
                  className="mt-3 text-xs font-medium text-slate-500 underline underline-offset-2"
                >
                  Add a task
                </button>
              </div>
            ) : (
              recentTasks.map((task) => {
                const pc = priorityConfig[task.priority] || priorityConfig.medium;
                return (
                  <div
                    key={task.id}
                    className="flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50/70 transition-colors"
                  >
                    <input
                      type="checkbox"
                      readOnly
                      checked={task.status === 'completed'}
                      className="w-4 h-4 rounded accent-slate-800 flex-shrink-0"
                    />
                    <span
                      className={`flex-1 text-sm ${
                        task.status === 'completed' ? 'line-through text-slate-400' : 'text-slate-700'
                      }`}
                      style={{ fontFamily: 'Roboto, sans-serif' }}
                    >
                      {task.title}
                    </span>
                    <span
                      className="text-xs font-medium px-2 py-0.5 rounded-full flex-shrink-0"
                      style={pc.style}
                    >
                      {pc.label}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Right Column */}
        <div className="space-y-4">

          {/* Quick Actions */}
          <Card
            className="p-5 border-0 rounded-xl"
            style={{ background: '#fff', boxShadow: '0 1px 3px oklch(0 0 0 / 0.06), 0 1px 2px oklch(0 0 0 / 0.04)' }}
          >
            <h2 className="text-sm font-semibold text-slate-700 mb-3" style={{ fontFamily: 'Roboto, sans-serif' }}>
              Quick actions
            </h2>
            <div className="space-y-2">
              <button
                onClick={() => navigate('/tasks')}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors hover:bg-slate-50"
                style={{ color: 'oklch(0.25 0 0)', fontFamily: 'Roboto, sans-serif' }}
              >
                <span
                  className="w-7 h-7 rounded-md flex items-center justify-center flex-shrink-0"
                  style={{ background: 'oklch(0.94 0.003 80)' }}
                >
                  <Plus className="w-3.5 h-3.5 text-slate-600" />
                </span>
                Add new task
              </button>

              <button
                onClick={() => navigate('/calendar')}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors hover:bg-slate-50"
                style={{ color: 'oklch(0.25 0 0)', fontFamily: 'Roboto, sans-serif' }}
              >
                <span
                  className="w-7 h-7 rounded-md flex items-center justify-center flex-shrink-0"
                  style={{ background: 'oklch(0.96 0.01 260)' }}
                >
                  <Calendar className="w-3.5 h-3.5" style={{ color: 'oklch(0.5 0.12 260)' }} />
                </span>
                Open calendar
              </button>

              <button
                onClick={handleGenerateSubtasks}
                disabled={planGenerating || pendingCount === 0}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ color: 'oklch(0.25 0 0)', fontFamily: 'Roboto, sans-serif' }}
              >
                <span
                  className="w-7 h-7 rounded-md flex items-center justify-center flex-shrink-0"
                  style={{ background: 'oklch(0.96 0.02 80)' }}
                >
                  {planGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'oklch(0.5 0.12 80)' }} />
                  ) : (
                    <Zap className="w-3.5 h-3.5" style={{ color: 'oklch(0.5 0.12 80)' }} />
                  )}
                </span>
                {planGenerating ? 'Generating…' : 'Generate plan'}
              </button>
            </div>
          </Card>

          {/* High Priority */}
          {highPriority.length > 0 && (
            <Card
              className="p-5 border-0 rounded-xl"
              style={{ background: '#fff', boxShadow: '0 1px 3px oklch(0 0 0 / 0.06), 0 1px 2px oklch(0 0 0 / 0.04)' }}
            >
              <h2 className="text-sm font-semibold text-slate-700 mb-3" style={{ fontFamily: 'Roboto, sans-serif' }}>
                Needs attention
              </h2>
              <div className="space-y-2">
                {highPriority.slice(0, 4).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-start gap-2 text-sm"
                  >
                    <span
                      className="mt-1 w-1.5 h-1.5 rounded-full flex-shrink-0"
                      style={{ background: 'oklch(0.6 0.18 25)' }}
                    />
                    <span className="text-slate-600 leading-snug">{t.title}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Calendar CTA */}
          <Card
            className="p-5 border-0 rounded-xl overflow-hidden relative"
            style={{
              background: 'oklch(0.18 0 0)',
              boxShadow: '0 1px 3px oklch(0 0 0 / 0.12)',
            }}
          >
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage: 'radial-gradient(circle at 80% 20%, oklch(0.35 0 0) 0%, transparent 60%)',
              }}
            />
            <Calendar className="w-5 h-5 mb-3 relative z-10" style={{ color: 'oklch(0.65 0 0)' }} />
            <p className="text-sm font-semibold text-white mb-1 relative z-10" style={{ fontFamily: 'Roboto, sans-serif' }}>
              Calendar
            </p>
            <p className="text-xs text-slate-400 mb-4 relative z-10">
              Sync Google Calendar to schedule around your events.
            </p>
            <button
              onClick={() => navigate('/calendar')}
              className="flex items-center gap-1.5 text-xs font-medium text-white relative z-10 hover:opacity-80 transition-opacity"
            >
              Open calendar <ArrowRight className="w-3 h-3" />
            </button>
          </Card>
        </div>
      </div>
    </div>
  );
}
