import { cookies } from 'next/headers';
import { getLocalAdmissions } from '@/lib/services/local-store';
import { readDataJson, writeDataJson } from '@/lib/storage/data-storage';
import type { AdmissionRecord } from '@/types/database';

export interface ApplicantAccount {
  id: string;
  full_name: string;
  phone: string; // WhatsApp / No HP
  email?: string;
  password: string;
  created_at: string;
}

const APPLICANTS_FILE = 'applicants.json';

const INITIAL_APPLICANTS: ApplicantAccount[] = [
  {
    id: 'app-user-001',
    full_name: 'Ahmad Fauzi',
    phone: '081234567891',
    email: 'ahmad.fauzi@gmail.com',
    password: 'WaliSantri2027!',
    created_at: '2026-11-23T08:00:00Z',
  },
  {
    id: 'app-user-002',
    full_name: 'Dadan Hamdani',
    phone: '081234567892',
    email: 'dadan.hamdani@gmail.com',
    password: 'WaliSantri2027!',
    created_at: '2026-11-23T11:00:00Z',
  },
];

/**
 * Normalisasi nomor WhatsApp/HP Indonesia agar seragam:
 * Mengubah format "+628...", "628...", atau "08..." menjadi "08..."
 */
export function normalizePhoneNumber(raw: string): string {
  let cleaned = String(raw || '').replace(/[^0-9]/g, '');
  if (cleaned.startsWith('62')) {
    cleaned = '0' + cleaned.slice(2);
  }
  return cleaned;
}

/**
 * Memeriksa kecocokan dua nomor telepon dengan toleransi format Indonesia.
 */
export function isPhoneMatch(p1: string, p2: string): boolean {
  const n1 = normalizePhoneNumber(p1);
  const n2 = normalizePhoneNumber(p2);
  if (!n1 || !n2) return false;
  if (n1 === n2) return true;
  // Jika lebih dari 8 digit, periksa apakah 9 digit terakhirnya sama
  if (n1.length >= 8 && n2.length >= 8) {
    if (n1.slice(-9) === n2.slice(-9)) return true;
  }
  return false;
}

/**
 * Serialisasi akun ke token session cookie yang kebal terhadap cold-start serverless Vercel.
 */
export function encodeApplicantSession(account: ApplicantAccount): string {
  try {
    const payload = JSON.stringify({
      id: account.id,
      full_name: account.full_name,
      phone: account.phone,
      email: account.email,
      created_at: account.created_at,
    });
    return Buffer.from(payload).toString('base64url');
  } catch {
    return account.id;
  }
}

/**
 * Deserialisasi token session cookie kembali menjadi akun wali santri.
 */
export function decodeApplicantSession(token: string): ApplicantAccount | null {
  if (!token) return null;
  try {
    const jsonStr = Buffer.from(token, 'base64url').toString('utf8');
    const parsed = JSON.parse(jsonStr);
    if (parsed && typeof parsed === 'object' && parsed.id && parsed.full_name) {
      return {
        id: parsed.id,
        full_name: parsed.full_name,
        phone: parsed.phone || '',
        email: parsed.email || undefined,
        password: '',
        created_at: parsed.created_at || new Date().toISOString(),
      };
    }
  } catch {}
  return null;
}

export function getApplicants(): ApplicantAccount[] {
  return readDataJson<ApplicantAccount[]>(APPLICANTS_FILE, INITIAL_APPLICANTS);
}

export function saveApplicants(applicants: ApplicantAccount[]): void {
  writeDataJson(APPLICANTS_FILE, applicants);
}

export function ensureApplicantInMemory(account: ApplicantAccount): void {
  const applicants = getApplicants();
  const exists = applicants.some((a) => a.id === account.id || isPhoneMatch(a.phone, account.phone));
  if (!exists) {
    applicants.push(account);
    saveApplicants(applicants);
  }
}

export function createApplicantAccount(data: {
  full_name: string;
  phone: string;
  email?: string;
  password: string;
}): { success: boolean; account?: ApplicantAccount; error?: string } {
  const applicants = getApplicants();
  const cleanPhone = normalizePhoneNumber(data.phone);

  if (cleanPhone.length < 8) {
    return { success: false, error: 'Nomor WhatsApp/HP minimal 9 digit angka.' };
  }

  const existing = applicants.find((a) => {
    const matchPhone = isPhoneMatch(a.phone, cleanPhone);
    const matchEmail =
      data.email && a.email && a.email.toLowerCase() === data.email.trim().toLowerCase();
    return matchPhone || matchEmail;
  });

  if (existing) {
    return {
      success: false,
      error: 'Nomor WhatsApp atau Email ini sudah terdaftar. Silakan langsung masuk di tab "Masuk".',
    };
  }

  const newAccount: ApplicantAccount = {
    id: `app-user-${Date.now()}`,
    full_name: data.full_name.trim(),
    phone: cleanPhone,
    email: data.email ? data.email.trim().toLowerCase() : undefined,
    password: data.password.trim(),
    created_at: new Date().toISOString(),
  };

  applicants.push(newAccount);
  saveApplicants(applicants);

  return { success: true, account: newAccount };
}

