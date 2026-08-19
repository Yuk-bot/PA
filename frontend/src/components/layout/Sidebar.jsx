// src/components/layout/Sidebar.jsx

import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { API_BASE } from "@/services/apiConfig";

import {
  LayoutDashboard,
  CheckSquare2,
  Calendar,
  Settings,
  LogOut,
  Zap,
  Menu,
  X,
} from 'lucide-react';

export function Sidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const token = localStorage.getItem("token");
  const [profile, setProfile] = useState({ name: 'Yukta', email: 'you@example.com' });

  useEffect(() => {
    const fetchProfile = async () => {
      if (!token) return;
      try {
        const response = await fetch(`${API_BASE}/users/profile`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });
        if (response.ok) {
          const data = await response.json();
          setProfile({
            name: data.profile?.name || 'Yukta',
            email: data.email || 'you@example.com',
          });
        }
      } catch (err) {
        console.error(err);
      }
    };
    fetchProfile();
  }, [token]);

  const navItems = [
    { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
    { label: 'Tasks', path: '/tasks', icon: CheckSquare2 },
    { label: 'Calendar', path: '/calendar', icon: Calendar },
    { label: 'Plan', path: '/plan', icon: Zap },
    { label: 'Settings', path: '/settings', icon: Settings },
  ];

  const isActive = (path) => location.pathname === path;

  const handleLogout = () => {
    localStorage.removeItem('token');
    navigate('/');
  };

  const SidebarContent = () => (
    <div className="h-full flex flex-col">
      {/* Top Section */}
      <div className="p-6 space-y-8">
        {/* Logo */}
        <div className="flex items-center gap-2">
          <span className="text-xl font-bold tracking-tight" style={{ color: '#0d9488' }}>Momentum</span>
          <span className="text-xs text-slate-400 font-medium">PlanMind AI</span>
        </div>

        {/* Navigation */}
        <nav className="space-y-2">
          {navItems.map(({ label, path, icon: Icon }) => (
            <Button
              key={path}
              onClick={() => {
                navigate(path);
                setIsOpen(false);
              }}
              variant={isActive(path) ? 'default' : 'ghost'}
              className={`w-full justify-start gap-3 ${isActive(path)
                ? 'text-white hover:opacity-90'
                : 'text-slate-600 hover:text-teal-700 hover:bg-teal-50'
                }`}
              style={isActive(path) ? { background: '#0d9488' } : {}}
            >
              <Icon className="w-4 h-4" />
              {label}
            </Button>
          ))}
        </nav>
      </div>

      {/* Bottom Section */}
      <div className="mt-auto p-6 space-y-4 border-t border-slate-200">
        {/* User Profile Card */}
        <div className="flex items-center gap-3 p-3 rounded-lg hover:bg-slate-50 transition-colors">
          <Avatar className="w-10 h-10">
            <AvatarFallback className="font-semibold text-white" style={{ background: '#0d9488' }}>
              {profile.name.slice(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-slate-900 truncate">{profile.name}</p>
            <p className="text-xs text-slate-500 truncate">{profile.email}</p>
          </div>
        </div>

        {/* Logout Button */}
        <Button
          onClick={handleLogout}
          variant="ghost"
          size="sm"
          className="w-full justify-start gap-2 text-slate-600 hover:text-red-600 hover:bg-red-50"
        >
          <LogOut className="w-4 h-4" />
          Logout
        </Button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex fixed left-0 top-0 h-screen w-64 bg-[#FAFAF8] border-r border-slate-200/50 flex-col z-40">
        <SidebarContent />
      </aside>

      {/* Mobile Header with Menu */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-16 bg-[#FAFAF8] border-b border-slate-200/50 flex items-center px-4 z-40">
        <Button
          onClick={() => setIsOpen(!isOpen)}
          variant="ghost"
          size="icon"
          className="text-slate-900"
        >
          {isOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </Button>
        <span className="ml-3 text-lg font-bold text-slate-900">Momentum- PlanMind AI</span>
      </div>

      {/* Mobile Sidebar Sheet */}
      {isOpen && (
        <div className="md:hidden fixed inset-0 z-30 bg-black/50">
          <div className="absolute left-0 top-0 h-full w-64 bg-[#FAFAF8] border-r border-slate-200/50">
            <div className="pt-16">
              <SidebarContent />
            </div>
          </div>
        </div>
      )}
    </>
  );
}