import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import {
  encodeApplicantSession,
  findApplicantUser,
  verifyApplicantCredentials,
} from '@/lib/auth/applicant-store';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const identifier = String(body.identifier || body.phone || body.email || '').trim();
    const password = String(body.password || '').trim();

    if (!identifier || !password) {
      return NextResponse.json(
        { error: 'Nomor WhatsApp/Email dan kata sandi wajib diisi.' },
        { status: 400 }
      );
    }

    let accountExists = await findApplicantUser(identifier);
    if (!accountExists && body.cachedUser && typeof body.cachedUser === 'object') {
      const cu = body.cachedUser;
      if (
        cu.id &&
        cu.full_name &&
        cu.phone &&
        (cu.phone.replace(/[^0-9]/g, '').slice(-8) === identifier.replace(/[^0-9]/g, '').slice(-8) ||
          (cu.email && cu.email.toLowerCase() === identifier.toLowerCase()))
      ) {
        accountExists = {
          id: cu.id,
          full_name: cu.full_name,
          phone: cu.phone,
          email: cu.email,
          password: password.trim(),
          created_at: cu.created_at || new Date().toISOString(),
        };
      }
    }

    if (!accountExists) {
      return NextResponse.json(
        {
          error:
            'Nomor WhatsApp/Email belum terdaftar. Silakan klik tab "Buat Akun" di atas terlebih dahulu.',
        },
        { status: 404 }
      );
    }

    const applicant = await verifyApplicantCredentials(identifier, password);
    if (!applicant) {
      return NextResponse.json(
        { error: 'Kata sandi tidak cocok. Silakan periksa kembali atau klik "Lupa sandi?".' },
        { status: 401 }
      );
    }

    const cookieStore = cookies();
    const sessionToken = encodeApplicantSession(applicant);
    cookieStore.set('applicant_session', sessionToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 30, // 30 hari
    });

    return NextResponse.json({
      success: true,
      applicant: {
        id: applicant.id,
        full_name: applicant.full_name,
        phone: applicant.phone,
        email: applicant.email,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan sistem.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
