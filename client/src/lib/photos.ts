import { getAuthToken } from "./api";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

export const MAX_PHOTOS = 8;
/** Photos of a phone for the customer website. */
export const MAX_SITE_PHOTOS = 4;
/** Phone photos are shrunk to this longest side before upload (server makes 1600). */
const UPLOAD_SIDE = 2000;

/** One photo in a picker: uploading, uploaded (has id), or failed. */
export type PhotoDraft = {
  key: string;
  /** Server id once uploaded (or an existing photo when editing). */
  id?: string;
  status: "uploading" | "done" | "error";
  /** 0–1 while uploading. */
  progress?: number;
  /** Local preview (object URL) for a new photo. */
  previewUrl?: string;
  /** Kept so a failed upload can be retried. */
  file?: Blob;
  error?: string;
};

export function draftsFromIds(ids?: string[] | null): PhotoDraft[] {
  return (ids ?? []).map((id) => ({ key: id, id, status: "done" }));
}

export function photoIdsOf(drafts: PhotoDraft[]) {
  return drafts.filter((d) => d.status === "done" && d.id).map((d) => d.id!);
}

export function photosBusy(drafts: PhotoDraft[]) {
  return drafts.some((d) => d.status === "uploading");
}

export function photosFailed(drafts: PhotoDraft[]) {
  return drafts.some((d) => d.status === "error");
}

/**
 * Shrink a photo on the phone before it is sent (a 4 MB camera photo becomes
 * ~400 KB), so uploads are quick on mobile data. Falls back to the original
 * file when the browser can't decode it; the server still checks it.
 */
export async function compressForUpload(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, UPLOAD_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86),
    );
    return blob && blob.size > 0 && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

/** Upload one photo with progress. Resolves to the new photo id. */
export function uploadPhoto(
  blob: Blob,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/photos`);
    const token = getAuthToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = 120_000;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () => {
      let body: { data?: { id?: string }; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText || "{}");
      } catch {
        // not JSON
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.data?.id) resolve(body.data.id);
      else reject(new Error(body.error || "Upload failed"));
    };
    xhr.onerror = () => reject(new Error("No internet. Tap to retry."));
    xhr.ontimeout = () => reject(new Error("Upload timed out. Tap to retry."));
    const form = new FormData();
    form.append("photo", blob, "photo.jpg");
    xhr.send(form);
  });
}

/** Remove a just-uploaded photo that won't be saved (server ignores saved ones). */
export function discardPhoto(id: string) {
  const token = getAuthToken();
  void fetch(`${API_BASE}/photos/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).catch(() => undefined);
}

/** AVIF is what the server keeps; older browsers get WebP. */
let avif: Promise<boolean> | undefined;
function showsAvif() {
  avif ??= new Promise((resolve) => {
    const test = new Image();
    test.onload = () => resolve(test.width > 0);
    test.onerror = () => resolve(false);
    test.src = "data:image/avif;base64,AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAAA5waXRtAAAAAAABAAAAImlsb2MAAAAAREAAAQABAAAAAAD6AAEAAAAAAAAAFgAAACNpaW5mAAAAAAABAAAAFWluZmUCAAAAAAEAAGF2MDEAAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAebWRhdBIACgc4ADYQENBpMgkcgCmmmkQAAFg=";
  });
  return avif;
}

// Photos need the login token, so <img> gets them as object URLs (cached).
const urlCache = new Map<string, Promise<string>>();

export function photoObjectUrl(id: string, size: "thumb" | "full"): Promise<string> {
  const key = `${id}:${size}`;
  const cached = urlCache.get(key);
  if (cached) return cached;
  const token = getAuthToken();
  const promise = showsAvif().then((ok) =>
    fetch(`${API_BASE}/photos/${encodeURIComponent(id)}${size === "thumb" ? "?size=thumb" : ""}`, {
      headers: {
        Accept: ok ? "image/avif,image/webp,*/*" : "image/webp,*/*",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }),
  ).then(async (response) => {
    if (!response.ok) throw new Error(response.status === 404 ? "Photo not found" : "Could not load photo");
    return URL.createObjectURL(await response.blob());
  });
  urlCache.set(key, promise);
  // A failed load can be tried again next time.
  promise.catch(() => urlCache.delete(key));
  return promise;
}
