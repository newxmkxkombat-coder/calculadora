/**
 * Achica una foto antes de guardarla: lado más largo de 1600 px y calidad JPG 80%.
 * Se sigue leyendo bien (un documento se ve claro), pero pesa unas 10 veces menos.
 * Así no se llena la memoria de la app (unos 5 MB en total) y la copia en la nube sube rápido.
 * Si el celular no puede achicarla, se guarda la foto original como antes.
 */
const MAX_SIDE = 1600;
const QUALITY = 0.8;

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export const compressImage = async (file: File): Promise<string> => {
  const original = await readAsDataUrl(file);
  try {
    const img = new Image();
    img.src = original;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.fillStyle = '#fff'; // fondo blanco por si la imagen tiene partes transparentes
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const small = canvas.toDataURL('image/jpeg', QUALITY);
    return small.length < original.length ? small : original;
  } catch {
    return original;
  }
};
