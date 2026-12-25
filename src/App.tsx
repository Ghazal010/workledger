import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, BriefcaseBusiness, CalendarDays, CircleDollarSign, Cloud, FileText, LockKeyhole, LogIn, LogOut, Plus, ShieldCheck, Trash2, Wallet } from "lucide-react";
import { emptyWorkLedgerData, calculateWorkedHours, calculateLeaveBalance, calculateMonthlySalary, type AttendanceRecord, type ExpenseRecord, type LeaveRecord, type SalaryRecord, type OvertimeRecord, type BonusRecord, type WorkLedgerData } from "./types";
import { loadFromGoogleDrive, saveToGoogleDrive, validateWorkLedgerBackup } from "./googleDrive";
import { deleteWorkDocument, listWorkDocuments, uploadWorkDocument, type WorkDocument } from "./driveDocuments";

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: { access_token?: string; error?: string }) => void;
          }) => { requestAccessToken: (options?: { prompt?: string }) => void };
          revoke: (token: string, callback?: () => void) => void;
        };
      };
    };
  }
}

type GoogleUser = { name: string; email: string; picture?: string };
type Section = "overview" | "attendance" | "salary" | "leave" | "expenses" | "overtime" | "bonuses" | "reports" | "documents";
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const DRIVE_SCOPE = "openid email profile https://www.googleapis.com/auth/drive.file";
const today = () => new Date().toISOString().slice(0, 10);
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("#google-identity-script");
    if (existing) {
      if (existing.dataset.loaded === "true") { resolve(); return; }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Google sign-in could not load.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.id = "google-identity-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => { script.dataset.loaded = "true"; resolve(); };
    script.onerror = () => reject(new Error("Google sign-in could not load."));
    document.head.appendChild(script);
  });
}

async function getGoogleUser(accessToken: string): Promise<GoogleUser> {
  const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error("Google account details could not be read. Please sign in again.");
  const user = await response.json() as { name?: string; email?: string; email_verified?: boolean; picture?: string };
  if (!user.email || user.email_verified !== true) {
    throw new Error("Google did not confirm this account's email address. WorkLedger cannot connect an unverified account.");
  }
  return { name: user.name || "Google user", email: user.email, picture: user.picture };
}

function money(value: number, currency = "PKR") {
  try { return new Intl.NumberFormat("en-PK", { style: "currency", currency, maximumFractionDigits: 0 }).format(value || 0); }
  catch { return `${currency} ${(value || 0).toLocaleString()}`; }
}

