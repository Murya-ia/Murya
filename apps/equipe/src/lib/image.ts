// Réduit une photo avant l'envoi : les participants la chargent avec leurs données mobiles.

const MAX_SIDE = 1000;

export async function shrinkImage(file: File): Promise<Blob> {
  // Une photo prise de côté est remise droite par le navigateur.
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error('pas_une_image');
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff'; // un fond transparent deviendrait noir en JPEG
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
  if (!blob) throw new Error('pas_une_image');
  return blob;
}
