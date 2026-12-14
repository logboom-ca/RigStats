import { ALLOWED_PHOTO_PDF_MIME_TYPES, MAX_PHOTO_PDF_BYTES } from '../types';

export const MAX_RECEIPT_FILE_BYTES = MAX_PHOTO_PDF_BYTES; // 15 MB
const MAX_IMAGE_WIDTH = 1600;
const JPEG_QUALITY = 0.84;

export interface PreparedReceiptFile {
  file: File;
  mimeType: string;
  fileName: string;
  isPdf: boolean;
  previewUrl: string | null;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

async function compressImageToCanvas(file: File): Promise<File> {
  try {
    const img = await loadImageFromFile(file);
    const needsResize = img.naturalWidth > MAX_IMAGE_WIDTH;
    const isJpeg = file.type === 'image/jpeg' || file.type === 'image/jpg';
    const isLarge = file.size > 1.2 * 1024 * 1024;

    if (!needsResize && !isLarge && isJpeg) {
      return file;
    }

    const scale = needsResize ? MAX_IMAGE_WIDTH / img.naturalWidth : 1;
    const targetWidth = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY)
    );
    if (!blob) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'receipt';
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    // If browser cannot decode HEIC onto canvas, pass original file through
    return file;
  }
}

export async function prepareReceiptFile(rawFile: File): Promise<PreparedReceiptFile> {
  if (!rawFile || rawFile.size === 0) {
    throw new Error('Selected file is empty.');
  }
  if (rawFile.size > MAX_RECEIPT_FILE_BYTES) {
    throw new Error('File is larger than the 15 MB limit. Please choose a smaller photo or PDF.');
  }

  const rawType = (rawFile.type || '').toLowerCase();
  const lowerName = (rawFile.name || '').toLowerCase();
  const isPdf = rawType === 'application/pdf' || (!rawType && lowerName.endsWith('.pdf'));
  const isAllowedImage =
    (ALLOWED_PHOTO_PDF_MIME_TYPES.has(rawType) && rawType !== 'application/pdf') ||
    (!rawType && /\.(jpe?g|png|webp|heic|heif)$/i.test(lowerName));

  if (!isPdf && !isAllowedImage) {
    throw new Error('Unsupported file type. Select a photo (JPG, PNG, WebP, HEIC) or PDF.');
  }

  if (isPdf) {
    const normalizedPdf =
      rawFile.type === 'application/pdf'
        ? rawFile
        : new File([rawFile], rawFile.name, { type: 'application/pdf' });
    return {
      file: normalizedPdf,
      mimeType: 'application/pdf',
      fileName: normalizedPdf.name,
      isPdf: true,
      previewUrl: null,
    };
  }

  const compressed = await compressImageToCanvas(rawFile);
  if (compressed.size > MAX_RECEIPT_FILE_BYTES) {
    throw new Error('Compressed image still exceeds 15 MB. Please select a smaller photo.');
  }

  const previewUrl = URL.createObjectURL(compressed);
  return {
    file: compressed,
    mimeType: compressed.type || 'image/jpeg',
    fileName: compressed.name,
    isPdf: false,
    previewUrl,
  };
}
