import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthProfile, canVerifyUnitPpdb, logAuditActivity } from '@/lib/auth/session';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';
import { getAdmissionPaymentSummary, updateAdmissionTotalFee, createAdmissionPaymentReceipt, deleteAdmissionPaymentReceipt } from '@/lib/ppdb/payment-store';

async function authorizeUnitAccess(admissionId: string) {
  const profile = await getServerAuthProfile();
  if (!profile) return { error: 'Unauthorized', status: 401 };
  if (!isSupabaseAdminConfigured()) return { error: 'Supabase belum dikonfigurasi.', status: 500 };
  const admin = createAdminSupabaseClient();
  const { data: admission } = await admin.from('admissions').select('id, unit_id').eq('id', admissionId).maybeSingle();
  if (!admission) return { error: 'Data pendaftar tidak ditemukan.', status: 404 };
  if (!canVerifyUnitPpdb(profile, admission.unit_id)) {
    return { error: 'Anda tidak memiliki akses keuangan pada unit pendidikan ini.', status: 403 };
  }
  return { profile, admission };
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await authorizeUnitAccess(params.id);
  if ('error' in auth) return NextResponse.json({ message: auth.error }, { status: auth.status });
  const summary = await getAdmissionPaymentSummary(params.id);
  return NextResponse.json({ summary });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await authorizeUnitAccess(params.id);
  if ('error' in auth) return NextResponse.json({ message: auth.error }, { status: auth.status });
  try {
    const body = await req.json();
    if (body.action === 'set_total_fee') {
      await updateAdmissionTotalFee(params.id, Number(body.total_fee || 0));
      const summary = await getAdmissionPaymentSummary(params.id);
      await logAuditActivity({ actorId: auth.profile.id, actorEmail: auth.profile.email, action: 'SET_PPDB_TOTAL_FEE', entityType: 'admission', entityId: params.id, unitId: auth.admission.unit_id, details: { total_fee: summary.total_fee } });
      return NextResponse.json({ message: 'Total biaya pendidikan berhasil diperbarui.', summary });
    }
    const summary = await createAdmissionPaymentReceipt({
      admissionId: params.id,
      items: Array.isArray(body.items) ? body.items : [],
      paymentMethod: body.payment_method || 'Tunai di Sekolah',
      notes: body.notes,
      receivedBy: auth.profile.full_name || auth.profile.email,
      paidAt: body.paid_at,
    });
    await logAuditActivity({ actorId: auth.profile.id, actorEmail: auth.profile.email, action: 'CREATE_PPDB_RECEIPT', entityType: 'admission', entityId: params.id, unitId: auth.admission.unit_id, details: { total_paid: summary.total_paid, remaining: summary.remaining_balance } });
    return NextResponse.json({ message: 'Nota pembayaran berhasil diterbitkan.', summary });
  } catch (err: any) {
    return NextResponse.json({ message: err?.message || 'Gagal memproses pembayaran.' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await authorizeUnitAccess(params.id);
  if ('error' in auth) return NextResponse.json({ message: auth.error }, { status: auth.status });
  const receiptId = new URL(req.url).searchParams.get('receiptId');
  if (!receiptId) return NextResponse.json({ message: 'ID nota wajib disertakan.' }, { status: 400 });
  try {
    const summary = await deleteAdmissionPaymentReceipt(params.id, receiptId);
    await logAuditActivity({ actorId: auth.profile.id, actorEmail: auth.profile.email, action: 'DELETE_PPDB_RECEIPT', entityType: 'admission', entityId: params.id, unitId: auth.admission.unit_id, details: { receipt_id: receiptId } });
    return NextResponse.json({ message: 'Nota pembayaran berhasil dihapus.', summary });
  } catch (err: any) {
    return NextResponse.json({ message: err?.message || 'Gagal menghapus nota.' }, { status: 400 });
  }
}