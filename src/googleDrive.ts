import { emptyWorkLedgerData, type WorkLedgerData } from "./types";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const FILE_NAME = "workledger-data.json";
const FOLDER_NAME = "WorkLedger";

type DriveFile = { id: string; name: string; mimeType?: string };

async function driveRequest<T>(accessToken: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${DRIVE_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
  });
  if (!response.ok) {
    if (response.status === 401) throw new Error("Your Google session has expired. Sign in again to continue.");
    if (response.status === 403) throw new Error("Google Drive access was denied. Check the app's Google Drive permissions.");
    throw new Error(`Google Drive request failed (${response.status}). Please try again.`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function findFile(accessToken: string, name: string, mimeType?: string, parentId?: string): Promise<DriveFile | null> {
  const conditions = [`name = '${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`, "trashed = false"];
  if (mimeType) conditions.push(`mimeType = '${mimeType}'`);
  if (parentId) conditions.push(`'${parentId}' in parents`);
  const query = encodeURIComponent(conditions.join(" and "));
  const result = await driveRequest<{ files: DriveFile[] }>(accessToken, `/files?q=${query}&fields=files(id,name,mimeType)&pageSize=10`);
  return result.files[0] ?? null;
}

async function getOrCreateFolder(accessToken: string): Promise<string> {
  const existing = await findFile(accessToken, FOLDER_NAME, "application/vnd.google-apps.folder");
  if (existing) return existing.id;
  const created = await driveRequest<DriveFile>(accessToken, "/files", {
    method: "POST",
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
  });
  return created.id;
}

export function validateWorkLedgerBackup(value: unknown): WorkLedgerData {
  const invalid = () => new Error("This WorkLedger backup contains invalid or incomplete data. Your current records have been left untouched.");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const saved = value as Partial<WorkLedgerData>;
  if (saved.schemaVersion !== undefined && saved.schemaVersion !== 1) {
    throw new Error("This WorkLedger backup uses a newer or unsupported format. It has been left untouched to prevent data loss.");
  }
  const isObject = (item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item));
  const isText = (item: unknown) => typeof item === "string";
  const isNumber = (item: unknown) => typeof item === "number" && Number.isFinite(item);
  const hasId = (item: unknown): item is Record<string, unknown> => isObject(item) && isText(item.id) && item.id.length > 0;
  if (!isObject(saved.profile) || !Array.isArray(saved.attendance) || !Array.isArray(saved.salaries) ||
      !Array.isArray(saved.leaves) || !Array.isArray(saved.expenses) ||
      (saved.overtime !== undefined && !Array.isArray(saved.overtime)) ||
      (saved.bonuses !== undefined && !Array.isArray(saved.bonuses))) throw invalid();

  const defaults = emptyWorkLedgerData().profile;
  const profile = { ...defaults, ...saved.profile };
  if (!isText(profile.employer) || !isText(profile.position) || !isText(profile.startDate) ||
      !isText(profile.currency) || !isNumber(profile.monthlySalary) || !isNumber(profile.weeklyHours) ||
      !isNumber(profile.dailyHours) || !isNumber(profile.probationMonths) || !isNumber(profile.annualLeaveDays) ||
      !isNumber(profile.annualBonusMaximum) || [profile.monthlySalary, profile.weeklyHours, profile.dailyHours, profile.probationMonths, profile.annualLeaveDays, profile.annualBonusMaximum].some((n) => n < 0) || !Array.isArray(profile.workDays) || !profile.workDays.every(isText)) throw invalid();

  const attendance = saved.attendance;
  const salaries = saved.salaries;
  const leaves = saved.leaves;
  const expenses = saved.expenses;
  const overtime = saved.overtime ?? [];
  const bonuses = saved.bonuses ?? [];
  if (!attendance.every((r) => hasId(r) && isText(r.date) && isText(r.startTime) && isText(r.endTime) && isNumber(r.breakMinutes) && r.breakMinutes >= 0 && isText(r.notes)) ||
      !salaries.every((r) => hasId(r) && isText(r.month) && isNumber(r.expectedAmount) && isNumber(r.receivedAmount) && isText(r.receivedDate) && isNumber(r.deductions) && r.expectedAmount >= 0 && r.receivedAmount >= 0 && r.deductions >= 0 && isText(r.notes)) ||
      !leaves.every((r) => hasId(r) && isText(r.date) && ["annual","sick","compassionate","unpaid","other"].includes(String(r.type)) && isNumber(r.days) && r.days > 0 && ["requested","approved","rejected"].includes(String(r.status)) && isText(r.notes)) ||
      !expenses.every((r) => hasId(r) && isText(r.date) && isText(r.category) && isNumber(r.amount) && r.amount >= 0 && isText(r.description)) ||
      !overtime.every((r) => hasId(r) && isText(r.date) && isNumber(r.hours) && isNumber(r.rate) && r.hours > 0 && r.rate >= 0 && typeof r.paid === "boolean" && isText(r.notes)) ||
      !bonuses.every((r) => hasId(r) && isText(r.date) && isText(r.type) && isNumber(r.amount) && r.amount >= 0 && ["expected","received","not-earned"].includes(String(r.status)) && isText(r.notes))) throw invalid();

  return { ...emptyWorkLedgerData(), ...saved, schemaVersion: 1, profile, attendance, salaries, leaves, expenses, overtime, bonuses };
}

export async function loadFromGoogleDrive(accessToken: string): Promise<WorkLedgerData | null> {
  const folderId = await getOrCreateFolder(accessToken);
  const file = await findFile(accessToken, FILE_NAME, "application/json", folderId);
  if (!file) return null;
  const response = await fetch(`${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) {
    if (response.status === 401) throw new Error("Your Google session has expired. Sign in again to continue.");
    throw new Error("Could not load your WorkLedger data from Google Drive. Your saved file has not been changed.");
  }
  let parsed: unknown;
  try { parsed = await response.json(); }
  catch { throw new Error("The saved WorkLedger file could not be read. It has not been overwritten."); }
  return validateWorkLedgerBackup(parsed);
}

export async function saveToGoogleDrive(accessToken: string, data: WorkLedgerData): Promise<void> {
  const folderId = await getOrCreateFolder(accessToken);
  const existing = await findFile(accessToken, FILE_NAME, "application/json", folderId);
  const content = JSON.stringify({ ...data, updatedAt: new Date().toISOString() });

  if (existing) {
    const response = await fetch(`${UPLOAD_API}/files/${encodeURIComponent(existing.id)}?uploadType=media`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: content,
    });
    if (!response.ok) {
      if (response.status === 401) throw new Error("Your Google session has expired. Sign in again before saving.");
      throw new Error("Could not update your WorkLedger backup in Google Drive. Your previous copy is still there.");
    }
    return;
  }

  const metadata = { name: FILE_NAME, mimeType: "application/json", parents: [folderId] };
  const boundary = "workledger_upload_boundary";
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
  const response = await fetch(`${UPLOAD_API}/files?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!response.ok) {
    if (response.status === 401) throw new Error("Your Google session has expired. Sign in again before saving.");
    throw new Error("Could not create your WorkLedger file in Google Drive. Please try again.");
  }
}
