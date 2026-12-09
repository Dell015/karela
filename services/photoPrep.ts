import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

/**
 * Makes a photo safe and small before it leaves the phone (the paper: "the
 * location and camera details embedded in the photo shall be removed before
 * upload"; QA M-10: small files for prepaid data).
 *
 * The photo is drawn again from its pixels and saved as a new JPEG. A new
 * file written from pixels carries no EXIF block, so no GPS position, camera
 * model or time goes with it. It is also resized so its longer side is at
 * most `maxSide` pixels. Asking the camera for `exif: false` only stops the
 * app from reading that data; it doesn't remove it from the file.
 */
export const cleanPhoto = async (
  photo: { uri: string; width?: number; height?: number },
  options: { maxSide?: number; compress?: number; base64?: boolean } = {},
): Promise<{ uri: string; width: number; height: number; base64?: string }> => {
  const { maxSide = 1280, compress = 0.6, base64 = false } = options;
  const context = ImageManipulator.manipulate(photo.uri);
  const w = photo.width ?? 0;
  const h = photo.height ?? 0;
  if (w > maxSide || h > maxSide || !w || !h) {
    // One side given: the other follows the photo's shape.
    context.resize(w >= h ? { width: maxSide, height: null } : { width: null, height: maxSide });
  }
  const image = await context.renderAsync();
  try {
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64 });
    return { uri: saved.uri, width: saved.width, height: saved.height, base64: saved.base64 };
  } finally {
    image.release();
    context.release();
  }
};