export default function App() {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<GoogleUser | null>(null);
  const [data, setData] = useState<WorkLedgerData>(emptyWorkLedgerData);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Your records belong to you. Sign in to connect your Google Drive.");
  const [hasDriveFile, setHasDriveFile] = useState(false);
  const [section, setSection] = useState<Section>("overview");
  const [documents, setDocuments] = useState<WorkDocument[]>([]);
  const [documentsBusy, setDocumentsBusy] = useState(false);
  const latestDataRef = useRef(data);
  const lastSavedRef = useRef("");
  const savingRef = useRef(false);
  const savePendingRef = useRef(false);
  const sessionRef = useRef(0);
  const activeTokenRef = useRef<string | null>(null);

  useEffect(() => { latestDataRef.current = data; }, [data]);
  useEffect(() => { document.title = "WorkLedger"; }, []);

  async function persistLatest(token: string, session: number, manual = false) {
    if (savingRef.current) { savePendingRef.current = true; return; }
    savingRef.current = true;
    try {
      do {
        savePendingRef.current = false;
        const snapshot = JSON.stringify(latestDataRef.current);
        if (snapshot !== lastSavedRef.current) {
          await saveToGoogleDrive(token, latestDataRef.current);
          if (session !== sessionRef.current) return;
          lastSavedRef.current = snapshot;
          setHasDriveFile(true);
        }
      } while (session === sessionRef.current && (savePendingRef.current || JSON.stringify(latestDataRef.current) !== lastSavedRef.current));
      if (session === sessionRef.current) {
        setMessage(manual
          ? `Saved to your Google Drive at ${new Date().toLocaleTimeString()}.`
          : "All changes saved to your Google Drive automatically.");
      }
    } catch (error) {
      if (session === sessionRef.current) {
        setMessage(error instanceof Error ? error.message : "Could not save your records. Please try again.");
      }
    } finally {
      savingRef.current = false;
      if (savePendingRef.current && activeTokenRef.current) {
        savePendingRef.current = false;
        const nextToken = activeTokenRef.current;
        const nextSession = sessionRef.current;
        window.setTimeout(() => { void persistLatest(nextToken, nextSession); }, 250);
      }
    }
  }

  useEffect(() => {
    if (!accessToken) return;
    if (JSON.stringify(data) === lastSavedRef.current) return;
    setMessage("Unsaved changes. WorkLedger will save them to your Google Drive shortly.");
    const session = sessionRef.current;
    const timer = window.setTimeout(() => { void persistLatest(accessToken, session); }, 1200);
    return () => window.clearTimeout(timer);
  }, [accessToken, data]);

  const totalReceived = useMemo(() => data.salaries.reduce((sum, item) => sum + item.receivedAmount, 0), [data.salaries]);
  const totalExpenses = useMemo(() => data.expenses.reduce((sum, item) => sum + item.amount, 0), [data.expenses]);
  const approvedLeave = useMemo(() => data.leaves.filter((item) => item.status === "approved").reduce((sum, item) => sum + item.days, 0), [data.leaves]);
  const overtimeHours = useMemo(() => data.overtime.reduce((sum, item) => sum + item.hours, 0), [data.overtime]);
  const bonusReceived = useMemo(() => data.bonuses.filter((item) => item.status === "received").reduce((sum, item) => sum + item.amount, 0), [data.bonuses]);

  async function signIn() {
    if (!CLIENT_ID) { setMessage("Google sign-in setup is not finished yet. The app needs its Google OAuth Client ID."); return; }
    setBusy(true); setMessage("Connecting securely to Google…");
    try {
      await loadGoogleScript();
      const oauth = window.google?.accounts?.oauth2;
      if (!oauth) throw new Error("Google sign-in is unavailable.");
      const client = oauth.initTokenClient({
        client_id: CLIENT_ID, scope: DRIVE_SCOPE,
        callback: async (response) => {
          if (response.error || !response.access_token) { setBusy(false); setMessage("Google sign-in was not completed. Please try again."); return; }
          try {
            const [profile, savedData] = await Promise.all([getGoogleUser(response.access_token), loadFromGoogleDrive(response.access_token)]);
            const initialData = savedData ?? emptyWorkLedgerData();
            sessionRef.current += 1;
            activeTokenRef.current = response.access_token!;
            savePendingRef.current = false;
            lastSavedRef.current = JSON.stringify(initialData);
            latestDataRef.current = initialData;
            setAccessToken(response.access_token); setUser(profile); setData(initialData); setHasDriveFile(Boolean(savedData));
            setMessage(savedData ? "Your WorkLedger records are connected to your Google Drive." : "Your private WorkLedger folder is ready. Add your first records.");
            try { setDocuments(await listWorkDocuments(response.access_token)); } catch { setDocuments([]); }
          } catch (error) { setMessage(error instanceof Error ? error.message : "Could not connect to Google Drive."); }
          finally { setBusy(false); }
        },
      });
      client.requestAccessToken({ prompt: "select_account" });
    } catch (error) { setBusy(false); setMessage(error instanceof Error ? error.message : "Google sign-in failed."); }
  }

  async function saveRecords() {
    if (!accessToken || busy) return;
    setBusy(true);
    await persistLatest(accessToken, sessionRef.current, true);
    setBusy(false);
  }

  function signOut() {
    sessionRef.current += 1;
    activeTokenRef.current = null;
    savePendingRef.current = false;
    if (accessToken) window.google?.accounts?.oauth2?.revoke(accessToken);
    lastSavedRef.current = ""; latestDataRef.current = emptyWorkLedgerData();
    setAccessToken(null); setUser(null); setData(emptyWorkLedgerData()); setHasDriveFile(false); setSection("overview"); setDocuments([]);
    setMessage("Signed out. Your saved records remain in your Google Drive.");
  }

  function updateProfile<K extends keyof WorkLedgerData["profile"]>(key: K, value: WorkLedgerData["profile"][K]) {
    setData((current) => ({ ...current, profile: { ...current.profile, [key]: value } }));
  }
  async function uploadDocument(file?: File) {
    if (!file || !accessToken) return;
    if (file.size > 15 * 1024 * 1024) { setMessage("Please choose a document smaller than 15 MB."); return; }
    setDocumentsBusy(true);
    try { await uploadWorkDocument(accessToken, file); setDocuments(await listWorkDocuments(accessToken)); setMessage("Document uploaded to your private Google Drive folder."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Document upload failed."); }
    finally { setDocumentsBusy(false); }
  }
  async function removeDocument(id: string) {
    if (!accessToken || !window.confirm("Delete this document from your Google Drive?")) return;
    setDocumentsBusy(true);
    try { await deleteWorkDocument(accessToken, id); setDocuments((items) => items.filter((item) => item.id !== id)); setMessage("Document deleted from your Google Drive."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not delete the document."); }
    finally { setDocumentsBusy(false); }
  }
  function exportJson() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a");
    link.href = url; link.download = "workledger-backup.json"; link.click(); URL.revokeObjectURL(url);
  }
  async function importJson(file?: File) {
    if (!file || !accessToken) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const restored = validateWorkLedgerBackup(parsed);
      if (!window.confirm("Replace your current WorkLedger records with this backup? The restored records will then sync to your Google Drive.")) return;
      latestDataRef.current = restored;
      setData(restored);
      setMessage("Backup loaded. WorkLedger will save the restored records to your Google Drive shortly.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "This backup file could not be restored. Your current records are unchanged.");
    }
  }
  function exportReport() {
    const lines = [
      ["Category","Date / Period","Description","Amount / Hours","Status"],
      ...data.salaries.map((r) => ["Salary",r.month,"Expected / received / difference",`${r.expectedAmount} / ${r.receivedAmount} / ${r.receivedAmount-r.expectedAmount}`, "reconciled"]),
      ...data.expenses.map((r) => ["Expense",r.date,r.category,String(r.amount),r.description]),
      ...data.overtime.map((r) => ["Overtime",r.date,r.notes,`${r.hours} hours; estimated ${r.hours*r.rate}`,r.paid ? "paid" : "unpaid / unknown"]),
      ...data.bonuses.map((r) => ["Bonus",r.date,r.type,String(r.amount),r.status]),
      ...data.leaves.map((r) => ["Leave",r.date,r.type,String(r.days),r.status]),
      ...data.attendance.map((r) => ["Attendance",r.date,r.notes,`${r.startTime}-${r.endTime}; break ${r.breakMinutes} min; net ${calculateWorkedHours(r).toFixed(2)} hours`,"logged"]),
    ];
    const csv = lines.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "workledger-report.csv"; link.click(); URL.revokeObjectURL(url);
  }

  function addRecord<K extends "attendance" | "salaries" | "leaves" | "expenses" | "overtime" | "bonuses">(key: K, record: WorkLedgerData[K][number]) {
    setData((current) => ({ ...current, [key]: [...current[key], record] }));
  }
  function removeRecord<K extends "attendance" | "salaries" | "leaves" | "expenses" | "overtime" | "bonuses">(key: K, id: string) {
    setData((current) => ({ ...current, [key]: current[key].filter((record) => record.id !== id) }));
  }

  const nav: { id: Section; label: string; icon: typeof CalendarDays }[] = [
    { id: "overview", label: "Overview", icon: BriefcaseBusiness }, { id: "attendance", label: "Attendance", icon: CalendarDays },
    { id: "salary", label: "Salary", icon: CircleDollarSign }, { id: "leave", label: "Leave", icon: FileText },
    { id: "expenses", label: "Expenses", icon: Wallet }, { id: "overtime", label: "Overtime", icon: CalendarDays },
    { id: "bonuses", label: "Bonuses", icon: CircleDollarSign }, { id: "documents", label: "Documents", icon: FileText }, { id: "reports", label: "Reports", icon: ArrowDownToLine },
  ];

  return <main className="app-shell">
    <header className="topbar">
      <a className="brand" href="/" aria-label="WorkLedger home"><span className="brand-mark"><BriefcaseBusiness size={19} /></span><span>workledger<span className="brand-period">.</span></span></a>
      {user ? <div className="account-chip">{user.picture ? <img src={user.picture} alt="" /> : <span className="avatar-fallback">{user.name[0]}</span>}<span className="account-email">{user.email}</span><button className="icon-button" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></div> : <span className="private-label"><LockKeyhole size={14} /> Private by design</span>}
    </header>

    {!user ? <><section className="hero"><div className="hero-copy"><span className="eyebrow">YOUR WORK. YOUR RECORDS. YOURS.</span><h1>A clearer picture of<br /><em>your working life.</em></h1><p>Keep salary, attendance, leave and expenses in one calm, organised place. Your records live in your own Google Drive.</p><button className="primary-button" onClick={signIn} disabled={busy}><LogIn size={18} /> {busy ? "Connecting…" : "Continue with Google"}</button><div className="trust-line"><ShieldCheck size={15} /> Your Drive. Your account. Your records.</div></div><div className="hero-art" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="paper-card"><div className="paper-top"><span>MONTHLY OVERVIEW</span><span className="paper-dot" /></div><div className="paper-amount">Rs 45,000</div><div className="paper-sub">Monthly salary</div><div className="paper-line"><span /><span /></div><div className="paper-foot"><span>Attendance</span><strong>On track</strong></div></div><div className="floating-tag"><CalendarDays size={16} /> Every detail, in place</div><div className="floating-coin"><CircleDollarSign size={25} /></div></div></section><section className="feature-section"><div className="section-heading"><div><span className="eyebrow">ONE PLACE, LESS PAPERWORK</span><h2>Everything that adds up.</h2></div></div><div className="feature-grid"><Feature icon={CalendarDays} title="Attendance" text="Track workdays, hours and overtime." /><Feature icon={Wallet} title="Salary" text="Record payments, deductions and bonuses." /><Feature icon={BriefcaseBusiness} title="Leave" text="Keep an eye on leave and balances." /><Feature icon={FileText} title="Expenses" text="Understand where work-related money goes." /></div></section></> : <section className="workspace">
      <div className="section-heading"><div><span className="eyebrow">YOUR SPACE</span><h2>Welcome, {user.name.split(" ")[0]}.</h2></div><span className="drive-status"><Cloud size={15} /> {hasDriveFile ? "Drive synced" : "Drive connected"}</span></div>
      <nav className="section-nav" aria-label="WorkLedger sections">{nav.map(({ id, label, icon: Icon }) => <button key={id} className={section === id ? "nav-tab active" : "nav-tab"} onClick={() => setSection(id)}><Icon size={16} />{label}</button>)}</nav>
      {section === "overview" && <><MonthlySummary data={data} currency={data.profile.currency} /><div className="summary-grid"><Summary icon={Wallet} label="Monthly salary" value={money(data.profile.monthlySalary, data.profile.currency)} note="From your employment profile" /><Summary icon={CircleDollarSign} label="Total received" value={money(totalReceived, data.profile.currency)} note="Recorded salary payments" /><Summary icon={CalendarDays} label="Attendance entries" value={String(data.attendance.length)} note="Days recorded" /><Summary icon={FileText} label="Approved leave" value={`${approvedLeave} days`} note="Across approved requests" /></div>
        <div className="profile-panel"><div className="panel-heading"><div><span className="eyebrow">YOUR DETAILS</span><h3>Employment profile</h3></div><div className="backup-actions"><button className="text-button" onClick={exportJson}><ArrowDownToLine size={16} /> Export backup</button><label className="text-button"><input type="file" accept="application/json,.json" onChange={(e) => { void importJson(e.target.files?.[0]); e.currentTarget.value = ""; }} /> Import backup</label></div></div><div className="profile-form">
          <label>Employer<input value={data.profile.employer} onChange={(e) => updateProfile("employer", e.target.value)} placeholder="Company name" /></label>
          <label>Job title<input value={data.profile.position} onChange={(e) => updateProfile("position", e.target.value)} placeholder="Your role" /></label>
          <label>Start date<input type="date" value={data.profile.startDate} onChange={(e) => updateProfile("startDate", e.target.value)} /></label>
          <label>Monthly salary<input type="number" min="0" value={data.profile.monthlySalary || ""} onChange={(e) => updateProfile("monthlySalary", Number(e.target.value))} placeholder="Monthly amount" /></label>
          <label>Weekly hours<input type="number" min="0" value={data.profile.weeklyHours || ""} onChange={(e) => updateProfile("weeklyHours", Number(e.target.value))} placeholder="e.g. 20" /></label>
          <label>Annual leave days<input type="number" min="0" value={data.profile.annualLeaveDays || ""} onChange={(e) => updateProfile("annualLeaveDays", Number(e.target.value))} placeholder="e.g. 10" /></label>
        </div><p className="panel-note">Changes are saved to your Google Drive automatically. You can also export a separate JSON backup at any time.</p><button className="primary-button save-button" onClick={saveRecords} disabled={busy}><Cloud size={17} /> {busy ? "Saving…" : "Save all records"}</button></div>
        <div className="summary-grid secondary-summary"><Summary icon={Wallet} label="Recorded expenses" value={money(totalExpenses, data.profile.currency)} note="All expense entries" /><Summary icon={CalendarDays} label="Salary records" value={String(data.salaries.length)} note="Payment entries" /><Summary icon={FileText} label="Leave requests" value={String(data.leaves.length)} note="All statuses" /><Summary icon={BriefcaseBusiness} label="Workdays logged" value={String(data.attendance.length)} note="Attendance entries" /><Summary icon={CalendarDays} label="Overtime hours" value={String(overtimeHours)} note="Hours recorded" /><Summary icon={CircleDollarSign} label="Bonuses received" value={money(bonusReceived, data.profile.currency)} note="Paid bonuses" /></div>
      </>}
      {section === "attendance" && <AttendanceSection records={data.attendance} onAdd={(r) => addRecord("attendance", r)} onDelete={(id) => removeRecord("attendance", id)} />}
      {section === "salary" && <SalarySection records={data.salaries} currency={data.profile.currency} onAdd={(r) => addRecord("salaries", r)} onDelete={(id) => removeRecord("salaries", id)} />}
      {section === "leave" && <LeaveSection records={data.leaves} annualLeaveDays={data.profile.annualLeaveDays} startDate={data.profile.startDate} onAdd={(r) => addRecord("leaves", r)} onDelete={(id) => removeRecord("leaves", id)} />}
      {section === "expenses" && <ExpenseSection records={data.expenses} currency={data.profile.currency} onAdd={(r) => addRecord("expenses", r)} onDelete={(id) => removeRecord("expenses", id)} />}
      {section === "overtime" && <OvertimeSection records={data.overtime} currency={data.profile.currency} onAdd={(r) => addRecord("overtime", r)} onDelete={(id) => removeRecord("overtime", id)} />}
      {section === "bonuses" && <BonusSection records={data.bonuses} currency={data.profile.currency} onAdd={(r) => addRecord("bonuses", r)} onDelete={(id) => removeRecord("bonuses", id)} />}
      {section === "reports" && <ReportsSection data={data} currency={data.profile.currency} onExport={exportReport} />}
      {section === "documents" && <DocumentsSection documents={documents} busy={documentsBusy} onUpload={uploadDocument} onDelete={removeDocument} />}
      <div className="save-bar"><span><Cloud size={15} /> {hasDriveFile ? "Your Drive copy is available" : "Connect your private Drive copy"}</span><button className="primary-button save-button" onClick={saveRecords} disabled={busy}><Cloud size={16} />{busy ? "Saving…" : "Save to Google Drive"}</button></div>
    </section>}
    <section className="status-strip" aria-live="polite"><span className={accessToken ? "status-dot connected" : "status-dot"} /><span>{message}</span></section>
    <footer><span>workledger<span className="brand-period">.</span></span><span>Built for a more organised working life.</span></footer>
  </main>;
}


function MonthlySummary({ data, currency }: { data: WorkLedgerData; currency: string }) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const expected = calculateMonthlySalary(data.profile, month);
  const payment = data.salaries.filter((r) => r.month === month).reduce((sum, r) => sum + r.receivedAmount, 0);
  const deductions = data.salaries.filter((r) => r.month === month).reduce((sum, r) => sum + r.deductions, 0);
  const hours = data.attendance.filter((r) => r.date.startsWith(month)).reduce((sum, r) => sum + calculateWorkedHours(r), 0);
  const expenses = data.expenses.filter((r) => r.date.startsWith(month)).reduce((sum, r) => sum + r.amount, 0);
  return <div className="profile-panel monthly-panel"><div className="panel-heading"><div><span className="eyebrow">MONTH AT A GLANCE</span><h3>Monthly snapshot</h3></div><label className="month-picker">Select month<input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label></div><div className="monthly-grid"><Summary icon={Wallet} label="Expected salary" value={money(expected,currency)} note="Calendar-day proration from start date" /><Summary icon={CircleDollarSign} label="Salary received" value={money(payment,currency)} note="Payments recorded for this month" /><Summary icon={CalendarDays} label="Net working hours" value={hours.toFixed(2)} note="Attendance less recorded breaks" /><Summary icon={Wallet} label="Expenses" value={money(expenses,currency)} note="Expenses dated this month" /></div><p className="panel-note">Recorded deductions for this month: {money(deductions,currency)}. Salary figures are estimates and recorded payments, not a payslip or payroll calculation.</p></div>;
}

function Feature({ icon: Icon, title, text }: { icon: typeof CalendarDays; title: string; text: string }) { return <div className="feature-card"><Icon /><h3>{title}</h3><p>{text}</p></div>; }
function Summary({ icon: Icon, label, value, note }: { icon: typeof CalendarDays; label: string; value: string; note: string }) { return <article className="summary-card"><span className="summary-icon"><Icon size={18} /></span><span className="summary-label">{label}</span><strong>{value}</strong><small>{note}</small></article>; }
function Panel({ title, description, children }: { title: string; description: string; children: React.ReactNode }) { return <div className="profile-panel record-panel"><div className="panel-heading"><div><span className="eyebrow">RECORDS</span><h3>{title}</h3><p className="panel-description">{description}</p></div></div>{children}</div>; }
function RecordRows({ headers, rows, onDelete }: { headers: string[]; rows: (string | number)[][]; onDelete: (id: string) => void }) {
  return <div className="table-wrap"><table><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}<th /></tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={String(row[0])}>{row.slice(1).map((cell, i) => <td key={i}>{cell}</td>)}<td><button className="delete-button" onClick={() => onDelete(String(row[0]))} aria-label="Delete record"><Trash2 size={15} /></button></td></tr>) : <tr><td colSpan={headers.length + 1} className="empty-row">No records yet. Add your first entry above.</td></tr>}</tbody></table></div>;
}
function AttendanceSection({ records, onAdd, onDelete }: { records: AttendanceRecord[]; onAdd: (r: AttendanceRecord) => void; onDelete: (id: string) => void }) {
  const totalHours = records.reduce((sum, r) => sum + calculateWorkedHours(r), 0);
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); onAdd({ id: makeId(), date: String(f.get("date")), startTime: String(f.get("start")), endTime: String(f.get("end")), breakMinutes: Number(f.get("break") || 0), notes: String(f.get("notes") || "") }); e.currentTarget.reset(); }
  return <Panel title="Attendance" description="Log your working days, hours and notes."><div className="mini-stats"><span><strong>{totalHours.toFixed(2)}</strong> net hours recorded</span><span><strong>{records.length}</strong> attendance entries</span></div><form className="record-form" onSubmit={submit}><label>Date<input name="date" type="date" defaultValue={today()} required /></label><label>Start time<input name="start" type="time" required /></label><label>End time<input name="end" type="time" required /></label><label>Break (minutes)<input name="break" type="number" min="0" defaultValue="0" /></label><label className="wide-field">Notes<input name="notes" placeholder="Optional note" /></label><button className="primary-button save-button"><Plus size={16} /> Add attendance</button></form><RecordRows headers={["Date","Start","End","Break","Net hours","Notes"]} rows={records.map((r) => [r.id,r.date,r.startTime,r.endTime,`${r.breakMinutes} min`,calculateWorkedHours(r).toFixed(2),r.notes || ""]) } onDelete={onDelete} /></Panel>;
}
function SalarySection({ records, currency, onAdd, onDelete }: { records: SalaryRecord[]; currency: string; onAdd: (r: SalaryRecord) => void; onDelete: (id: string) => void }) {
  const expectedTotal = records.reduce((sum, r) => sum + r.expectedAmount, 0);
  const receivedTotal = records.reduce((sum, r) => sum + r.receivedAmount, 0);
  const variance = receivedTotal - expectedTotal;
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); onAdd({ id: makeId(), month: String(f.get("month")), expectedAmount: Number(f.get("expected")), receivedAmount: Number(f.get("received")), receivedDate: String(f.get("date") || ""), deductions: Number(f.get("deductions") || 0), notes: String(f.get("notes") || "") }); e.currentTarget.reset(); }
  return <Panel title="Salary payments" description="Compare expected salary with what actually arrived."><div className="mini-stats"><span><strong>{money(expectedTotal,currency)}</strong> expected</span><span><strong>{money(receivedTotal,currency)}</strong> received</span><span><strong>{money(variance,currency)}</strong> {variance < 0 ? "shortfall" : variance > 0 ? "above expected" : "difference"}</span></div><form className="record-form" onSubmit={submit}><label>Salary month<input name="month" type="month" required /></label><label>Expected amount<input name="expected" type="number" min="0" step="0.01" required /></label><label>Received amount<input name="received" type="number" min="0" step="0.01" required /></label><label>Payment date<input name="date" type="date" /></label><label>Deductions<input name="deductions" type="number" min="0" step="0.01" defaultValue="0" /></label><label>Notes<input name="notes" placeholder="Optional note" /></label><button className="primary-button save-button"><Plus size={16} /> Add payment</button></form><RecordRows headers={["Month","Expected","Received","Difference","Paid on","Deductions","Notes"]} rows={records.map((r) => [r.id,r.month,money(r.expectedAmount,currency),money(r.receivedAmount,currency),money(r.receivedAmount-r.expectedAmount,currency),r.receivedDate || "Not set",money(r.deductions,currency),r.notes || ""]) } onDelete={onDelete} /></Panel>;
}
function LeaveSection({ records, annualLeaveDays, startDate, onAdd, onDelete }: { records: LeaveRecord[]; annualLeaveDays: number; startDate: string; onAdd: (r: LeaveRecord) => void; onDelete: (id: string) => void }) {
  const balance = calculateLeaveBalance({ ...emptyWorkLedgerData().profile, annualLeaveDays, startDate }, records);
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); onAdd({ id: makeId(), date: String(f.get("date")), type: String(f.get("type")) as LeaveRecord["type"], days: Number(f.get("days")), status: String(f.get("status")) as LeaveRecord["status"], notes: String(f.get("notes") || "") }); e.currentTarget.reset(); }
  return <Panel title="Leave tracker" description="Annual leave accrues through your employment year. Only approved annual leave is deducted."><div className="mini-stats"><span><strong>{balance.accrued.toFixed(2)}</strong> accrued</span><span><strong>{balance.used.toFixed(2)}</strong> approved annual leave used</span><span><strong>{balance.remaining.toFixed(2)}</strong> estimated balance</span></div><p className="panel-note">Leave cycle: {balance.cycleStart || "Set your employment start date"} to {balance.cycleEnd || "to calculate"} · Accrual is estimated proportionally and may differ from your employer’s policy.</p><form className="record-form" onSubmit={submit}><label>Date<input name="date" type="date" defaultValue={today()} required /></label><label>Leave type<select name="type"><option value="annual">Annual</option><option value="sick">Sick</option><option value="compassionate">Compassionate</option><option value="unpaid">Unpaid</option><option value="other">Other</option></select></label><label>Days<input name="days" type="number" min="0.5" step="0.5" defaultValue="1" required /></label><label>Status<select name="status"><option value="requested">Requested</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></label><label className="wide-field">Notes<input name="notes" placeholder="Optional note" /></label><button className="primary-button save-button"><Plus size={16} /> Add leave</button></form><RecordRows headers={["Date","Type","Days","Status","Notes"]} rows={records.map((r) => [r.id,r.date,r.type,r.days,r.status,r.notes || ""]) } onDelete={onDelete} /></Panel>;
}
function ExpenseSection({ records, currency, onAdd, onDelete }: { records: ExpenseRecord[]; currency: string; onAdd: (r: ExpenseRecord) => void; onDelete: (id: string) => void }) {
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); onAdd({ id: makeId(), date: String(f.get("date")), category: String(f.get("category")), amount: Number(f.get("amount")), description: String(f.get("description") || "") }); e.currentTarget.reset(); }
  return <Panel title="Work expenses" description="Record work-related spending and keep a running total."><form className="record-form" onSubmit={submit}><label>Date<input name="date" type="date" defaultValue={today()} required /></label><label>Category<select name="category"><option>Travel</option><option>Meals</option><option>Internet</option><option>Equipment</option><option>Training</option><option>Other</option></select></label><label>Amount<input name="amount" type="number" min="0.01" step="0.01" required /></label><label>Description<input name="description" placeholder="What was this for?" /></label><button className="primary-button save-button"><Plus size={16} /> Add expense</button></form><RecordRows headers={["Date","Category","Amount","Description"]} rows={records.map((r) => [r.id,r.date,r.category,money(r.amount,currency),r.description || ""]) } onDelete={onDelete} /></Panel>;
}

