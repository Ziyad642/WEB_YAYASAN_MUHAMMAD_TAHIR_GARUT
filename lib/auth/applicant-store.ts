import { cookies } from 'next/headers';
import { getLocalAdmissions } from '@/lib/services/local-store';
import { readDataJson, writeDataJson } from '@/lib/storage/data-storage';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';
import type { AdmissionRecord } from '@/types/database';

export interface ApplicantAccount {
  id: string;
  full_name: string;
  phone: string;
  email?: string;
  password: string;
  created_at: string;
}

const APPLICANTS_FILE = 'applicants.json';

export function normalizePhoneNumber(raw: string): string {
  let cleaned = String(raw || '').replace(/[^0-9]/g, '');
  if (cleaned.startsWith('62')) {
    cleaned = '0' + cleaned.slice(2);
  }
  return cleaned;
}

export function isPhoneMatch(p1: string, p2: string): boolean {
  const n1 = normalizePhoneNumber(p1);
  const n2 = normalizePhoneNumber(p2);
  if (!n1 || !n2) return false;
  if (n1 === n2) return true;
  if (n1.length >= 8 && n2.length >= 8) {
    if (n1.slice(-9) === n2.slice(-9)) return true;
  }
  return false;
}

function buildSyntheticEmail(phone: string, email?: string): string {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanEmail && cleanEmail.includes('@')) return cleanEmail;
  const cleanPhone = normalizePhoneNumber(phone);
  return `wali.${cleanPhone}@ppdb.ymtgarut.local`;
}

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
  return readDataJson<ApplicantAccount[]>(APPLICANTS_FILE, []);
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

