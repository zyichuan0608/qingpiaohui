export interface LocalOcrResult {
  ok: boolean;
  text: string;
  error?: string;
}

export async function isLocalOcrAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return false;
  }
  try {
    const res = await fetch('./__health', { method: 'GET' });
    if (!res.ok) return false;
    const json = (await res.json()) as { ok?: boolean; ocr?: boolean };
    return Boolean(json.ok && json.ocr);
  } catch {
    return false;
  }
}

export async function recognizeImageLocally(
  imageBytes: Uint8Array,
  mimeType = 'image/png',
): Promise<LocalOcrResult> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return { ok: false, text: '', error: 'non-browser' };
  }
  try {
    const res = await fetch('./__ocr', {
      method: 'POST',
      headers: { 'Content-Type': mimeType },
      body: Uint8Array.from(imageBytes),
    });
    if (!res.ok) {
      return { ok: false, text: '', error: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as { ok?: boolean; text?: string; error?: string };
    if (!data.ok) {
      return { ok: false, text: '', error: data.error ?? 'OCR failed' };
    }
    return { ok: true, text: data.text ?? '' };
  } catch (err) {
    return {
      ok: false,
      text: '',
      error: err instanceof Error ? err.message : 'local ocr unavailable',
    };
  }
}

export async function convertImageBytesToPng(
  imageBytes: Uint8Array,
  mimeType: string,
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return null;
  }
  try {
    const blob = new Blob([Uint8Array.from(imageBytes)], { type: mimeType });
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    );
    if (!outBlob) return null;
    return new Uint8Array(await outBlob.arrayBuffer());
  } catch {
    return null;
  }
}
