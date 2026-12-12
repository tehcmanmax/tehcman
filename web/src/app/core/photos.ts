/** Gallery photo metadata, stored as a CMS item of kind `photo`. */
export interface Photo {
  place: string;
  place_de?: string;
  date: string;
  caption: string;
  caption_de?: string;
  /** Pixel size of the full image, so the layout reserves space before it loads. */
  w: number;
  h: number;
  /** Upload time. Part of the image URL, so a replaced photo is never served stale. */
  v: number;
}

export const photoUrl = (id: string, p: Pick<Photo, 'v'>, thumb = false) =>
  `/api/photos/${encodeURIComponent(id)}?${thumb ? 's=t&' : ''}v=${p.v}`;

export const FULL_EDGE = 2000;
export const THUMB_EDGE = 720;

/**
 * Downscales an image in the browser (honours EXIF rotation) and re-encodes it as WebP,
 * falling back to JPEG where the browser cannot encode WebP. Also strips EXIF/GPS metadata.
 */
export async function shrinkImage(file: Blob, maxEdge: number, quality: number, maxBytes: number): Promise<{ blob: Blob; w: number; h: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    let scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    let q = quality;
    for (let attempt = 0; attempt < 6; attempt++) {
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, w, h);
      let blob = await encode(canvas, 'image/webp', q);
      if (!blob || blob.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', q);
      if (!blob) throw new Error('Could not encode the image.');
      if (blob.size <= maxBytes) return { blob, w, h };
      // Too big: trade a little quality first, then resolution.
      if (q > 0.62) q -= 0.08;
      else scale *= 0.82;
    }
    throw new Error('Image is too large even after resizing.');
  } finally {
    bitmap.close();
  }
}

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
