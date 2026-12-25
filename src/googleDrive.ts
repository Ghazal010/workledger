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
  if (!value || typeof value !== "object") throw new Error("The saved WorkLedger file is not valid. Your original Drive file has been left untouched.");
  const saved = value as Partial<WorkLedgerData>;
  if (saved.schemaVersion !== undefined && saved.schemaVersion !== 1) {
    throw new Error("This WorkLedger backup uses a newer or unsupported format. It has been left untouched to prevent data loss.");
  }
  const requiredLists = [saved.attendance, saved.salaries, saved.leaves, saved.expenses];
  if (!saved.profile || typeof saved.profile !== "object" || requiredLists.some((list) => !Array.isArray(list))) {
    throw new Error("The saved WorkLedger file has an unrecognised format. It has not been overwritten.");
  }
  const optionalLists = [saved.overtime, saved.bonuses];
  if (optionalLists.some((list) => list !== undefined && !Array.isArray(list))) {
    throw new Error("The saved WorkLedger file contains an invalid record list. It has not been overwritten.");
  }
  const allRecords = [...saved.attendance, ...saved.salaries, ...saved.leaves, ...saved.expenses,
    ...(saved.overtime ?? []), ...(saved.bonuses ?? [])];
  if (allRecords.some((record) => !record || typeof record !== "object" || typeof record.id !== "string" || !record.id)) {
    throw new Error("The saved WorkLedger file contains an invalid record. It has not been overwritten.");
  }
  return {
    ...emptyWorkLedgerData(),
    ...saved,
    schemaVersion: 1,
    profile: { ...emptyWorkLedgerData().profile, ...saved.profile },
    attendance: saved.attendance!,
    salaries: saved.salaries!,
    leaves: saved.leaves!,
    expenses: saved.expenses!,
    overtime: saved.overtime ?? [],
    bonuses: saved.bonuses ?? [],
  };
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
