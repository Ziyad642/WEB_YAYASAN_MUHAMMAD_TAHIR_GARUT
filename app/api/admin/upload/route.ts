import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthProfile } from '@/lib/auth/session';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

const ALLOWED_PUBLIC_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
];

function revalidateAllPublicPaths() {
  try {
    revalidatePath('/', 'layout');
    revalidatePath('/');
    revalidatePath('/tentang');
    revalidatePath('/unit-pendidikan');
    revalidatePath('/unit-pendidikan/[slug]', 'page');
    revalidatePath('/berita');
    revalidatePath('/berita/[slug]', 'page');
    revalidatePath('/agenda');
    revalidatePath('/galeri');
    revalidatePath('/kontak');
    revalidatePath('/ppdb');
    revalidatePath('/cek-pendaftaran');
    revalidatePath('/admin/dashboard');
  } catch (err) {
    console.warn('[Revalidate] Path revalidation error:', err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const profile = await getServerAuthProfile();
    if (!profile || (profile.role !== 'super_admin' && profile.role !== 'admin_unit')) {
      return NextResponse.json({ error: 'Akses unggah media ditolak.' }, { status: 403 });
    }

    const formData = await request.formData();
    const file = formData.get('file');
    const folder = String(formData.get('folder') || 'cms').replace(/[^a-z0-9_-]/gi, '');
    const targetType = String(formData.get('targetType') || '');
    const unitId = String(formData.get('unitId') || '');

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'File gambar wajib dipilih.' }, { status: 400 });
    }
    if (!ALLOWED_PUBLIC_IMAGE_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: 'Format gambar harus JPG, PNG, WebP, atau SVG.' },
        { status: 400 }
      );
    }
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Ukuran gambar maksimal 5MB.' }, { status: 400 });
    }

    const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
    const fileName = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const storagePath = `${folder}/${fileName}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    let publicUrl = '';

    if (isSupabaseAdminConfigured()) {
      const admin = createAdminSupabaseClient();

      // 1. Pastikan bucket 'public-assets' tersedia
      try {
        const { data: buckets } = await admin.storage.listBuckets();
        const hasBucket = buckets?.some((b) => b.name === 'public-assets');
        if (!hasBucket) {
          await admin.storage.createBucket('public-assets', { public: true });
        }
      } catch (bucketErr) {
        console.warn('[Storage] Cek bucket:', bucketErr);
      }

      // 2. Upload file ke Supabase Storage (upsert: true)
      const { error: uploadError } = await admin.storage
        .from('public-assets')
        .upload(storagePath, buffer, {
          contentType: file.type,
          upsert: true,
        });

      if (uploadError) {
        return NextResponse.json({ error: uploadError.message }, { status: 500 });
      }

      // 3. Ambil URL publik permanen
      const { data: publicUrlData } = admin.storage.from('public-assets').getPublicUrl(storagePath);
      publicUrl = publicUrlData.publicUrl;

      // 4. Update otomatis kolom terkait di database jika target ditentukan
      if (targetType === 'foundation_logo' || (folder === 'foundation' && !targetType)) {
        const { data: fExisting } = await admin
          .from('foundation_settings')
          .select('id')
          .limit(1)
          .maybeSingle();
        if (fExisting) {
          await admin
            .from('foundation_settings')
            .update({ logo_url: publicUrl, updated_at: new Date().toISOString() })
            .eq('id', fExisting.id);
        }
      } else if (targetType === 'foundation_hero') {
        const { data: fExisting } = await admin
          .from('foundation_settings')
          .select('id')
          .limit(1)
          .maybeSingle();
        if (fExisting) {
          await admin
            .from('foundation_settings')
            .update({ hero_image_url: publicUrl, updated_at: new Date().toISOString() })
            .eq('id', fExisting.id);
        }
      } else if (targetType === 'unit_logo' && unitId) {
        await admin
          .from('education_units')
          .update({
            logo_url: publicUrl,
            is_logo_placeholder: false,
            updated_at: new Date().toISOString(),
          })
          .eq('id', unitId);
      } else if (targetType === 'unit_banner' && unitId) {
        await admin
          .from('education_units')
          .update({
            banner_image_url: publicUrl,
            updated_at: new Date().toISOString(),
          })
          .eq('id', unitId);
      }

      revalidateAllPublicPaths();
    } else {
      // Fallback in-memory Data URI saat Supabase belum terhubung (tanpa menulis ke disk)
      const base64Data = buffer.toString('base64');
      publicUrl = `data:${file.type};base64,${base64Data}`;
    }

    return NextResponse.json({
      success: true,
      publicUrl,
      path: storagePath,
      message: 'Foto/logo berhasil disimpan permanen.',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan sistem saat unggah gambar.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
