import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  CheckSquare2,
  Plus,
  Zap,
  Clock,
  Loader2,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  Quote,
} from 'lucide-react';
import { generateSubtasks } from '@/services/planningService';
import { API_BASE as backend_api } from '@/services/apiConfig';

const TEAL        = '#0d9488';
const TEAL_LIGHT  = '#f0fdfa';
const YELLOW      = '#f5c518';
const YELLOW_LIGHT = '#fffbeb';

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

const QUOTE = {
  text: 'The secret of getting ahead is getting started.',
  author: '— Mark Twain',
};

function StatsCarousel({ slides }) {
  const [idx, setIdx] = useState(0);
  const prev = () => setIdx((i) => (i - 1 + slides.length) % slides.length);
  const next = () => setIdx((i) => (i + 1) % slides.length);
  const { label, value, icon: Icon, iconColor, bg } = slides[idx];

  return (
    <Card
      className="p-5 border-0 rounded-3xl flex flex-col justify-between"
      style={{ background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', minHeight: '160px' }}
    >
      <div className="flex items-center justify-between mb-4">
        <p
          className="text-xs font-semibold uppercase tracking-widest"
          style={{ color: TEAL, fontFamily: 'Roboto, sans-serif' }}
        >
          {label}
        </p>
        <span
          className="w-9 h-9 rounded-2xl flex items-center justify-center"
          style={{ background: bg }}
        >
          <Icon className="w-4 h-4" style={{ color: iconColor }} />
        </span>
      </div>

      <p
        className="text-4xl font-bold"
        style={{ color: TEAL, fontFamily: 'Roboto, sans-serif', letterSpacing: '-0.04em' }}
      >
        {value}
      </p>

      <div className="flex items-center justify-between mt-5">
        <div className="flex gap-1.5 items-center">
          {slides.map((_, i) => (
            <button
              key={i}
              onClick={() => setIdx(i)}
              className="rounded-full transition-all duration-300"
              style={{
                width: i === idx ? '20px' : '6px',
                height: '6px',
                background: i === idx ? YELLOW : '#d1d5db',
              }}
            />
          ))}
        </div>

        <div className="flex gap-1">
          <button
            onClick={prev}
            className="w-7 h-7 rounded-xl flex items-center justify-center border transition-colors hover:bg-slate-50"
            style={{ borderColor: '#e2e8f0', color: TEAL }}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={next}
            className="w-7 h-7 rounded-xl flex items-center justify-center transition-colors"
            style={{ background: YELLOW, color: '#111' }}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </Card>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const token = localStorage.getItem('token');

  const [tasks, setTasks]               = useState([]);
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState(null);
  const [planGenerating, setPlanGenerating] = useState(false);
  const [userName, setUserName]         = useState('');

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

  const completedCount  = tasks.filter((t) => t.status === 'completed').length;
  const pendingCount    = tasks.filter((t) => t.status !== 'completed').length;
  const recentTasks     = tasks.slice(0, 8);
  const completionRate  = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;

  const priorityConfig = {
    high:   { label: 'High',   style: { background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5' } },
    medium: { label: 'Medium', style: { background: YELLOW_LIGHT, color: '#92400e', border: `1px solid ${YELLOW}` } },
    low:    { label: 'Low',    style: { background: TEAL_LIGHT, color: TEAL, border: '1px solid #99f6e4' } },
  };

  const statsSlides = [
    { label: 'Total Tasks', value: tasks.length,         icon: CheckSquare2, iconColor: TEAL,      bg: TEAL_LIGHT   },
    { label: 'Completed',   value: completedCount,       icon: TrendingUp,   iconColor: '#16a34a', bg: '#f0fdf4'    },
    { label: 'Pending',     value: pendingCount,         icon: Clock,        iconColor: '#d97706', bg: YELLOW_LIGHT },
    { label: 'Completion',  value: `${completionRate}%`, icon: Zap,          iconColor: TEAL,      bg: TEAL_LIGHT   },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: TEAL }} />
      </div>
    );
  }

  return (
    <div className="max-w-screen-xl mx-auto px-4 md:px-8 py-8 space-y-8">

      <div className="flex items-end justify-between">
        <div>
          <p className="text-sm text-slate-500 mb-1" style={{ fontFamily: 'Roboto, sans-serif' }}>
            {today}
          </p>
          <h1
            className="text-3xl font-bold"
            style={{ fontFamily: 'Roboto, sans-serif', letterSpacing: '-0.02em', color: TEAL }}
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
          className="hidden sm:flex items-center gap-2 font-semibold"
          style={{ background: YELLOW, color: '#111', fontFamily: 'Roboto, sans-serif' }}
        >
          <Plus className="w-4 h-4" /> Add task
        </Button>
      </div>

      {error && (
        <div
          className="flex items-center gap-2 px-4 py-3 rounded-2xl text-sm"
          style={{ background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5' }}
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        <div className="lg:col-span-2 space-y-6">

          <StatsCarousel slides={statsSlides} />

          <Card className="rounded-3xl border-none shadow-sm overflow-hidden bg-white">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center">
              <h2 className="font-bold text-slate-800" style={{ fontFamily: 'Roboto, sans-serif' }}>
                Recent Tasks
              </h2>
              <button
                onClick={() => navigate('/tasks')}
                className="text-sm font-semibold"
                style={{ color: TEAL }}
              >
                View All
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {recentTasks.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-8">No tasks yet.</p>
              ) : (
                recentTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between p-4 px-6 hover:bg-slate-50 transition-colors"
                  >
                    <span
                      className={`text-sm ${t.status === 'completed' ? 'line-through text-slate-400' : 'text-slate-700'}`}
                    >
                      {t.title}
                    </span>
                    <span
                      className="px-3 py-1 rounded-full text-[10px] font-bold"
                      style={priorityConfig[t.priority]?.style}
                    >
                      {priorityConfig[t.priority]?.label}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-6">

          <Card
            className="p-6 rounded-3xl border-none shadow-sm"
            style={{ background: 'oklch(0.2 0.05 185)', color: '#fff' }}
          >
            <Quote className="w-8 h-8 mb-4" style={{ color: YELLOW }} />
            <p
              className="text-lg italic font-light leading-relaxed"
              style={{ fontFamily: 'Roboto, sans-serif' }}
            >
              "{QUOTE.text}"
            </p>
            <p className="mt-3 text-sm font-semibold" style={{ color: YELLOW }}>
              {QUOTE.author}
            </p>
          </Card>

          <Card className="p-6 rounded-3xl border-none shadow-sm bg-white">
            <h2
              className="font-bold mb-4 text-slate-800"
              style={{ fontFamily: 'Roboto, sans-serif' }}
            >
              Actions
            </h2>
            <Button
              onClick={handleGenerateSubtasks}
              disabled={planGenerating}
              className="w-full rounded-xl font-bold"
              style={{ background: YELLOW, color: '#111' }}
            >
              {planGenerating ? <Loader2 className="animate-spin w-4 h-4" /> : 'Generate Daily Plan'}
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}
