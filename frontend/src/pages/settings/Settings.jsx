import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  User,
  Bell,
  Zap,
  Calendar as CalendarIcon,
  Palette,
  Mail,
  Loader,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import {
  checkGmailStatus,
  connectGmail,
  disconnectGmail,
} from "@/services/gmailService";
import { API_BASE } from "@/services/apiConfig";

export default function Settings() {
  const token = localStorage.getItem("token");
  const [searchParams, setSearchParams] = useSearchParams();

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    timezone: "IST",
    workingHoursStart: "09:00",
    workingHoursEnd: "18:00",
  });

  const [preferences, setPreferences] = useState({
    emailNotifications: true,
    pushNotifications: false,
    dailySummary: true,
    darkMode: false,
  });

  const [isCalendarConnected, setIsCalendarConnected] = useState(false);
  const [isGmailConnected, setIsGmailConnected] = useState(false);
  const [connectedEmail, setConnectedEmail] = useState("");
  const [isStatusLoading, setIsStatusLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);

  const oauthConnected = searchParams.get("calendar_connected");
  const oauthError = searchParams.get("error");
  const oauthEmail = searchParams.get("email");

  const showToast = (message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const loadProfile = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/users/profile`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.ok) {
        const data = await res.json();
        setFormData({
          name: data.profile?.name || "",
          email: data.email || "",
          timezone: data.profile?.timezone || "IST",
          workingHoursStart: data.profile?.working_hours_start || "09:00",
          workingHoursEnd: data.profile?.working_hours_end || "18:00",
        });
        setPreferences({
          emailNotifications: data.preferences?.email_reminders ?? true,
          pushNotifications: data.preferences?.push_notifications ?? false,
          dailySummary: data.preferences?.daily_summary ?? true,
          darkMode: preferences.darkMode,
        });
      }
    } catch (e) { }
  };

  const checkStatus = async () => {
    if (!token) return;
    setError("");
    try {
      const status = await checkGmailStatus(token);
      setIsCalendarConnected(status.connected);
      setIsGmailConnected(status.connected);
      setConnectedEmail(status.email || "");
    } catch (err) {
      setError(err.message || "Failed to load connection status");
    } finally {
      setIsStatusLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
    checkStatus();
  }, [token]);

  useEffect(() => {
    if (oauthConnected === "true") {
      setIsCalendarConnected(true);
      setIsGmailConnected(true);
      if (oauthEmail) {
        setConnectedEmail(oauthEmail);
      }
      showToast("Connected successfully");
      setSearchParams({}, { replace: true });
      checkStatus();
    } else if (oauthError) {
      const readable =
        oauthError === "missing_code"
          ? "OAuth cancelled"
          : "Network error";
      setError(readable);
      showToast(readable, "error");
      setSearchParams({}, { replace: true });
    }
  }, [oauthConnected, oauthError, oauthEmail]);

  const handleInputChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handlePreferenceChange = (field, value) => {
    setPreferences((prev) => ({ ...prev, [field]: value }));
  };

  const handleConnect = async () => {
    if (!token) return;
    setIsStatusLoading(true);
    setError("");
    try {
      const { authorization_url } = await connectGmail(token);
      window.location.href = authorization_url;
    } catch (err) {
      setError(err.message || "Failed to initiate connection");
      showToast("Failed to initiate connection", "error");
      setIsStatusLoading(false);
    }
  };

  const handleDisconnect = async () => {
    if (!token) return;
    setIsStatusLoading(true);
    setError("");
    try {
      await disconnectGmail(token);
      setIsCalendarConnected(false);
      setIsGmailConnected(false);
      setConnectedEmail("");
      showToast("Disconnected successfully");
    } catch (err) {
      setError(err.message || "Failed to disconnect");
      showToast("Failed to disconnect", "error");
    } finally {
      setIsStatusLoading(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/users/profile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          profile_data: {
            name: formData.name,
            profession: "professional",
            working_hours_start: formData.workingHoursStart || "09:00",
            working_hours_end: formData.workingHoursEnd || "18:00",
            productive_hours: ["09:00-11:00"],
            preferred_session_duration: 60,
            timezone: formData.timezone,
          },
          pref_data: {
            email_reminders: preferences.emailNotifications,
            push_notifications: preferences.pushNotifications,
            daily_summary: preferences.dailySummary,
          },
        }),
      });
      if (res.ok) {
        showToast("Profile updated successfully");
      } else {
        showToast("Failed to update profile", "error");
      }
    } catch (e) {
      showToast("Failed to update profile", "error");
    }
  };

  const workingWindowHours = (() => {
    if (!formData.workingHoursStart || !formData.workingHoursEnd) return null;
    const [sh, sm] = formData.workingHoursStart.split(":").map(Number);
    const [eh, em] = formData.workingHoursEnd.split(":").map(Number);
    const diff = eh * 60 + em - (sh * 60 + sm);
    if (!(diff > 0)) return null;
    const hours = (diff / 60).toFixed(1);
    return hours.endsWith(".0") ? parseInt(hours) : hours;
  })();

  return (
    <main className="flex-1 overflow-y-auto">
      <div className="p-6 md:p-8 space-y-6 max-w-3xl mx-auto">
        <div className="pt-6">
          <p style={EYEBROW_STYLE}>{"// system.config"}</p>
          <h2
            className="text-4xl font-extrabold text-balance"
            style={{ color: "#F3EBE0", letterSpacing: "-0.03em" }}
          >
            My <span style={{ color: "#FF9A4D" }}>Settings</span>
          </h2>
          <p className="text-sm mt-2 text-[rgba(243,235,224,0.62)]">
            Manage your account and preferences
          </p>
        </div>

        {toast && (
          <div
            role="status"
            className={`fixed top-20 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-[10px] shadow-lg border text-sm backdrop-blur-md animate-in fade-in slide-in-from-top-4 duration-200 ${
              toast.type === "error"
                ? "bg-[rgba(40,10,10,0.9)] border-[rgba(255,77,77,0.4)] text-[#FF8A8A]"
                : toast.type === "info"
                  ? "bg-[rgba(30,18,8,0.9)] border-[rgba(255,154,77,0.4)] text-[#FFC895]"
                  : "bg-[rgba(8,28,26,0.9)] border-[rgba(122,223,214,0.4)] text-[#A9EEE8]"
            }`}
          >
            {toast.type === "error" ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : toast.type === "info" ? (
              <Loader className="w-4 h-4 shrink-0 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#7ADFD6]" />
            )}
            <span>{toast.message}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 px-4 py-3 rounded-[10px] text-sm backdrop-blur-md border border-[rgba(255,77,77,0.35)] bg-[rgba(255,77,77,0.10)] text-[#FF8A8A]"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Card className={CARD}>
          <SectionHeader icon={User} title="Profile" />
          <Separator className={SEPARATOR} />

          <div className="space-y-5">
            <div>
              <label htmlFor="settings-name" className={LABEL}>
                Full Name
              </label>
              <Input
                id="settings-name"
                value={formData.name}
                onChange={(e) => handleInputChange("name", e.target.value)}
                placeholder="Your name"
                className={INPUT}
              />
            </div>

            <div>
              <label htmlFor="settings-email" className={LABEL}>
                Email
              </label>
              <Input
                id="settings-email"
                type="email"
                value={formData.email}
                disabled
                className={`${INPUT} disabled:opacity-70 disabled:bg-[rgba(255,255,255,0.02)] dark:disabled:bg-[rgba(255,255,255,0.02)] disabled:text-[rgba(243,235,224,0.6)]`}
              />
            </div>

            <div>
              <label className={LABEL}>Timezone</label>
              <Select
                value={formData.timezone}
                onValueChange={(val) => handleInputChange("timezone", val)}
              >
                <SelectTrigger className={`${INPUT} w-full`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className={SELECT_CONTENT}>
                  <SelectItem className={SELECT_ITEM} value="IST">IST (India)</SelectItem>
                  <SelectItem className={SELECT_ITEM} value="UTC">UTC</SelectItem>
                  <SelectItem className={SELECT_ITEM} value="EST">EST (US Eastern)</SelectItem>
                  <SelectItem className={SELECT_ITEM} value="PST">PST (US Pacific)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="settings-start" className={LABEL}>
                  Working Hours Start
                </label>
                <Input
                  id="settings-start"
                  type="time"
                  value={formData.workingHoursStart}
                  onChange={(e) => handleInputChange("workingHoursStart", e.target.value)}
                  className={`${INPUT} [color-scheme:dark]`}
                />
              </div>
              <div>
                <label htmlFor="settings-end" className={LABEL}>
                  Working Hours End
                </label>
                <Input
                  id="settings-end"
                  type="time"
                  value={formData.workingHoursEnd}
                  onChange={(e) => handleInputChange("workingHoursEnd", e.target.value)}
                  className={`${INPUT} [color-scheme:dark]`}
                />
              </div>
            </div>

            {workingWindowHours !== null && (
              <p className="flex items-center gap-2 text-xs text-[#FFC895] bg-[rgba(255,154,77,0.08)] px-3 py-2.5 rounded-lg border border-[rgba(255,154,77,0.2)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#FF9A4D] shrink-0" />
                Active daily schedule window: {workingWindowHours} hours
              </p>
            )}

            <div className="flex justify-end pt-1">
              <Button variant="accent" onClick={handleSaveProfile} className="h-10 px-5 font-semibold">
                Save Profile
              </Button>
            </div>
          </div>
        </Card>

        <Card className={CARD}>
          <SectionHeader icon={Bell} title="Notifications" />
          <Separator className={SEPARATOR} />

          <div className="space-y-2">
            {[
              {
                label: "Email Notifications",
                description: "Receive email updates about tasks and reminders",
                key: "emailNotifications",
              },
              {
                label: "Push Notifications",
                description: "Get push notifications on your device",
                key: "pushNotifications",
              },
              {
                label: "Daily Summary",
                description: "Receive a daily summary of your productivity",
                key: "dailySummary",
              },
            ].map((pref) => (
              <PreferenceRow
                key={pref.key}
                label={pref.label}
                description={pref.description}
                checked={preferences[pref.key]}
                onChange={(value) => handlePreferenceChange(pref.key, value)}
              />
            ))}
          </div>
        </Card>

        <Card className={CARD}>
          <SectionHeader icon={Palette} title="Appearance" />
          <Separator className={SEPARATOR} />
          <PreferenceRow
            label="Dark Mode"
            description="Use dark theme for the app"
            checked={preferences.darkMode}
            onChange={(value) => handlePreferenceChange("darkMode", value)}
          />
        </Card>

        <Card className={CARD}>
          <SectionHeader icon={CalendarIcon} title="Google Calendar Integration" />
          <Separator className={SEPARATOR} />
          {isStatusLoading ? (
            <IntegrationSkeleton />
          ) : (
            <IntegrationRow
              icon={CalendarIcon}
              name="Google Calendar"
              description="Sync your calendar events with PA"
              connected={isCalendarConnected}
              email={connectedEmail}
              connectLabel="Connect"
              onConnect={handleConnect}
              onDisconnect={handleDisconnect}
            />
          )}
        </Card>

        <Card className={CARD}>
          <SectionHeader icon={Mail} title="Gmail Integration" />
          <Separator className={SEPARATOR} />
          {isStatusLoading ? (
            <IntegrationSkeleton />
          ) : (
            <IntegrationRow
              icon={Mail}
              name="Gmail"
              description="Allow PA to read Gmail to extract actionable task suggestions. This happens securely and completely locally."
              connected={isGmailConnected}
              email={connectedEmail}
              connectLabel="Connect Gmail"
              onConnect={handleConnect}
              onDisconnect={handleDisconnect}
            />
          )}
        </Card>

        <Card className="glass-card p-6 md:p-7 gap-5 border-[rgba(255,77,77,0.3)]">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[rgba(255,77,77,0.12)] border border-[rgba(255,77,77,0.3)]">
              <AlertCircle className="w-4 h-4 text-[#FF8A8A]" />
            </div>
            <h3 className="font-semibold text-[#FF8A8A]">Danger Zone</h3>
          </div>
          <Separator className="bg-[rgba(255,77,77,0.18)]" />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-[rgba(243,235,224,0.6)]">
              Permanently delete your account and all associated data.
            </p>
            <Button variant="outline" className={DANGER_BTN}>
              Delete Account
            </Button>
          </div>
        </Card>
      </div>
    </main>
  );
}

const EYEBROW_STYLE = {
  fontFamily: "'IBM Plex Mono', monospace",
  fontSize: "11px",
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: "rgba(255,190,140,0.75)",
  marginBottom: "12px",
};

const CARD = "glass-card p-6 md:p-7 gap-5";
const SEPARATOR = "bg-[rgba(255,154,77,0.16)]";
const LABEL = "text-sm font-medium text-[rgba(243,235,224,0.82)]";
const INPUT =
  "mt-2 h-11 bg-[rgba(255,255,255,0.04)] border-[rgba(255,154,77,0.22)] text-[#F3EBE0] " +
  "placeholder:text-[rgba(243,235,224,0.35)] focus-visible:ring-[rgba(255,154,77,0.35)] focus-visible:border-[rgba(255,154,77,0.6)]";
const SELECT_CONTENT =
  "bg-[rgba(20,12,6,0.97)] border-[rgba(255,154,77,0.25)] text-[#F3EBE0] backdrop-blur-xl";
const SELECT_ITEM = "focus:bg-[rgba(255,154,77,0.14)] focus:text-[#FFE0C2]";
const SWITCH =
  "data-checked:bg-[#FF9A4D] data-unchecked:bg-[rgba(255,255,255,0.12)] dark:data-unchecked:bg-[rgba(255,255,255,0.12)] " +
  "border border-[rgba(255,154,77,0.25)]";
const DANGER_BTN =
  "h-9 px-4 border-[rgba(255,77,77,0.35)] bg-[rgba(255,77,77,0.08)] text-[#FF8A8A] " +
  "hover:bg-[rgba(255,77,77,0.16)] hover:text-[#FFB0B0] hover:border-[rgba(255,77,77,0.55)] backdrop-blur-md transition-colors self-start sm:self-center";

function SectionHeader({ icon: Icon, title }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[rgba(255,154,77,0.12)] border border-[rgba(255,154,77,0.3)]">
        <Icon className="w-4 h-4 text-[#FF9A4D]" />
      </div>
      <h3 className="font-semibold text-[#F3EBE0]">{title}</h3>
    </div>
  );
}

function PreferenceRow({ label, description, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-4 p-3 rounded-lg hover:bg-[rgba(255,154,77,0.06)] transition-colors">
      <div className="flex-1">
        <p className="font-medium text-[#F3EBE0]">{label}</p>
        <p className="text-sm text-[rgba(243,235,224,0.6)] mt-0.5">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} className={SWITCH} />
    </div>
  );
}

function IntegrationSkeleton() {
  return (
    <div className="space-y-3 animate-pulse">
      <div className="h-4 bg-[rgba(255,154,77,0.14)] rounded w-1/4" />
      <div className="h-12 bg-[rgba(255,255,255,0.06)] rounded-lg w-full" />
    </div>
  );
}

function IntegrationRow({ icon: Icon, name, description, connected, email, connectLabel, onConnect, onDisconnect }) {
  return (
    <div
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border ${
        connected
          ? "border-[rgba(122,223,214,0.25)] bg-[rgba(122,223,214,0.05)]"
          : "border-[rgba(255,154,77,0.18)] bg-[rgba(255,255,255,0.03)]"
      }`}
    >
      <div className="flex items-start gap-3">
        <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${connected ? "text-[#7ADFD6]" : "text-[rgba(243,235,224,0.45)]"}`} />
        <div>
          <div className="flex items-center gap-2">
            <p className="font-medium text-[#F3EBE0]">{name}</p>
            {connected && (
              <span className="text-[10px] font-semibold bg-[rgba(122,223,214,0.12)] text-[#A9EEE8] border border-[rgba(122,223,214,0.35)] px-2 py-0.5 rounded-full">
                Connected
              </span>
            )}
          </div>
          <p className="text-xs text-[rgba(243,235,224,0.55)] mt-1 max-w-md leading-relaxed">
            {connected ? email : description}
          </p>
        </div>
      </div>
      {connected ? (
        <Button variant="outline" size="sm" onClick={onDisconnect} className={DANGER_BTN}>
          Disconnect
        </Button>
      ) : (
        <Button variant="accent" size="sm" onClick={onConnect} className="h-9 px-4 font-semibold self-start sm:self-center">
          {connectLabel}
        </Button>
      )}
    </div>
  );
}
