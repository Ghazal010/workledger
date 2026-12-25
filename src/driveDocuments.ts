const DRIVE_API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_NAME = "WorkLedger";

export type WorkDocument = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string };

function driveError(response: Response, fallback: string): Error {
  if (response.status === 401) return new Error("Your Google session has expired. Sign in again to continue.");
  if (response.status === 403) return new Error("Google Drive denied this request. Check that the Drive API and drive.file permission are enabled.");
  if (response.status === 404) return new Error("The requested file or WorkLedger folder could not be found in this Google account.");
  return new Error(fallback);
}

async function getFolderId(token: string): Promise<string> {
  const q = encodeURIComponent(`name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const search = await fetch(`${DRIVE_API}/files?q=${q}&fields=files(id)&pageSize=1`, { headers: { Authorization: `Bearer ${token}` } });
  if (!search.ok) throw driveError(search, "Could not access your WorkLedger folder.");
  const result = await search.json() as { files: { id: string }[] };
  if (result.files[0]) return result.files[0].id;
  const create = await fetch(`${DRIVE_API}/files`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!create.ok) throw driveError(create, "Could not create your WorkLedger folder.");
  return ((await create.json()) as { id: string }).id;
}

export async function listWorkDocuments(token: string): Promise<WorkDocument[]> {
  const folder = await getFolderId(token);
  const q = encodeURIComponent(`'${folder}' in parents and trashed = false and name != 'workledger-data.json'`);
  const response = await fetch(`${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)&orderBy=modifiedTime desc&pageSize=100`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw driveError(response, "Could not load your documents from Google Drive.");
  const result = await response.json() as { files?: WorkDocument[] };
  return result.files ?? [];
}

export async function uploadWorkDocument(token: string, file: File): Promise<void> {
  const folder = await getFolderId(token);
  if (file.size > 15 * 1024 * 1024) throw new Error("Please choose a document smaller than 15 MB.");
  const metadata = { name: file.name, mimeType: file.type || "application/octet-stream", parents: [folder] };
  const boundary = `workledger_${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
  const fileBytes = await file.arrayBuffer();
  const encoder = new TextEncoder();
  const prefix = encoder.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${metadata.mimeType}\r\n\r\n`);
  const suffix = encoder.encode(`\r\n--${boundary}--`);
  const body = new Blob([prefix, fileBytes, suffix]);
  const response = await fetch(`${UPLOAD_API}/files?uploadType=multipart&fields=id`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` }, body,
  });
  if (!response.ok) throw driveError(response, "The document could not be uploaded. Check its size and try again.");
}

export async function deleteWorkDocument(token: string, id: string): Promise<void> {
  const response = await fetch(`${DRIVE_API}/files/${encodeURIComponent(id)}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok && response.status !== 204) throw driveError(response, "Could not delete this document from your Google Drive.");
}
