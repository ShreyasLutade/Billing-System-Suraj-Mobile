/**
 * Films rendered ahead of time. A file holds its frames as WebP: how many, their sizes, then the images.
 * Reads the frames as they come in; `got` also hears how long the rest will take (ms).
 */
export async function readFrames(url: string, got: (frames: Blob[], left: number) => void) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(String(response.status));
  const reader = response.body.getReader();
  const frames: Blob[] = [];
  let data = new Uint8Array(0);
  let sizes: number[] | null = null;
  let filled = 0;
  let from = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!sizes) {
      const head = new Uint8Array(filled + value.length);
      head.set(data);
      head.set(value, filled);
      data = head;
      filled = head.length;
      const view = new DataView(head.buffer);
      const count = filled >= 4 ? view.getUint32(0, true) : 0;
      from = 4 + count * 4;
      if (!count || filled < from) continue;
      sizes = Array.from({ length: count }, (_, i) => view.getUint32(4 + i * 4, true));
      data = new Uint8Array(sizes.reduce((sum, size) => sum + size, from));
      data.set(head);
    } else {
      data.set(value, filled);
      filled += value.length;
    }
    while (frames.length < sizes.length && from + sizes[frames.length] <= filled) {
      const size = sizes[frames.length];
      frames.push(new Blob([data.slice(from, from + size)], { type: "image/webp" }));
      from += size;
    }
    got(frames, ((data.length - filled) * performance.now()) / filled);
  }
  if (!sizes || frames.length < sizes.length) throw new Error("Film cut short");
  got(frames, 0);
  return frames;
}

export const slowNetwork = () => {
  const link = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return Boolean(link?.saveData) || /2g/.test(link?.effectiveType ?? "");
};
