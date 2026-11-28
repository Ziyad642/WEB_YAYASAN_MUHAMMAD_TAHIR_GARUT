import fs from 'fs';
import path from 'path';

/**
 * Penyimpanan in-memory aman untuk serverless tanpa mutasi file lokal (read-only filesystem).
 * Membaca data awal dari seed project `/data/*.json` hanya sebagai fallback jika Supabase belum aktif.
 * JANGAN PERNAH melakukan fs.writeFile ke folder /data atau disk saat runtime.
 */

const memoryDataCache = new Map<string, unknown>();

/**
 * Membaca data JSON secara aman tanpa error EROFS.
 */
export function readDataJson<T>(fileName: string, fallback: T): T {
  try {
    // 1. Cek cache in-memory terlebih dahulu
    if (memoryDataCache.has(fileName)) {
      return memoryDataCache.get(fileName) as T;
    }

    // 2. Baca dari seed file lokal /data jika tersedia (read-only)
    const seedFilePath = path.join(process.cwd(), 'data', fileName);
    if (fs.existsSync(seedFilePath)) {
      const content = fs.readFileSync(seedFilePath, 'utf8');
      const parsed = JSON.parse(content) as T;
      memoryDataCache.set(fileName, parsed);
      return parsed;
    }

    return fallback;
  } catch (err) {
    console.warn(`[Storage] Gagal membaca data JSON ${fileName}:`, err);
    return fallback;
  }
}

/**
 * Menulis data secara aman ke in-memory cache tanpa memicu EROFS (read-only file system).
 * Supabase adalah Single Source of Truth permanen; penyimpanan ini hanya cache runtime.
 */
export function writeDataJson<T>(fileName: string, data: T): boolean {
  try {
    memoryDataCache.set(fileName, data);
    return true;
  } catch (err) {
    console.error(`[Storage] Gagal menyimpan in-memory ${fileName}:`, err);
    return false;
  }
}

export function clearDataMemoryCache(): void {
  memoryDataCache.clear();
}
