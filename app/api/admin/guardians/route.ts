import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthProfile } from '@/lib/auth/session';
import {
  deleteApplicantAccount,
  getAllGuardianAccounts,
  resetApplicantPassword,
} from '@/lib/auth/applicant-store';

export async function GET() {
  const profile = await getServerAuthProfile();
  if (!profile) {
    return NextResponse.json({ error: 'Tidak memiliki akses.' }, { status: 401 });
  }
  const guardians = await getAllGuardianAccounts();
  return NextResponse.json({ success: true, guardians });
}

export async function POST(request: NextRequest) {
  const profile = await getServerAuthProfile();
  if (!profile) {
    return NextResponse.json({ error: 'Tidak memiliki akses.' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body.action || '');

    if (action === 'reset_password') {
      const identifier = String(body.identifier || body.phone || body.email || '').trim();
      const newPassword = String(body.newPassword || '').trim();
      if (!identifier || newPassword.length < 6) {
        return NextResponse.json(
          { error: 'Kata sandi baru minimal 6 karakter.' },
          { status: 400 }
        );
      }
      const res = await resetApplicantPassword(identifier, newPassword);
      if (!res.success) {
        return NextResponse.json({ error: res.error || 'Gagal mereset sandi.' }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        message: 'Kata sandi akun Wali Santri berhasil diperbarui.',
      });
    }

    if (action === 'delete') {
      const target = String(body.id || body.phone || '').trim();
      if (!target) {
        return NextResponse.json({ error: 'ID akun tidak valid.' }, { status: 400 });
      }
      const res = await deleteApplicantAccount(target);
      if (!res.success) {
        return NextResponse.json({ error: res.error || 'Gagal menghapus akun.' }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        message: 'Akun Wali Santri berhasil dihapus.',
      });
    }

    return NextResponse.json({ error: 'Aksi tidak dikenali.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
