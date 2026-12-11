const MAX_BASE64_LENGTH = 480_000; // ~350 KB binary JPEG

function encodeScaledCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDim: number,
  quality: number
): string {
  let width = srcWidth || maxDim;
  let height = srcHeight || maxDim;

  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.max(1, Math.round((height * maxDim) / width));
      width = maxDim;
    } else {
      width = Math.max(1, Math.round((width * maxDim) / height));
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context tidak tersedia.');
  }
  ctx.drawImage(source, 0, 0, width, height);
  let output = canvas.toDataURL('image/jpeg', quality);

  // If still too heavy for mobile upload / local cache, step down once more
  if (output.length > MAX_BASE64_LENGTH) {
    const smallerDim = Math.min(maxDim, 720);
    if (width > smallerDim || height > smallerDim) {
      if (width >= height) {
        height = Math.max(1, Math.round((height * smallerDim) / width));
        width = smallerDim;
      } else {
        width = Math.max(1, Math.round((width * smallerDim) / height));
        height = smallerDim;
      }
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(source, 0, 0, width, height);
    }
    output = canvas.toDataURL('image/jpeg', Math.min(quality, 0.52));
  }

  return output;
}

export async function compressImageFile(
  file: File,
  maxDim = 960,
  quality = 0.68
): Promise<string> {
  // Prefer createImageBitmap when supported (handles EXIF orientation & large mobile camera images cleanly)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return encodeScaledCanvas(bitmap, bitmap.width, bitmap.height, maxDim, quality);
      } finally {
        bitmap.close?.();
      }
    } catch {
      // Fallback to FileReader + HTMLImageElement
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result;
      if (typeof dataUrl !== 'string') {
        reject(new Error('Format foto tidak valid.'));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        try {
          resolve(encodeScaledCanvas(img, img.width, img.height, maxDim, quality));
        } catch {
          resolve(dataUrl);
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
