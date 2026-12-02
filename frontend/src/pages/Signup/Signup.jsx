import { auth } from "@/lib/firebase";
import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Eye, EyeOff } from 'lucide-react';
import { API_BASE } from "@/services/apiConfig";
import { createUserWithEmailAndPassword, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import AuthShell, { authInput, authLabel, authPrimaryBtn, authGhostBtn } from '@/components/layout/AuthShell';

const selectContent = "bg-[#150d08] border-white/10 text-[#F3EBE0]";

export default function Signup() {
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
    profession: '',
    timezone: '',
    workingHoursStart: '',
    workingHoursEnd: '',
    sessionDuration: '',
    productiveHours: ["09:00-11:00"],
  });

  const [errors, setErrors] = useState({});

  const handleGoogleSignup = async () => {
    setIsLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const user = result.user;
      const token = await user.getIdToken();

      localStorage.setItem("token", token);
      localStorage.setItem("userDisplayName", user.displayName);

      fetch(`${API_BASE}/users/profile`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          profile_data: {
            name: user.displayName,
            profession: formData.profession,
            working_hours_start: formData.workingHoursStart,
            working_hours_end: formData.workingHoursEnd,
            preferred_session_duration: formData.sessionDuration,
            timezone: formData.timezone,
            productive_hours: formData.productiveHours,
          },
          pref_data: {
            email_reminders: true,
            push_notifications: false,
            daily_summary: true,
          },
        }),
      });

      navigate("/profile");
    } catch (error) {
      console.error(error);
      setErrors({ email: error.message || "Google signup failed." });
    } finally {
      setIsLoading(false);
    }
  };

  const validateForm = () => {
    const newErrors = {};
    if (!formData.fullName.trim()) newErrors.fullName = "Full name is required";

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!formData.email.trim()) newErrors.email = "Email is required";
    else if (!emailRegex.test(formData.email)) newErrors.email = "Please enter a valid email";

    if (!formData.password) newErrors.password = "Password is required";
    else if (formData.password.length < 8) newErrors.password = "Password must be at least 8 characters";

    if (!formData.confirmPassword) newErrors.confirmPassword = "Please confirm your password";
    else if (formData.password !== formData.confirmPassword) newErrors.confirmPassword = "Passwords do not match";

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: "" }));
  };

  const handleEmailSignup = async (e) => {
    e.preventDefault();
    if (!validateForm()) return;
    setIsLoading(true);

    try {
      const userCredential = await createUserWithEmailAndPassword(auth, formData.email, formData.password);
      const user = userCredential.user;
      const token = await user.getIdToken();
      localStorage.setItem("token", token);

      await fetch(`${API_BASE}/users/profile`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          profile_data: {
            name: formData.fullName,
            profession: formData.profession || "student",
            working_hours_start: formData.workingHoursStart || "09:00",
            working_hours_end: formData.workingHoursEnd || "18:00",
            productive_hours: formData.productiveHours || ["09:00-11:00"],
            preferred_session_duration: parseInt(formData.sessionDuration) || 60,
            timezone: formData.timezone || "IST",
          },
          pref_data: {
            email_reminders: true,
            push_notifications: false,
            daily_summary: true,
          },
        }),
      });

      navigate("/dashboard");
    } catch (error) {
      console.error(error);
      setErrors({ email: error.message });
    } finally {
      setIsLoading(false);
    }
  };

  const isFormValid =
    formData.fullName.trim() &&
    formData.email &&
    formData.password &&
    formData.password === formData.confirmPassword &&
    formData.password.length >= 8 &&
    !errors.email &&
    !errors.password &&
    !errors.confirmPassword;

  const err = (k) => errors[k] && <p className="text-xs text-red-400">{errors[k]}</p>;

  return (
    <AuthShell
      wide
      title="Create Account"
      subtitle="Join PA and organize your productivity"
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium hover:underline" style={{ color: 'var(--mo-accent-soft)' }}>
            Sign In
          </Link>
        </>
      }
    >
      <Button onClick={handleGoogleSignup} disabled={isLoading} type="button" className={`${authGhostBtn} mb-6`}>
        Continue with Google
      </Button>

      <div className="flex items-center gap-3 mb-6">
        <span className="h-px flex-1 bg-white/10" />
        <span className="text-xs font-medium" style={{ color: 'var(--mo-muted)' }}>OR</span>
        <span className="h-px flex-1 bg-white/10" />
      </div>

      <form onSubmit={handleEmailSignup} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="fullName" className={authLabel}>Full Name</Label>
            <Input id="fullName" name="fullName" type="text" placeholder="What should we call you?"
              value={formData.fullName} onChange={handleInputChange} disabled={isLoading} className={authInput} />
            {err('fullName')}
          </div>
          <div className="space-y-2">
            <Label htmlFor="email" className={authLabel}>Email</Label>
            <Input id="email" name="email" type="email" placeholder="you@yourdomain.com"
              value={formData.email} onChange={handleInputChange} disabled={isLoading} className={authInput} />
            {err('email')}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="profession" className={authLabel}>I am a</Label>
            <Select value={formData.profession} onValueChange={(v) => setFormData((p) => ({ ...p, profession: v }))}>
              <SelectTrigger id="profession" className={authInput}><SelectValue placeholder="Student or pro?" /></SelectTrigger>
              <SelectContent className={selectContent}>
                <SelectItem value="student">Student</SelectItem>
                <SelectItem value="professional">Professional</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="timezone" className={authLabel}>Timezone</Label>
            <Select value={formData.timezone} onValueChange={(v) => setFormData((p) => ({ ...p, timezone: v }))}>
              <SelectTrigger id="timezone" className={authInput}><SelectValue placeholder="Where are you?" /></SelectTrigger>
              <SelectContent className={selectContent}>
                <SelectItem value="IST">IST (India)</SelectItem>
                <SelectItem value="UTC">UTC</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="workingHoursStart" className={authLabel}>Work Start</Label>
            <Input id="workingHoursStart" name="workingHoursStart" type="time"
              value={formData.workingHoursStart} onChange={handleInputChange} className={authInput} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="workingHoursEnd" className={authLabel}>Work End</Label>
            <Input id="workingHoursEnd" name="workingHoursEnd" type="time"
              value={formData.workingHoursEnd} onChange={handleInputChange} className={authInput} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sessionDuration" className={authLabel}>Session (min)</Label>
            <Input id="sessionDuration" name="sessionDuration" type="number" placeholder="e.g. 45 focus"
              value={formData.sessionDuration} onChange={handleInputChange} className={authInput} />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="productiveHours" className={authLabel}>Peak Productive Hours</Label>
          <Input
            id="productiveHours"
            name="productiveHours"
            placeholder="When your brain works best, e.g. 09:00-11:00, 15:00-17:00"
            value={formData.productiveHours.join(', ')}
            onChange={(e) =>
              setFormData((prev) => ({
                ...prev,
                productiveHours: e.target.value.split(',').map((h) => h.trim()),
              }))
            }
            className={authInput}
          />
          <p className="text-xs" style={{ color: 'var(--mo-muted)' }}>Comma-separated time ranges</p>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="password" className={authLabel}>Password</Label>
            <div className="relative">
              <Input id="password" name="password" type={showPassword ? 'text' : 'password'}
                placeholder="Make it a good one (8+ chars)" value={formData.password}
                onChange={handleInputChange} disabled={isLoading} className={`${authInput} pr-10`} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} disabled={isLoading}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white">
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {err('password')}
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmPassword" className={authLabel}>Confirm Password</Label>
            <div className="relative">
              <Input id="confirmPassword" name="confirmPassword" type={showConfirmPassword ? 'text' : 'password'}
                placeholder="Once more, to be sure" value={formData.confirmPassword}
                onChange={handleInputChange} disabled={isLoading} className={`${authInput} pr-10`} />
              <button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)} disabled={isLoading}
                aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white">
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {err('confirmPassword')}
          </div>
        </div>

        <Button type="submit" disabled={!isFormValid || isLoading} className={`${authPrimaryBtn} mt-2`}>
          {isLoading ? 'Creating Account...' : 'Create Account'}
        </Button>
      </form>
    </AuthShell>
  );
}