import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export interface PaymentLineItem {
  name: string;
  amount: number;
}

export interface AdmissionPaymentReceipt {
  id: string;
  admission_id: string;
  receipt_number: string;
  items: PaymentLineItem[];
  total_amount: number;
  payment_method: string;
  notes?: string;
  received_by: string;
  paid_at: string;
}

export interface AdmissionPaymentSummary {
  total_fee: number;
  total_paid: number;
  remaining_balance: number;
  status: 'unpaid' | 'partial' | 'paid';
  receipts: AdmissionPaymentReceipt[];
}

export async function getAdmissionPaymentSummary(admissionId: string): Promise<AdmissionPaymentSummary> {
  if (!isSupabaseAdminConfigured()) {
    return { total_fee: 0, total_paid: 0, remaining_balance: 0, status: 'unpaid', receipts: [] };
  }

  const admin = createAdminSupabaseClient();
  const [{ data: adm }, { data: rows }] = await Promise.all([
    admin.from('admissions').select('total_fee').eq('id', admissionId).maybeSingle(),
    admin
      .from('admission_payments')
      .select('*')
      .eq('admission_id', admissionId)
      .order('paid_at', { ascending: false }),
  ]);

  const total_fee = Number(adm?.total_fee || 0);
  const receipts: AdmissionPaymentReceipt[] = (rows || []).map((r: any) => ({
    id: r.id,
    admission_id: r.admission_id,
    receipt_number: r.receipt_number,
    items: Array.isArray(r.items) ? r.items : [],
    total_amount: Number(r.total_amount || 0),
    payment_method: r.payment_method || 'Tunai di Sekolah',
    notes: r.notes || undefined,
    received_by: r.received_by || 'Admin Sekolah',
    paid_at: r.paid_at || r.created_at,
  }));

  const total_paid = receipts.reduce((sum, r) => sum + r.total_amount, 0);
  const remaining_balance = Math.max(0, total_fee - total_paid);
  const status: 'unpaid' | 'partial' | 'paid' =
    total_fee > 0 && total_paid >= total_fee
      ? 'paid'
      : total_paid > 0
      ? 'partial'
      : 'unpaid';

  return { total_fee, total_paid, remaining_balance, status, receipts };
}

export async function getBulkAdmissionPayments(
  admissionIds: string[]
): Promise<Record<string, AdmissionPaymentSummary>> {
  const result: Record<string, AdmissionPaymentSummary> = {};
  if (!admissionIds.length || !isSupabaseAdminConfigured()) return result;

  const admin = createAdminSupabaseClient();
  const [{ data: adms }, { data: rows }] = await Promise.all([
    admin.from('admissions').select('id, total_fee').in('id', admissionIds),
    admin
      .from('admission_payments')
      .select('*')
      .in('admission_id', admissionIds)
      .order('paid_at', { ascending: false }),
  ]);

  const feeMap = new Map<string, number>();
  for (const a of adms || []) {
    feeMap.set(a.id, Number(a.total_fee || 0));
  }

  const grouped = new Map<string, AdmissionPaymentReceipt[]>();
  for (const r of rows || []) {
    const list = grouped.get(r.admission_id) || [];
    list.push({
      id: r.id,
      admission_id: r.admission_id,
      receipt_number: r.receipt_number,
      items: Array.isArray(r.items) ? r.items : [],
      total_amount: Number(r.total_amount || 0),
      payment_method: r.payment_method || 'Tunai di Sekolah',
      notes: r.notes || undefined,
      received_by: r.received_by || 'Admin Sekolah',
      paid_at: r.paid_at || r.created_at,
    });
    grouped.set(r.admission_id, list);
  }

  for (const id of admissionIds) {
    const total_fee = feeMap.get(id) || 0;
    const receipts = grouped.get(id) || [];
    const total_paid = receipts.reduce((sum, r) => sum + r.total_amount, 0);
    const remaining_balance = Math.max(0, total_fee - total_paid);
    const status: 'unpaid' | 'partial' | 'paid' =
      total_fee > 0 && total_paid >= total_fee
        ? 'paid'
        : total_paid > 0
        ? 'partial'
        : 'unpaid';
    result[id] = { total_fee, total_paid, remaining_balance, status, receipts };
  }

  return result;
}

export async function updateAdmissionTotalFee(admissionId: string, totalFee: number) {
  const admin = createAdminSupabaseClient();
  const { error } = await admin
    .from('admissions')
    .update({ total_fee: Math.max(0, Math.round(totalFee)) })
    .eq('id', admissionId);
  if (error) throw new Error(error.message);
}

export async function createAdmissionPaymentReceipt(params: {
  admissionId: string;
  items: PaymentLineItem[];
  paymentMethod: string;
  notes?: string;
  receivedBy: string;
  paidAt?: string;
}) {
  const admin = createAdminSupabaseClient();
  const cleanItems = params.items
    .map((i) => ({ name: i.name.trim(), amount: Math.max(0, Math.round(Number(i.amount) || 0)) }))
    .filter((i) => i.name && i.amount > 0);

  if (!cleanItems.length) {
    throw new Error('Minimal isi 1 item pembayaran dengan nominal lebih dari 0.');
  }

  const totalAmount = cleanItems.reduce((sum, i) => sum + i.amount, 0);
  const year = new Date().getFullYear();
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const receiptNumber = `KW-${year}-${randomSuffix}`;

  const { error } = await admin.from('admission_payments').insert({
    admission_id: params.admissionId,
    receipt_number: receiptNumber,
    items: cleanItems,
    total_amount: totalAmount,
    payment_method: params.paymentMethod || 'Tunai di Sekolah',
    notes: params.notes?.trim() || null,
    received_by: params.receivedBy,
    paid_at: params.paidAt ? new Date(params.paidAt).toISOString() : new Date().toISOString(),
  });

  if (error) throw new Error(error.message);
  return getAdmissionPaymentSummary(params.admissionId);
}

export async function deleteAdmissionPaymentReceipt(admissionId: string, receiptId: string) {
  const admin = createAdminSupabaseClient();
  const { error } = await admin
    .from('admission_payments')
    .delete()
    .eq('id', receiptId)
    .eq('admission_id', admissionId);
  if (error) throw new Error(error.message);
  return getAdmissionPaymentSummary(admissionId);
}