export function findApplicantUser(identifier: string): ApplicantAccount | null {
  const applicants = getApplicants();
  const clean = identifier.trim().toLowerCase();

  return (
    applicants.find((a) => {
      const matchPhone = isPhoneMatch(a.phone, clean);
      const matchEmail = a.email && a.email.toLowerCase() === clean;
      const matchName = clean.length >= 3 && a.full_name.toLowerCase() === clean;
      return matchPhone || matchEmail || matchName;
    }) || null
  );
}

export function verifyApplicantCredentials(
  identifier: string,
  password: string
): ApplicantAccount | null {
  const user = findApplicantUser(identifier);
  if (!user) return null;
  if (user.password.trim() !== password.trim()) return null;

  return user;
}

export function getApplicantById(id: string): ApplicantAccount | null {
  const applicants = getApplicants();
  return applicants.find((a) => a.id === id) || null;
}

export async function getServerApplicant(): Promise<ApplicantAccount | null> {
  try {
    const cookieStore = cookies();
    const token = cookieStore.get('applicant_session')?.value;
    if (!token) return null;

    // 1. Coba decode langsung dari payload session cookie (kebal terhadap serverless cold start)
    const decoded = decodeApplicantSession(token);
    if (decoded) {
      ensureApplicantInMemory(decoded);
      return decoded;
    }

    // 2. Fallback pencarian ID lokal
    return getApplicantById(token);
  } catch {
    return null;
  }
}

export function getApplicantAdmissions(applicant: ApplicantAccount): AdmissionRecord[] {
  const allAdmissions = getLocalAdmissions();
  const cleanApplicantPhone = normalizePhoneNumber(applicant.phone);

  return allAdmissions.filter((adm) => {
    // 1. Direct user_id association
    if (adm.user_id && adm.user_id === applicant.id) return true;

    // 2. Fallback to phone / email association
    const guardianPhone = adm.guardian?.phone ? normalizePhoneNumber(adm.guardian.phone) : '';
    const guardianEmail = (adm.guardian?.email || '').toLowerCase();
    const applicantEmail = (applicant.email || '').toLowerCase();

    const matchPhone = cleanApplicantPhone && guardianPhone && isPhoneMatch(guardianPhone, cleanApplicantPhone);
    const matchEmail = applicantEmail && guardianEmail && applicantEmail === guardianEmail;

    return matchPhone || matchEmail;
  });
}

export function updateApplicantPassword(
  identifier: string,
  newPassword: string
): { success: boolean; error?: string } {
  const applicants = getApplicants();
  const user = findApplicantUser(identifier);
  if (!user) {
    return { success: false, error: 'Nomor WhatsApp atau Email tidak ditemukan.' };
  }

  const idx = applicants.findIndex((a) => a.id === user.id);
  if (idx !== -1) {
    applicants[idx] = {
      ...applicants[idx],
      password: newPassword.trim(),
    };
    saveApplicants(applicants);
  }

  return { success: true };
}

export const resetApplicantPassword = updateApplicantPassword;

export function ensureApplicantForSubmission(
  fullName: string,
  phone: string,
  email?: string
): ApplicantAccount {
  const applicants = getApplicants();
  const cleanPhone = normalizePhoneNumber(phone);
  const existing = applicants.find(
    (a) =>
      isPhoneMatch(a.phone, cleanPhone) ||
      (Boolean(email && a.email) && a.email?.toLowerCase() === email?.toLowerCase())
  );
  if (existing) return existing;

  const newAccount: ApplicantAccount = {
    id: `app-user-${Date.now()}`,
    full_name: fullName.trim(),
    phone: cleanPhone || phone.trim(),
    email: email ? email.trim().toLowerCase() : undefined,
    password: `YMT${cleanPhone.slice(-4) || '2027'}!`,
    created_at: new Date().toISOString(),
  };

  applicants.push(newAccount);
  saveApplicants(applicants);
  return newAccount;
}
