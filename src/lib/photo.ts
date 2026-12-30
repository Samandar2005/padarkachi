/** Phones take up to about 15 MB. The server refuses a larger file. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/**
 * True for an uploaded picture that has its own background. The server puts
 * this into the file name, so pages need no extra data to tell them apart.
 */
export const isPhoto = (path: string) => path.endsWith("-foto.webp");
