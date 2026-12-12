// Uploads any file (a PDF, a spreadsheet, a photo) through the app's storage endpoint and returns what to record about it.
// uploadPhoto in this folder is for pictures only: it shrinks them to a small JPEG first. This one sends the file as it is.
export type UploadedFile = { objectPath: string; filename: string; mime: string; size: number };

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export async function uploadFile(file: File): Promise<UploadedFile> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("That file is over 25 MB.");
  const mime = file.type || "application/octet-stream";
  const res = await fetch("/api/storage/uploads/request-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, size: file.size, contentType: mime }),
  });
  if (!res.ok) throw new Error("Could not get an upload link");
  const data = await res.json();
  const put = await fetch(data.uploadURL, { method: "PUT", body: file, headers: { "Content-Type": mime } });
  if (!put.ok) throw new Error("The file did not upload");
  return { objectPath: String(data.objectPath), filename: file.name, mime, size: file.size };
}

/** The address to open a stored file at. */
export const storedFileUrl = (objectPath: string) => "/api/storage" + objectPath;
