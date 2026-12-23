export const LIBRARY_IMAGE_BASE_URL =
  'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';

export function libraryImageUrl(images: string[]): string | null {
  const first = images[0]?.trim();
  if (!first) {
    return null;
  }
  const path = first
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(encodeURIComponent)
    .join('/');
  return path ? `${LIBRARY_IMAGE_BASE_URL}${path}` : null;
}
