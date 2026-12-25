import type { WorkLedgerData } from "./types";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const FILE_NAME = "workledger-data.json";
const FOLDER_NAME = "WorkLedger";

type DriveFile = {
  id: string;
  name: string;
  mimeType?: string;
};

async function driveRequest<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${DRIVE_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Google Drive request failed (${response.status}): ${detail}`);
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function findFile(
  accessToken: string,
  name: string,
  mimeType?: string,
  parentId?: string,
): Promise<DriveFile | null> {
  const conditions = [
    `name = '${name.replace(/'/g, "\\'")}'`,
    "trashed = false",
  ];
  if (mimeType) conditions.push(`mimeType = '${mimeType}'`);
  if (parentId) conditions.push(`'${parentId}' in parents`);

  const query = encodeURIComponent(conditions.join(" and "));
  const result = await driveRequest<{ files: DriveFile[] }>(
    accessToken,
    `/files?q=${query}&fields=files(id,name,mimeType)&pageSize=10`,
  );
  return result.files[0] ?? null;
}

async function getOrCreateFolder(accessToken: string): Promise<string> {
  const existing = await findFile(
    accessToken,
    FOLDER_NAME,
    "application/vnd.google-apps.folder",
  );
  if (existing) return existing.id;

  const created = await driveRequest<DriveFile>(accessToken, "/files", {
    method: "POST",
    body: JSON.stringify({
      name: FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  return created.id;
}

export async function loadFromGoogleDrive(
  accessToken: string,
): Promise<WorkLedgerData | null> {
  const folderId = await getOrCreateFolder(accessToken);
  const file = await findFile(
    accessToken,
    FILE_NAME,
    "application/json",
    folderId,
  );
  if (!file) return null;

  const response = await fetch(`${DRIVE_API}/files/${file.id}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error("Could not load your WorkLedger data from Google Drive.");
  return response.json() as Promise<WorkLedgerData>;
}

export async function saveToGoogleDrive(
  accessToken: string,
  data: WorkLedgerData,
): Promise<void> {
  const folderId = await getOrCreateFolder(accessToken);
  const existing = await findFile(
    accessToken,
    FILE_NAME,
    "application/json",
    folderId,
  );
  const content = JSON.stringify({ ...data, updatedAt: new Date().toISOString() });

  if (existing) {
    await driveRequest(accessToken, `/files/${existing.id}`, {
      method: "PATCH",
      body: JSON.stringify({}),
    });
    const response = await fetch(
      `${DRIVE_API}/files/${existing.id}?uploadType=media`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: content,
      },
    );
    if (!response.ok) throw new Error("Could not update your WorkLedger backup in Google Drive.");
    return;
  }

  const metadata = {
    name: FILE_NAME,
    mimeType: "application/json",
    parents: [folderId],
  };
  const boundary = "workledger_upload_boundary";
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n` +
    `--${boundary}--`;

  const response = await fetch(
    `${DRIVE_API}/files?uploadType=multipart&fields=id`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!response.ok) throw new Error("Could not create your WorkLedger file in Google Drive.");
}
