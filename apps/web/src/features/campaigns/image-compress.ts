export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_SIDE = 1280;

/** Цільові розміри: довша сторона не більша за maxSide, пропорції збережені, збільшення немає, сторона ≥ 1. */
export function fitSize(w: number, h: number, maxSide: number): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (longest <= maxSide) return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
  const k = maxSide / longest;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Не вдалося стиснути зображення'))), 'image/jpeg', quality);
  });
}

/** Стискає фото в JPEG ≤ 1280 px (якість 0.82; за потреби нижча, поки не вміститься в 2 МБ). */
export async function compressImage(file: File, maxSide = MAX_SIDE): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Оберіть файл зображення');
  const bitmap = await createImageBitmap(file);
  try {
    const { w, h } = fitSize(bitmap.width, bitmap.height, maxSide);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Браузер не підтримує обробку зображень');
    ctx.fillStyle = '#fff'; // прозорість PNG → білий фон, бо JPEG без альфа-каналу
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    for (const q of [0.82, 0.7, 0.55]) {
      const blob = await toBlob(canvas, q);
      if (blob.size <= MAX_PHOTO_BYTES) return blob;
    }
    throw new Error('Фото завелике навіть після стискання: оберіть менше');
  } finally {
    bitmap.close();
  }
}
