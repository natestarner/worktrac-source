// Makes any photo a browser can open into what the server takes (CoverImages.java): a JPEG no longer than 3000
// pixels on a side and small enough to send from a phone. The browser turns it upright as it draws it.
const LONGEST = 3000;
const LEAST = { width: 1200, height: 800 };
const BYTES_MAX = 3.5 * 1024 * 1024;

export class CoverPhotoError extends Error {}

export async function coverFromFile(file) {
  const picked = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = picked;
    await image.decode().catch((cause) => {
      throw new CoverPhotoError('We couldn’t open that photo. Try another one.', { cause });
    });
    const scale = Math.min(1, LONGEST / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.round(image.naturalWidth * scale);
    const height = Math.round(image.naturalHeight * scale);
    if (width < LEAST.width || height < LEAST.height) {
      throw new CoverPhotoError(`That photo is too small. Choose one at least ${LEAST.width} by ${LEAST.height} pixels.`);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff'; // under a see-through picture, which a JPEG would turn black
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    for (const quality of [0.9, 0.8, 0.65, 0.5]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= BYTES_MAX) return { blob, width, height };
    }
    throw new CoverPhotoError('We couldn’t use that photo. Try another one.');
  } finally {
    URL.revokeObjectURL(picked);
  }
}
