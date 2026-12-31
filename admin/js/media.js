/**
 * ابزار پردازش، تغییر اندازه و فشرده‌سازی خودکار تصاویر در مرورگر
 * قبل از انتشار به پوشه‌ی assets/uploads/ در مخزن گیت‌هاب
 */

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('فایل انتخاب‌شده تصویر معتبر نیست.'));
    img.src = src;
  });
}

function supportsWebpExport() {
  try {
    const canvas = document.createElement('canvas');
    return canvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}

export async function processImageUpload(file, { prefix = 'img', maxDim = 1600, keepTransparency = false } = {}) {
  if (!file) throw new Error('فایلی انتخاب نشده است.');
  if (!file.type.startsWith('image/')) {
    throw new Error('لطفاً فقط فایل تصویری (PNG، JPG، WebP یا SVG) انتخاب کنید.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('حجم تصویر نباید بیشتر از ۱۵ مگابایت باشد.');
  }

  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);

  // حفظ فایل SVG بدون تغییر پیکسلی
  if (file.type === 'image/svg+xml') {
    const dataUrl = await readFileAsDataUrl(file);
    const base64 = dataUrl.split(',')[1];
    return {
      path: `assets/uploads/${prefix}-${stamp}-${rand}.svg`,
      dataUrl,
      base64,
      sizeBytes: file.size,
    };
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  let mime = 'image/jpeg';
  let ext = 'jpg';
  let quality = 0.84;

  if (supportsWebpExport()) {
    mime = 'image/webp';
    ext = 'webp';
    quality = keepTransparency ? 0.9 : 0.84;
  } else if (keepTransparency && file.type === 'image/png') {
    mime = 'image/png';
    ext = 'png';
  }

  const dataUrl = mime === 'image/png' ? canvas.toDataURL(mime) : canvas.toDataURL(mime, quality);
  const base64 = dataUrl.split(',')[1];
  const approxBytes = Math.round((base64.length * 3) / 4);

  return {
    path: `assets/uploads/${prefix}-${stamp}-${rand}.${ext}`,
    dataUrl,
    base64,
    sizeBytes: approxBytes,
    width,
    height,
  };
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * استخراج فهرست تصاویر آپلودشده‌ای که واقعاً در محتوای نهایی استفاده شده‌اند
 * تا فایل‌های اضافه و بلااستفاده روی مخزن کامیت نشوند.
 */
export function collectReferencedPendingFiles(content, pendingUploads) {
  if (!pendingUploads || typeof pendingUploads !== 'object') return [];
  const serialized = JSON.stringify(content || {});
  const list = [];
  for (const [path, entry] of Object.entries(pendingUploads)) {
    if (entry && entry.base64 && serialized.includes(path)) {
      list.push({ path, base64: entry.base64 });
    }
  }
  return list;
}
