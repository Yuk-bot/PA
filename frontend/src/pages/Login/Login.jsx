import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { getAuth, signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Eye, EyeOff, ArrowLeft } from 'lucide-react';
import { AuthBackground, authInput, authLabel, authPrimaryBtn, authGhostBtn } from '@/components/layout/AuthShell';

const mono = { fontFamily: "'IBM Plex Mono', monospace" };

const AGENDA = [
  { time: '09:00', title: 'Deep work', note: 'Finalize architecture', active: true },
  { time: '11:30', title: 'Review roadmap', note: 'Q4 priorities' },
  { time: '14:00', title: 'Weekly sync', note: 'Team check-in' },
  { time: '16:30', title: 'Plan tomorrow', note: 'Ten quiet minutes' },
];

function HeroPanel() {
  return (
    <div
      className="relative hidden lg:flex flex-col justify-between overflow-hidden px-16 py-16"
      style={{ background: '#0a0a0a', borderRight: '1px solid rgba(255,255,255,0.06)' }}
    >
      <div
        className="absolute inset-0"
        aria-hidden="true"
        style={{ background: 'radial-gradient(ellipse at 20% 100%, rgba(255,140,66,0.10), transparent 60%)' }}
      />

      <p className="relative text-xs tracking-[0.2em] uppercase" style={{ ...mono, color: 'var(--mo-muted)' }}>
        Today
      </p>

      <ol className="relative max-w-sm" aria-label="Example day plan">
        {AGENDA.map((item, i) => (
          <li key={item.time} className="relative flex gap-6 pb-10 last:pb-0">
            {i < AGENDA.length - 1 && (
              <span
                className="absolute left-[67px] top-3 bottom-0 w-px"
                aria-hidden="true"
                style={{ background: 'rgba(255,255,255,0.1)' }}
              />
            )}
            <span
              className="w-12 pt-0.5 text-sm tabular-nums"
              style={{ ...mono, color: item.active ? '#FFC895' : 'var(--mo-muted)' }}
            >
              {item.time}
            </span>
            <span
              className="relative mt-1.5 h-2 w-2 shrink-0 rounded-full"
              aria-hidden="true"
              style={{
                background: item.active ? '#FF8C42' : '#0a0a0a',
                border: item.active ? 'none' : '1px solid rgba(255,255,255,0.3)',
              }}
            />
            <div>
              <p className="text-base" style={{ color: item.active ? 'var(--mo-text)' : 'rgba(243,235,224,0.6)' }}>
                {item.title}
              </p>
              <p className="text-sm mt-0.5" style={{ color: 'var(--mo-muted)', opacity: item.active ? 1 : 0.7 }}>
                {item.note}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <p className="relative text-2xl leading-snug max-w-sm" style={{ color: 'var(--mo-text)', fontFamily: "'Instrument Serif', Georgia, serif" }}>
        One clear order of work. Everything else waits its turn.
      </p>
    </div>
  );
}

export default function Login() {
  const navigate = useNavigate();
  const auth = getAuth();

  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [formData, setFormData] = useState({ email: '', password: '' });

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  const handleEmailLogin = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    setErrors({});

    try {
      if (!formData.email) {
        setErrors({ email: 'Email is required' });
        setIsLoading(false);
        return;
      }
      if (!formData.password) {
        setErrors({ password: 'Password is required' });
        setIsLoading(false);
        return;
      }

      const userCredential = await signInWithEmailAndPassword(auth, formData.email, formData.password);
      const idToken = await userCredential.user.getIdToken();
      localStorage.setItem('token', idToken);
      navigate('/dashboard');
    } catch (error) {
      const errorMessage = error.message || 'Login failed';
      if (error.code === 'auth/user-not-found') {
        setErrors({ email: 'No account found with this email' });
      } else if (error.code === 'auth/wrong-password') {
        setErrors({ password: 'Incorrect password' });
      } else if (error.code === 'auth/invalid-email') {
        setErrors({ email: 'Invalid email address' });
      } else if (error.code === 'auth/user-disabled') {
        setErrors({ email: 'This account has been disabled' });
      } else {
        setErrors({ general: errorMessage });
      }
      console.error('Login error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      setIsLoading(true);
      setErrors({});
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(getAuth(), provider);
      const idToken = await result.user.getIdToken();
      localStorage.setItem('token', idToken);
      navigate('/dashboard');
    } catch (error) {
      console.error('Google login error:', error);
      setErrors({ general: error.message || 'Google login failed. Please try again.' });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div style={{ background: '#0a0604', minHeight: '100vh', position: 'relative', fontFamily: "'Inter', sans-serif", color: '#F3EBE0', overflowX: 'hidden' }}>
      <AuthBackground />

      <div className="relative grid lg:grid-cols-2 min-h-screen" style={{ zIndex: 10 }}>
        <HeroPanel />

        <main className="relative flex items-center justify-center px-6 py-16">
          <Link
            to="/"
            aria-label="Back to home"
            className="absolute top-6 left-6 p-2 rounded-lg hover:bg-white/10 transition-colors"
            style={{ color: 'var(--mo-muted)' }}
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>

          <div className="w-full max-w-sm">
            <div className="mb-8 text-center">
              <h1 className="text-3xl font-bold tracking-tight" style={{ color: 'var(--mo-text)' }}>Welcome Back</h1>
              <p className="text-sm mt-2" style={{ color: 'var(--mo-muted)' }}>Sign in to your PA account</p>
            </div>

            <div className="space-y-6">
              {errors.general && (
                <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10">
                  <p className="text-sm text-red-300">{errors.general}</p>
                </div>
              )}

              <form onSubmit={handleEmailLogin} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email" className={authLabel}>Email</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    placeholder="The one you signed up with"
                    value={formData.email}
                    onChange={handleInputChange}
                    disabled={isLoading}
                    className={authInput}
                    autoFocus
                  />
                  {errors.email && <p className="text-xs text-red-400">{errors.email}</p>}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password" className={authLabel}>Password</Label>
                    <Link to="/forgot-password" className="text-xs hover:underline" style={{ color: 'var(--mo-muted)' }}>
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative">
                    <Input
                      id="password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Your secret handshake"
                      value={formData.password}
                      onChange={handleInputChange}
                      disabled={isLoading}
                      className={`${authInput} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      disabled={isLoading}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white disabled:opacity-50"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {errors.password && <p className="text-xs text-red-400">{errors.password}</p>}
                </div>

                <Button type="submit" disabled={isLoading} className={`${authPrimaryBtn} mt-2`}>
                  {isLoading ? 'Signing in...' : 'Sign In'}
                </Button>
              </form>

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-white/10" />
                <span className="text-xs font-medium" style={{ color: 'var(--mo-muted)' }}>or</span>
                <span className="h-px flex-1 bg-white/10" />
              </div>

              <Button onClick={handleGoogleLogin} disabled={isLoading} type="button" className={authGhostBtn}>
                Sign in with Google
              </Button>

              <p className="text-center text-sm" style={{ color: 'var(--mo-muted)' }}>
                New to PA?{' '}
                <Link to="/signup" className="font-medium hover:underline" style={{ color: 'var(--mo-accent-soft)' }}>
                  Create account
                </Link>
              </p>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}