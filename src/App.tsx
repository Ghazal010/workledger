import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, BriefcaseBusiness, CalendarDays, CircleDollarSign, Cloud, FileText, LockKeyhole, LogIn, LogOut, ShieldCheck, Wallet } from "lucide-react";
import { emptyWorkLedgerData, type WorkLedgerData } from "./types";
import { loadFromGoogleDrive, saveToGoogleDrive } from "./googleDrive";

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string }) => void;
          }) => { requestAccessToken: () => void };
          revoke: (token: string, callback?: () => void) => void;
        };
      };
    };
  }
}

type GoogleUser = { name: string; email: string; picture?: string };

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const DRIVE_SCOPE = "openid email profile https://www.googleapis.com/auth/drive.file";

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("#google-identity-script");
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Google sign-in could not load.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.id = "google-identity-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google sign-in could not load."));
    document.head.appendChild(script);
  });
}

async function getGoogleUser(accessToken: string): Promise<GoogleUser> {
  const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error("Google account details could not be read.");
  const user = await response.json();
  return { name: user.name ?? "Google user", email: user.email, picture: user.picture };
}

function formatMoney(value: number, currency = "PKR") {
  return new Intl.NumberFormat("en-PK", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value || 0);
}

export default function App() {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<GoogleUser | null>(null);
  const [data, setData] = useState<WorkLedgerData>(emptyWorkLedgerData);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Your records belong to you. Sign in to connect your Google Drive.");
  const [hasDriveFile, setHasDriveFile] = useState(false);

  useEffect(() => {
    document.title = "WorkLedger";
  }, []);

  const totalReceived = useMemo(
    () => data.salaries.reduce((sum, item) => sum + item.receivedAmount, 0),
    [data.salaries],
  );

  async function signIn() {
    if (!CLIENT_ID) {
      setMessage("Google sign-in setup is not finished yet. The app needs its Google OAuth Client ID.");
      return;
    }
    setBusy(true);
    setMessage("Connecting securely to Google…");
    try {
      await loadGoogleScript();
      const oauth = window.google?.accounts?.oauth2;
      if (!oauth) throw new Error("Google sign-in is unavailable.");
      const client = oauth.initTokenClient({
        client_id: CLIENT_ID,
        scope: DRIVE_SCOPE,
        callback: async (response) => {
          if (response.error || !response.access_token) {
            setBusy(false);
            setMessage("Google sign-in was not completed. Please try again.");
            return;
          }
          try {
            const profile = await getGoogleUser(response.access_token);
            const savedData = await loadFromGoogleDrive(response.access_token);
            setAccessToken(response.access_token);
            setUser(profile);
            setData(savedData ?? emptyWorkLedgerData());
            setHasDriveFile(Boolean(savedData));
            setMessage(savedData
              ? "Your WorkLedger records are connected to your Google Drive."
              : "Your private WorkLedger folder is ready. Add your first records.");
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "Could not connect to Google Drive.");
          } finally {
            setBusy(false);
          }
        },
      });
      client.requestAccessToken();
    } catch (error) {
      setBusy(false);
      setMessage(error instanceof Error ? error.message : "Google sign-in failed.");
    }
  }

  async function saveRecords() {
    if (!accessToken) return;
    setBusy(true);
    try {
      await saveToGoogleDrive(accessToken, data);
      setHasDriveFile(true);
      setMessage("Saved to your Google Drive.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save your records.");
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    if (accessToken) {
      window.google?.accounts?.oauth2?.revoke(accessToken);
    }
    setAccessToken(null);
    setUser(null);
    setData(emptyWorkLedgerData());
    setHasDriveFile(false);
    setMessage("Signed out. Your saved records remain in your Google Drive.");
  }

  function updateProfile<K extends keyof WorkLedgerData["profile"]>(
    key: K,
    value: WorkLedgerData["profile"][K],
  ) {
    setData((current) => ({
      ...current,
      profile: { ...current.profile, [key]: value },
    }));
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "workledger-backup.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="WorkLedger home">
          <span className="brand-mark"><BriefcaseBusiness size={19} /></span>
          <span>workledger<span className="brand-period">.</span></span>
        </a>
        {user ? (
          <div className="account-chip">
            {user.picture ? <img src={user.picture} alt="" /> : <span className="avatar-fallback">{user.name[0]}</span>}
            <span className="account-email">{user.email}</span>
            <button className="icon-button" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
          </div>
        ) : (
          <span className="private-label"><LockKeyhole size={14} /> Private by design</span>
        )}
      </header>

      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">YOUR WORK. YOUR RECORDS. YOURS.</span>
          <h1>A clearer picture of<br /><em>your working life.</em></h1>
          <p>Keep salary, attendance, leave and expenses in one calm, organised place. Your records live in your own Google Drive.</p>
          {!user ? (
            <button className="primary-button" onClick={signIn} disabled={busy}>
              <LogIn size={18} /> {busy ? "Connecting…" : "Continue with Google"}
            </button>
          ) : (
            <button className="primary-button" onClick={saveRecords} disabled={busy}>
              <Cloud size={18} /> {busy ? "Saving…" : "Save to my Google Drive"}
            </button>
          )}
          <div className="trust-line"><ShieldCheck size={15} /> Your Drive. Your account. Your records.</div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" /><div className="orbit orbit-two" />
          <div className="paper-card">
            <div className="paper-top"><span>MONTHLY OVERVIEW</span><span className="paper-dot" /></div>
            <div className="paper-amount">Rs 45,000</div>
            <div className="paper-sub">Monthly salary</div>
            <div className="paper-line"><span /><span /></div>
            <div className="paper-foot"><span>Attendance</span><strong>On track</strong></div>
          </div>
          <div className="floating-tag"><CalendarDays size={16} /> Every detail, in place</div>
          <div className="floating-coin"><CircleDollarSign size={25} /></div>
        </div>
      </section>

      <section className="status-strip" aria-live="polite">
        <span className={accessToken ? "status-dot connected" : "status-dot"} />
        <span>{message}</span>
      </section>

      {user && (
        <section className="workspace">
          <div className="section-heading">
            <div><span className="eyebrow">YOUR SPACE</span><h2>Welcome, {user.name.split(" ")[0]}.</h2></div>
            <span className="drive-status"><Cloud size={15} /> {hasDriveFile ? "Drive synced" : "Drive connected"}</span>
          </div>
          <div className="summary-grid">
            <article className="summary-card"><span className="summary-icon"><Wallet size={18} /></span><span className="summary-label">Monthly salary</span><strong>{formatMoney(data.profile.monthlySalary, data.profile.currency)}</strong><small>From your employment profile</small></article>
            <article className="summary-card"><span className="summary-icon"><CircleDollarSign size={18} /></span><span className="summary-label">Total received</span><strong>{formatMoney(totalReceived, data.profile.currency)}</strong><small>Across recorded salary payments</small></article>
            <article className="summary-card"><span className="summary-icon"><CalendarDays size={18} /></span><span className="summary-label">Attendance entries</span><strong>{data.attendance.length}</strong><small>Days recorded</small></article>
            <article className="summary-card"><span className="summary-icon"><FileText size={18} /></span><span className="summary-label">Leave entries</span><strong>{data.leaves.length}</strong><small>Requests and approved leave</small></article>
          </div>
          <div className="profile-panel">
            <div className="panel-heading"><div><span className="eyebrow">GETTING STARTED</span><h3>Employment profile</h3></div><button className="text-button" onClick={exportJson}><ArrowDownToLine size={16} /> Export backup</button></div>
            <div className="profile-form">
              <label>Employer<input value={data.profile.employer} onChange={(event) => updateProfile("employer", event.target.value)} placeholder="Company name" /></label>
              <label>Job title<input value={data.profile.position} onChange={(event) => updateProfile("position", event.target.value)} placeholder="Your role" /></label>
              <label>Start date<input type="date" value={data.profile.startDate} onChange={(event) => updateProfile("startDate", event.target.value)} /></label>
              <label>Monthly salary<input type="number" min="0" value={data.profile.monthlySalary || ""} onChange={(event) => updateProfile("monthlySalary", Number(event.target.value))} placeholder="45000" /></label>
              <label>Weekly hours<input type="number" min="0" value={data.profile.weeklyHours || ""} onChange={(event) => updateProfile("weeklyHours", Number(event.target.value))} placeholder="20" /></label>
              <label>Annual leave days<input type="number" min="0" value={data.profile.annualLeaveDays || ""} onChange={(event) => updateProfile("annualLeaveDays", Number(event.target.value))} placeholder="10" /></label>
            </div>
            <p className="panel-note">These details are a starting point. You can change them at any time. Nothing is saved until you choose “Save to my Google Drive”.</p>
            <button className="primary-button save-button" onClick={saveRecords} disabled={busy}><Cloud size={17} /> {busy ? "Saving…" : "Save my profile"}</button>
          </div>
        </section>
      )}

      <section className="feature-section">
        <div className="section-heading"><div><span className="eyebrow">ONE PLACE, LESS PAPERWORK</span><h2>Everything that adds up.</h2></div></div>
        <div className="feature-grid">
          <div className="feature-card"><CalendarDays /><h3>Attendance</h3><p>Track workdays, hours and overtime.</p></div>
          <div className="feature-card"><Wallet /><h3>Salary</h3><p>Record payments, deductions and bonuses.</p></div>
          <div className="feature-card"><BriefcaseBusiness /><h3>Leave</h3><p>Keep an eye on leave and balances.</p></div>
          <div className="feature-card"><FileText /><h3>Documents</h3><p>Keep important work files together.</p></div>
        </div>
      </section>

      <footer><span>workledger<span className="brand-period">.</span></span><span>Built for a more organised working life.</span></footer>
    </main>
  );
}
