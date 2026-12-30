import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const CAR_BUCKET = "car-photos";

const signedCache = new Map<string, string>();
const signedExpiry = new Map<string, number>();

/** Foto dei clienti (permute): visibili solo agli admin, con link che scadono in pochi minuti. */
const PRIVATE_PREFIX = "permute/";
const PRIVATE_TTL_SECONDS = 300;
const PRIVATE_REFRESH_MS = 1000 * 60 * 4;

function isPrivatePath(path: string) {
  return path.startsWith(PRIVATE_PREFIX);
}

export type ResponsiveImageOptions = {
  widths: number[];
  aspectRatio: number;
  quality: number;
  resize: "cover" | "contain" | "fill";
};

/** Public buckets are disabled on this workspace, so photos are served via signed URLs. */
export async function getSignedUrls(paths: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  const missing = unique.filter(
    (p) => !signedCache.has(p) || (signedExpiry.get(p) ?? Infinity) <= Date.now(),
  );
  const privateMissing = missing.filter(isPrivatePath);
  const publicMissing = missing.filter((p) => !isPrivatePath(p));
  if (privateMissing.length > 0) {
    // Foto dei clienti: le firma solo un admin con la propria sessione e il link scade
    // in pochi minuti, così chi perde il ruolo admin non continua a vederle.
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session) {
      const { data } = await supabase.storage
        .from(CAR_BUCKET)
        .createSignedUrls(privateMissing, PRIVATE_TTL_SECONDS);
      data?.forEach((item) => {
        if (item.signedUrl && item.path) {
          signedCache.set(item.path, item.signedUrl);
          signedExpiry.set(item.path, Date.now() + PRIVATE_REFRESH_MS);
        }
      });
    }
  }
  if (publicMissing.length > 0) {
    // Foto pubbliche (annunci, logo, apertura): firmate dalla funzione server.
    const { getPublicSignedPhotoUrls } = await import("@/lib/storage.functions");
    const out = await getPublicSignedPhotoUrls({ data: { paths: publicMissing } });
    Object.entries(out).forEach(([path, url]) => signedCache.set(path, url));
  }
  const out: Record<string, string> = {};
  unique.forEach((p) => {
    const url = signedCache.get(p);
    if (url) out[p] = url;
  });
  return out;
}

export function signedUrlsQuery(paths: string[]) {
  const key = Array.from(new Set(paths.filter(Boolean))).sort();
  const hasPrivate = key.some(isPrivatePath);
  return {
    queryKey: ["signed-urls", key] as const,
    queryFn: () => getSignedUrls(key),
    // Le firme pubbliche durano 24 ore: 12 ore evitano nuove richieste durante la visita.
    // Le foto dei clienti hanno firme brevi e vengono rinnovate ogni pochi minuti.
    staleTime: hasPrivate ? PRIVATE_REFRESH_MS : 1000 * 60 * 60 * 12,
    gcTime: hasPrivate ? PRIVATE_REFRESH_MS : 1000 * 60 * 60 * 12,
    refetchInterval: hasPrivate ? PRIVATE_REFRESH_MS : (false as const),
  };
}

export function useSignedUrls(paths: string[]) {
  const key = Array.from(new Set(paths.filter(Boolean))).sort();
  return useQuery({
    ...signedUrlsQuery(key),
    enabled: key.length > 0,
  });
}

export async function getResponsiveSignedUrls(
  paths: string[],
  options: ResponsiveImageOptions,
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  const widths = Array.from(new Set(options.widths)).sort((a, b) => a - b);
  const cachePrefix = `${options.aspectRatio}:${options.quality}:${options.resize}`;
  const keyFor = (path: string, width: number) => `${cachePrefix}:${path}::${width}`;
  const missingPaths = unique.filter((path) => widths.some((width) => !signedCache.has(keyFor(path, width))));

  if (missingPaths.length > 0) {
    const { getPublicResponsivePhotoUrls } = await import("@/lib/storage.functions");
    const variants = await getPublicResponsivePhotoUrls({ data: { paths: missingPaths, ...options, widths } });
    Object.entries(variants).forEach(([variant, url]) => {
      const separator = variant.lastIndexOf("::");
      const path = variant.slice(0, separator);
      const width = Number(variant.slice(separator + 2));
      signedCache.set(keyFor(path, width), url);
    });
  }

  const out: Record<string, string> = {};
  unique.forEach((path) => widths.forEach((width) => {
    const url = signedCache.get(keyFor(path, width));
    if (url) out[`${path}::${width}`] = url;
  }));
  return out;
}

export function responsiveSignedUrlsQuery(paths: string[], options: ResponsiveImageOptions) {
  const key = Array.from(new Set(paths.filter(Boolean))).sort();
  const widths = Array.from(new Set(options.widths)).sort((a, b) => a - b);
  return {
    queryKey: ["responsive-signed-urls", key, widths, options.aspectRatio, options.quality, options.resize] as const,
    queryFn: () => getResponsiveSignedUrls(key, { ...options, widths }),
    staleTime: 1000 * 60 * 60 * 12,
    gcTime: 1000 * 60 * 60 * 12,
  };
}

export function useResponsiveSignedUrls(paths: string[], options: ResponsiveImageOptions | undefined) {
  const key = Array.from(new Set(paths.filter(Boolean))).sort();
  const fallback: ResponsiveImageOptions = options ?? {
    widths: [64],
    aspectRatio: 1,
    quality: 80,
    resize: "cover",
  };
  return useQuery({
    ...responsiveSignedUrlsQuery(key, fallback),
    enabled: key.length > 0 && Boolean(options),
  });
}

/** Compress + resize an image in the browser before uploading. */
export async function compressImage(file: File, maxSize = 1600, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", quality),
  );
  return blob ?? file;
}

export async function uploadCarPhoto(file: File, folder: string): Promise<string> {
  const blob = await compressImage(file);
  const path = `${folder}/${crypto.randomUUID()}.webp`;
  const { error } = await supabase.storage
    .from(CAR_BUCKET)
    .upload(path, blob, { contentType: "image/webp", cacheControl: "31536000" });
  if (error) throw error;
  return path;
}