function OvertimeSection({ records, currency, onAdd, onDelete }: { records: OvertimeRecord[]; currency: string; onAdd: (r: OvertimeRecord) => void; onDelete: (id: string) => void }) {
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); onAdd({ id: makeId(), date: String(f.get("date")), hours: Number(f.get("hours")), rate: Number(f.get("rate") || 0), paid: f.get("paid") === "yes", notes: String(f.get("notes") || "") }); e.currentTarget.reset(); }
  const total = records.reduce((sum, r) => sum + r.hours, 0);
  const estimate = records.reduce((sum, r) => sum + r.hours * r.rate, 0);
  return <Panel title="Overtime" description="Track additional hours and any agreed hourly payment rate. Estimated pay is only a record, not a payroll calculation."><div className="mini-stats"><span><strong>{total}</strong> total hours</span><span><strong>{money(estimate,currency)}</strong> estimated value</span></div><form className="record-form" onSubmit={submit}><label>Date<input name="date" type="date" defaultValue={today()} required /></label><label>Hours<input name="hours" type="number" min="0.25" step="0.25" required /></label><label>Hourly rate<input name="rate" type="number" min="0" step="0.01" defaultValue="0" /></label><label>Payment status<select name="paid"><option value="no">Not paid / unknown</option><option value="yes">Paid</option></select></label><label className="wide-field">Notes<input name="notes" placeholder="Reason or approval details" /></label><button className="primary-button save-button"><Plus size={16} /> Add overtime</button></form><RecordRows headers={["Date","Hours","Rate","Estimated","Status","Notes"]} rows={records.map((r) => [r.id,r.date,r.hours,money(r.rate,currency),money(r.hours*r.rate,currency),r.paid ? "Paid" : "Unpaid / unknown",r.notes || ""]) } onDelete={onDelete} /></Panel>;
}
function BonusSection({ records, currency, onAdd, onDelete }: { records: BonusRecord[]; currency: string; onAdd: (r: BonusRecord) => void; onDelete: (id: string) => void }) {
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const f = new FormData(e.currentTarget); onAdd({ id: makeId(), date: String(f.get("date")), type: String(f.get("type")), amount: Number(f.get("amount")), status: String(f.get("status")) as BonusRecord["status"], notes: String(f.get("notes") || "") }); e.currentTarget.reset(); }
  return <Panel title="Bonuses" description="Separate confirmed payments from expected or conditional bonuses."><form className="record-form" onSubmit={submit}><label>Date / period<input name="date" type="date" defaultValue={today()} required /></label><label>Bonus type<input name="type" placeholder="Performance, annual…" required /></label><label>Amount<input name="amount" type="number" min="0" step="0.01" required /></label><label>Status<select name="status"><option value="expected">Expected / conditional</option><option value="received">Received</option><option value="not-earned">Not earned</option></select></label><label className="wide-field">Notes<input name="notes" placeholder="Conditions or payment details" /></label><button className="primary-button save-button"><Plus size={16} /> Add bonus</button></form><RecordRows headers={["Date","Type","Amount","Status","Notes"]} rows={records.map((r) => [r.id,r.date,r.type,money(r.amount,currency),r.status,r.notes || ""]) } onDelete={onDelete} /></Panel>;
}
function ReportsSection({ data, currency, onExport }: { data: WorkLedgerData; currency: string; onExport: () => void }) {
  const [period, setPeriod] = useState<"month" | "year">("month");
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const year = month.slice(0, 4);
  const inPeriod = (date: string) => period === "month" ? date.startsWith(month) : date.startsWith(year);
  const salary = data.salaries.filter((r) => period === "month" ? r.month === month : r.month.startsWith(year)).reduce((sum,r) => sum + r.receivedAmount,0);
  const expected = data.salaries.filter((r) => period === "month" ? r.month === month : r.month.startsWith(year)).reduce((sum,r) => sum + r.expectedAmount,0);
  const deductions = data.salaries.filter((r) => period === "month" ? r.month === month : r.month.startsWith(year)).reduce((sum,r) => sum + r.deductions,0);
  const bonus = data.bonuses.filter(r => r.status === "received" && inPeriod(r.date)).reduce((sum,r) => sum + r.amount,0);
  const expenses = data.expenses.filter(r => inPeriod(r.date)).reduce((sum,r) => sum + r.amount,0);
  const overtime = data.overtime.filter(r => inPeriod(r.date)).reduce((sum,r) => sum + r.hours,0);
  const hours = data.attendance.filter(r => inPeriod(r.date)).reduce((sum,r) => sum + calculateWorkedHours(r),0);
  const net = salary + bonus - expenses;
  return <Panel title="Reports & exports" description="Review a selected month or year. Totals use records currently saved or being edited in this session."><div className="report-controls"><label>Report period<select value={period} onChange={(e) => setPeriod(e.target.value as "month" | "year")}><option value="month">Monthly</option><option value="year">Yearly</option></select></label><label>{period === "month" ? "Month" : "Year"}<input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label></div><div className="report-grid"><Summary icon={Wallet} label="Salary received" value={money(salary,currency)} note={`Expected: ${money(expected,currency)}`} /><Summary icon={CircleDollarSign} label="Bonuses received" value={money(bonus,currency)} note="Only marked received" /><Summary icon={Wallet} label="Expenses" value={money(expenses,currency)} note="Recorded work expenses" /><Summary icon={CircleDollarSign} label="Net recorded inflow" value={money(net,currency)} note="Salary + bonus − expenses" /><Summary icon={CalendarDays} label="Working hours" value={hours.toFixed(2)} note="Net attendance hours" /><Summary icon={CalendarDays} label="Overtime" value={`${overtime} hours`} note="Recorded overtime" /></div><p className="panel-note">Recorded salary deductions for this period: {money(deductions,currency)}. Net recorded inflow does not include taxes or unrecorded payments and is not a payslip calculation.</p><button className="primary-button save-button" onClick={onExport}><ArrowDownToLine size={16} /> Download detailed CSV report</button><p className="panel-note">CSV includes salary differences, attendance net hours, leave, expenses, overtime estimates and bonuses. It reflects unsaved changes too.</p></Panel>;
}

