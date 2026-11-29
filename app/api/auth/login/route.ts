import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const identifier = String(body.identifier || body.email || body.username || '').trim();
    const password = String(body.password || '').trim();

    if (!identifier || !password) {
      return NextResponse.json(
        { error: 'Username/Email dan kata sandi wajib diisi.' },
        { status: 400 }
      );
    }

    // Use Supabase Auth for login
    const supabase = createAdminSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.signInWithPassword({
      email: identifier,
      password,
    });

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Username/Email atau kata sandi tidak cocok.' },
        { status: 401 }
      );
    }

    // Fetch profile from database to verify active status and role
    // Try to fetch existing profile
    let { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, full_name, email, phone, is_active, role:roles(code, name), unit_access:user_unit_access(unit_id, can_manage_content, can_verify_ppdb, unit:education_units(id, unit_code, slug, name))')
      .eq('id', user.id)
      .single();

    // If profile missing or inactive, create/upsert it using admin client (bypass RLS)
    if (profileError || !profile) {
      const admin = createAdminSupabaseClient();
      const roleMeta = (user?.user_metadata as any) ?? {};
      const roleCode = roleMeta.role ?? 'admin_unit';
      const fullName = roleMeta.full_name ?? user.email?.split('@')[0] ?? '';
      const { error: upsertErr } = await admin.from('profiles').upsert({
        id: user.id,
        email: user.email,
        full_name: fullName,
        role: roleCode,
        is_active: true,
      });
      if (upsertErr) {
        console.error('Failed to upsert profile during login:', upsertErr);
      }
      // Re-fetch the profile after upsert
      const { data: freshProfile, error: freshErr } = await supabase
        .from('profiles')
        .select('id, full_name, email, phone, is_active, role:roles(code, name), unit_access:user_unit_access(unit_id, can_manage_content, can_verify_ppdb, unit:education_units(id, unit_code, slug, name))')
        .eq('id', user.id)
        .single();
      profile = freshProfile;
      profileError = freshErr;
    }


    if (profileError || !profile || !profile.is_active) {
      return NextResponse.json({ error: 'Akun tidak aktif atau tidak memiliki hak akses.' }, { status: 403 });
    }

    // Build session profile (matching AuthSessionProfile shape)
    const roleObj = Array.isArray(profile.role) ? profile.role[0] : profile.role;
    const roleCode = (roleObj?.code ?? 'panitia_ppdb');
    const roleName = roleObj?.name ?? 'Staf';
    const rawAccess = Array.isArray(profile.unit_access) ? profile.unit_access : [];
    const unitAccess = rawAccess
      .map((item: any) => {
        const u = Array.isArray(item.unit) ? item.unit[0] : item.unit;
        if (!u) return null;
        return {
          unit_id: item.unit_id as string,
          unit_code: u.unit_code as any,
          unit_slug: u.slug as any,
          unit_name: u.name as string,
          can_manage_content: Boolean(item.can_manage_content),
          can_verify_ppdb: Boolean(item.can_verify_ppdb),
        };
      })
      .filter((v: any) => v !== null);

    const sessionProfile = {
      id: profile.id,
      full_name: profile.full_name,
      email: profile.email,
      phone: profile.phone,
      role: roleCode,
      role_name: roleName,
      is_active: profile.is_active,
      unit_access: unitAccess,
    };

    const cookieStore = cookies();
    cookieStore.set('admin_session', profile.id, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24,
    });

    // Remove demo session if present
    cookieStore.delete('demo_admin_session');

    return NextResponse.json({ success: true, profile: sessionProfile });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada server login.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