export async function getAllGuardianAccounts(): Promise<ApplicantAccount[]> {
  const map = new Map<string, ApplicantAccount>();

  if (isSupabaseAdminConfigured()) {
    try {
      const admin = createAdminSupabaseClient();
      const { data } = await admin.auth.admin.listUsers({ perPage: 500 });
      for (const u of data?.users ?? []) {
        const meta = u.user_metadata || {};
        const isSynthetic = (u.email || '').endsWith('@ppdb.ymtgarut.local');
        if (meta.role === 'wali_santri' || isSynthetic) {
          const phone = normalizePhoneNumber(meta.phone || (isSynthetic ? (u.email || '').replace('wali.', '').replace('@ppdb.ymtgarut.local', '') : ''));
          const realEmail = isSynthetic ? (meta.real_email || undefined) : u.email;
          const acc: ApplicantAccount = {
            id: u.id,
            full_name: meta.full_name || 'Wali Santri',
            phone,
            email: realEmail,
            password: '',
            created_at: u.created_at || new Date().toISOString(),
          };
          map.set(phone || u.id, acc);
        }
      }
    } catch {}
  }

  for (const local of getApplicants()) {
    const key = normalizePhoneNumber(local.phone) || local.id;
    if (!map.has(key)) {
      map.set(key, local);
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export async function createApplicantAccount(data: {
  full_name: string;
  phone: string;
  email?: string;
  password: string;
}): Promise<{ success: boolean; account?: ApplicantAccount; error?: string }> {
  const cleanPhone = normalizePhoneNumber(data.phone);
  if (cleanPhone.length < 8) {
    return { success: false, error: 'Nomor WhatsApp/HP minimal 9 digit angka.' };
  }

  const all = await getAllGuardianAccounts();
  const existing = all.find((a) => {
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

  let accountId = `app-user-${Date.now()}`;
  const cleanEmail = data.email ? data.email.trim().toLowerCase() : undefined;

  if (isSupabaseAdminConfigured()) {
    const admin = createAdminSupabaseClient();
    const authEmail = buildSyntheticEmail(cleanPhone, cleanEmail);
    const { data: created, error } = await admin.auth.admin.createUser({
      email: authEmail,
      password: data.password.trim(),
      email_confirm: true,
      user_metadata: {
        role: 'wali_santri',
        full_name: data.full_name.trim(),
        phone: cleanPhone,
        real_email: cleanEmail || '',
      },
    });
    if (error) {
      return {
        success: false,
        error: error.message.includes('already')
          ? 'Email atau Nomor WhatsApp sudah terdaftar. Silakan masuk di tab "Masuk".'
          : `Gagal membuat akun: ${error.message}`,
      };
    }
    if (created?.user?.id) {
      accountId = created.user.id;
    }
  }

  const newAccount: ApplicantAccount = {
    id: accountId,
    full_name: data.full_name.trim(),
    phone: cleanPhone,
    email: cleanEmail,
    password: data.password.trim(),
    created_at: new Date().toISOString(),
  };

  ensureApplicantInMemory(newAccount);
  return { success: true, account: newAccount };
}

export async function findApplicantUser(identifier: string): Promise<ApplicantAccount | null> {
  const all = await getAllGuardianAccounts();
  const clean = identifier.trim().toLowerCase();
  return (
    all.find((a) => {
      const matchPhone = isPhoneMatch(a.phone, clean);
      const matchEmail = a.email && a.email.toLowerCase() === clean;
      return matchPhone || matchEmail;
    }) || null
  );
}

export async function verifyApplicantCredentials(
  identifier: string,
  password: string
): Promise<ApplicantAccount | null> {
  const user = await findApplicantUser(identifier);
  if (!user) return null;

  if (isSupabaseAdminConfigured()) {
    const admin = createAdminSupabaseClient();
    const { data: listData } = await admin.auth.admin.listUsers({ perPage: 500 });
    const sbUser = (listData?.users ?? []).find((u) => {
      const meta = u.user_metadata || {};
      const isSynthetic = (u.email || '').endsWith('@ppdb.ymtgarut.local');
      if (meta.role !== 'wali_santri' && !isSynthetic) return false;
      const uPhone = meta.phone || (isSynthetic ? (u.email || '').replace('wali.', '').replace('@ppdb.ymtgarut.local', '') : '');
      return (
        isPhoneMatch(uPhone, identifier) ||
        (u.email && u.email.toLowerCase() === identifier.trim().toLowerCase()) ||
        (meta.real_email && String(meta.real_email).toLowerCase() === identifier.trim().toLowerCase())
      );
    });

    if (sbUser?.email) {
      const { data: signInData, error: signInErr } = await admin.auth.signInWithPassword({
        email: sbUser.email,
        password: password.trim(),
      });
      if (!signInErr && signInData?.user) {
        return user;
      }
      return null;
    }
  }

  const localUser = getApplicants().find((a) => a.id === user.id || isPhoneMatch(a.phone, user.phone));
  if (localUser && localUser.password.trim() === password.trim()) {
    return localUser;
  }
  return null;
}

export async function getServerApplicant(): Promise<ApplicantAccount | null> {
  try {
    const cookieStore = cookies();
    const token = cookieStore.get('applicant_session')?.value;
    if (!token) return null;
    const decoded = decodeApplicantSession(token);
    if (decoded) {
      ensureApplicantInMemory(decoded);
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

export async function getApplicantAdmissions(applicant: ApplicantAccount): Promise<AdmissionRecord[]> {
  const cleanApplicantPhone = normalizePhoneNumber(applicant.phone);
  const applicantEmail = (applicant.email || '').trim().toLowerCase();

  if (isSupabaseAdminConfigured()) {
    try {
      const admin = createAdminSupabaseClient();
      const { data: rows, error } = await admin
        .from('admissions')
        .select(`
          *,
          unit:education_units(id, slug, unit_code, name, logo_url),
          academic_year:academic_years(id, name),
          period:admission_periods(id, name),
          applicant:applicants(*),
          guardian:guardians(*),
          documents:admission_documents(*),
          status_logs:admission_status_logs(*)
        `)
        .order('submitted_at', { ascending: false })
        .limit(200);

      if (!error && Array.isArray(rows)) {
        const normalized: AdmissionRecord[] = rows.map((row: Record<string, unknown>) => ({
          ...(row as unknown as AdmissionRecord),
          unit: Array.isArray(row.unit) ? row.unit[0] : (row.unit as AdmissionRecord['unit']),
          academic_year: Array.isArray(row.academic_year) ? row.academic_year[0] : (row.academic_year as AdmissionRecord['academic_year']),
          period: Array.isArray(row.period) ? row.period[0] : (row.period as AdmissionRecord['period']),
          applicant: Array.isArray(row.applicant) ? row.applicant[0] : (row.applicant as AdmissionRecord['applicant']),
          guardian: Array.isArray(row.guardian) ? row.guardian[0] : (row.guardian as AdmissionRecord['guardian']),
          status_logs: Array.isArray(row.status_logs) ? row.status_logs : [],
        }));

        return normalized.filter((adm) => {
          const gPhone = adm.guardian?.phone ? normalizePhoneNumber(adm.guardian.phone) : '';
          const gEmail = (adm.guardian?.email || '').trim().toLowerCase();
          const matchPhone = Boolean(cleanApplicantPhone && gPhone && isPhoneMatch(gPhone, cleanApplicantPhone));
          const matchEmail = Boolean(applicantEmail && gEmail && applicantEmail === gEmail);
          return matchPhone || matchEmail;
        });
      }
    } catch {}
  }

  return getLocalAdmissions().filter((adm) => {
    const gPhone = adm.guardian?.phone ? normalizePhoneNumber(adm.guardian.phone) : '';
    const gEmail = (adm.guardian?.email || '').toLowerCase();
    return (
      Boolean(cleanApplicantPhone && gPhone && isPhoneMatch(gPhone, cleanApplicantPhone)) ||
      Boolean(applicantEmail && gEmail && applicantEmail === gEmail)
    );
  });
}

export async function updateApplicantPassword(
  identifier: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  const user = await findApplicantUser(identifier);
  if (!user) {
    return { success: false, error: 'Nomor WhatsApp atau Email tidak ditemukan.' };
  }

  if (isSupabaseAdminConfigured()) {
    const admin = createAdminSupabaseClient();
    const { data: listData } = await admin.auth.admin.listUsers({ perPage: 500 });
    const sbUser = (listData?.users ?? []).find((u) => u.id === user.id);
    if (sbUser) {
      const { error } = await admin.auth.admin.updateUserById(sbUser.id, {
        password: newPassword.trim(),
      });
      if (error) return { success: false, error: error.message };
    }
  }

  const applicants = getApplicants();
  const idx = applicants.findIndex((a) => a.id === user.id || isPhoneMatch(a.phone, user.phone));
  if (idx !== -1) {
    applicants[idx] = { ...applicants[idx], password: newPassword.trim() };
    saveApplicants(applicants);
  }

  return { success: true };
}

export const resetApplicantPassword = updateApplicantPassword;

export async function deleteApplicantAccount(idOrPhone: string): Promise<{ success: boolean; error?: string }> {
  if (isSupabaseAdminConfigured()) {
    const admin = createAdminSupabaseClient();
    const { data: listData } = await admin.auth.admin.listUsers({ perPage: 500 });
    const sbUser = (listData?.users ?? []).find(
      (u) => u.id === idOrPhone || isPhoneMatch(u.user_metadata?.phone || '', idOrPhone)
    );
    if (sbUser) {
      const { error } = await admin.auth.admin.deleteUser(sbUser.id);
      if (error) return { success: false, error: error.message };
    }
  }
  const filtered = getApplicants().filter(
    (a) => a.id !== idOrPhone && !isPhoneMatch(a.phone, idOrPhone)
  );
  saveApplicants(filtered);
  return { success: true };
}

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

export function getApplicantById(id: string): ApplicantAccount | null {
  return getApplicants().find((a) => a.id === id) || null;
}