function DocumentsSection({ documents, busy, onUpload, onDelete }: { documents: WorkDocument[]; busy: boolean; onUpload: (file?: File) => void; onDelete: (id: string) => void }) {
  return <Panel title="Private document vault" description="Files are stored in the WorkLedger folder inside your own Google Drive. Maximum upload size: 15 MB per file."><div className="document-upload"><label className="primary-button upload-label"><Plus size={16} /> {busy ? "Working…" : "Choose a document"}<input type="file" disabled={busy} onChange={(e) => { onUpload(e.target.files?.[0]); e.currentTarget.value = ""; }} /></label><span>PDF, images, letters and other work files</span></div><div className="document-list">{documents.length ? documents.map((doc) => <div className="document-row" key={doc.id}><span className="document-icon"><FileText size={18} /></span><div className="document-info"><strong>{doc.name}</strong><small>{doc.mimeType} · {doc.size ? `${(Number(doc.size)/1024/1024).toFixed(2)} MB` : "File"}{doc.modifiedTime ? ` · ${new Date(doc.modifiedTime).toLocaleDateString()}` : ""}</small></div>{doc.webViewLink && <a className="text-button" href={doc.webViewLink} target="_blank" rel="noreferrer">Open</a>}<button className="delete-button" onClick={() => onDelete(doc.id)} disabled={busy} aria-label={`Delete ${doc.name}`}><Trash2 size={15} /></button></div>) : <p className="empty-row">No documents uploaded yet.</p>}</div></Panel>;
}
