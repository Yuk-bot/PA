// src/components/layout/Navbar.jsx

import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  LayoutDashboard,
  CheckSquare2,
  Calendar,
  Settings,
  Zap,
  Bell,
  LogOut,
  User,
  Menu,
  X,
} from 'lucide-react';
import { API_BASE } from '@/services/apiConfig';

const navItems = [
  { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Tasks', path: '/tasks', icon: CheckSquare2 },
  { label: 'Calendar', path: '/calendar', icon: Calendar },
  { label: 'Plan', path: '/plan', icon: Zap },
  { label: 'Settings', path: '/settings', icon: Settings },
];

export function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profile, setProfile] = useState({ name: 'Yukta', email: 'you@example.com' });
  const token = localStorage.getItem('token');

  useEffect(() => {
    const fetchProfile = async () => {
      if (!token) return;
      try {
        const res = await fetch(`${API_BASE}/users/profile`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          setProfile({
            name: data.profile?.name || 'Yukta',
            email: data.email || 'you@example.com',
          });
        }
      } catch (e) {
        console.error(e);
      }
    };
    fetchProfile();
  }, [token]);

  const isActive = (path) => location.pathname === path;

  const handleLogout = () => {
    localStorage.removeItem('token');
    navigate('/');
  };

  const initials = profile.name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  return (
    <>
      <header
        className="sticky top-0 z-50 w-full border-b"
        style={{
          background: 'rgba(250, 249, 247, 0.88)',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
          borderColor: 'oklch(0.9 0.004 80)',
        }}
      >
        <div className="max-w-screen-2xl mx-auto px-4 md:px-8 h-14 flex items-center gap-6">

          {/* Brand */}
          <button
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-2 flex-shrink-0 group"
          >
            <span
              className="text-base font-bold tracking-tight"
              style={{ color: 'oklch(0.18 0 0)', fontFamily: 'Roboto, sans-serif' }}
            >
              Momentum
            </span>
            <span
              className="text-xs font-medium px-1.5 py-0.5 rounded"
              style={{ background: 'oklch(0.18 0 0)', color: '#fff', fontSize: '10px' }}
            >
              AI
            </span>
          </button>

          {/* Desktop Nav Links */}
          <nav className="hidden md:flex items-center gap-1 flex-1">
            {navItems.map(({ label, path, icon: Icon }) => (
              <button
                key={path}
                onClick={() => navigate(path)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-all duration-150"
                style={{
                  color: isActive(path) ? 'oklch(0.18 0 0)' : 'oklch(0.5 0 0)',
                  background: isActive(path) ? 'oklch(0.91 0.005 80)' : 'transparent',
                  fontFamily: 'Roboto, sans-serif',
                  fontWeight: isActive(path) ? 600 : 400,
                }}
                onMouseEnter={(e) => {
                  if (!isActive(path)) {
                    e.currentTarget.style.background = 'oklch(0.94 0.004 80)';
                    e.currentTarget.style.color = 'oklch(0.25 0 0)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isActive(path)) {
                    e.currentTarget.style.background = 'transparent';
                    e.currentTarget.style.color = 'oklch(0.5 0 0)';
                  }
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </nav>

          {/* Right Actions */}
          <div className="ml-auto flex items-center gap-2">
            {/* AI Status Pill */}
            <div
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium"
              style={{
                background: 'oklch(0.97 0.01 145)',
                color: 'oklch(0.38 0.1 145)',
                border: '1px solid oklch(0.88 0.04 145)',
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full animate-pulse"
                style={{ background: 'oklch(0.55 0.15 145)' }}
              />
              AI Active
            </div>

            {/* Notifications */}
            <Button
              variant="ghost"
              size="icon"
              className="w-8 h-8 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
            >
              <Bell className="w-4 h-4" />
            </Button>

            {/* Profile Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-full focus:outline-none">
                  <Avatar className="w-8 h-8 ring-2 ring-offset-1" style={{ '--tw-ring-color': 'oklch(0.88 0.004 80)' }}>
                    <AvatarFallback
                      className="text-xs font-semibold"
                      style={{ background: 'oklch(0.18 0 0)', color: '#fff' }}
                    >
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 mt-1">
                <div className="px-3 py-2">
                  <p className="text-sm font-semibold text-slate-900">{profile.name}</p>
                  <p className="text-xs text-slate-500 truncate">{profile.email}</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/profile')}>
                  <User className="w-4 h-4 mr-2" /> Profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate('/settings')}>
                  <Settings className="w-4 h-4 mr-2" /> Settings
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-red-600 focus:text-red-600">
                  <LogOut className="w-4 h-4 mr-2" /> Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Mobile Hamburger */}
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden w-8 h-8 text-slate-600"
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </Button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileOpen && (
          <div
            className="md:hidden border-t px-4 py-3 space-y-1"
            style={{ background: 'oklch(0.975 0.003 80)', borderColor: 'oklch(0.9 0.004 80)' }}
          >
            {navItems.map(({ label, path, icon: Icon }) => (
              <button
                key={path}
                onClick={() => { navigate(path); setMobileOpen(false); }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors"
                style={{
                  background: isActive(path) ? 'oklch(0.91 0.005 80)' : 'transparent',
                  color: isActive(path) ? 'oklch(0.18 0 0)' : 'oklch(0.45 0 0)',
                  fontWeight: isActive(path) ? 600 : 400,
                }}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>
        )}
      </header>
    </>
  );
}
