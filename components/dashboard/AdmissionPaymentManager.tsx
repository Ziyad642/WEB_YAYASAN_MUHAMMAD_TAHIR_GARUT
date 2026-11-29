'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2, Send, CheckCircle2, Wallet } from 'lucide-react';
import type { AdmissionPaymentSummary, PaymentLineItem } from '@/lib/ppdb/payment-store';

const rp = (n: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n || 0);

export default function AdmissionPaymentManager({
  admissionId,
  studentName,
  guardianName,
  guardianPhone,
  unitName,
  registrationNumber,
}: {
  admissionId: string;
  studentName: string;
  guardianName: string;
  guardianPhone: string;
  unitName: string;
  registrationNumber: string;
}) {
  const [summary, setSummary] = useState<AdmissionPaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feeInput, setFeeInput] = useState('');
  const [items, setItems] = useState<PaymentLineItem[]>([{ name: '', amount: 0 }]);
  const [method, setMethod] = useState('Tunai di Sekolah');
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch(`/api/admin/admissions/${admissionId}/payments`)
      .then((r) => r.json())
      .then((d) => {
        if (d.summary) {
          setSummary(d.summary);
          setFeeInput(d.summary.total_fee ? String(d.summary.total_fee) : '');
        }
      })
      .finally(() => setLoading(false));
  }, [admissionId]);

  const draftTotal = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);

  async function saveFee() {
    setSaving(true);
    setMsg(null);
    const res = await fetch(`/api/admin/admissions/${admissionId}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'set_total_fee', total_fee: Number(feeInput.replace(/\D/g, '')) || 0 }),
    });
    const d = await res.json();
    if (res.ok) setSummary(d.summary);
    setMsg({ ok: res.ok, text: d.message });
    setSaving(false);
  }

  async function submitReceipt(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const res = await fetch(`/api/admin/admissions/${admissionId}/payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, payment_method: method, notes }),
    });
    const d = await res.json();
    if (res.ok) {
      setSummary(d.summary);
      setItems([{ name: '', amount: 0 }]);
      setNotes('');
    }
    setMsg({ ok: res.ok, text: d.message });
    setSaving(false);
  }

  async function delReceipt(receiptId: string) {
    if (!confirm('Hapus nota ini?')) return;
    const res = await fetch(`/api/admin/admissions/${admissionId}/payments?receiptId=${encodeURIComponent(receiptId)}`, {
      method: 'DELETE',
    });
    const d = await res.json();
    if (res.ok) setSummary(d.summary);
    setMsg({ ok: res.ok, text: d.message });
  }

  const waHref = !summary
    ? '#'
    : `https://wa.me/${guardianPhone.replace(/\D/g, '').replace(/^0/, '62')}?text=${encodeURIComponent(
        [
          `*NOTA PEMBAYARAN PPDB - YAYASAN MUHAMMAD TAHIR GARUT*`,
          `Unit: ${unitName} | No. Reg: ${registrationNumber}`,
          `Santri: *${studentName}* (Wali: ${guardianName})`,
          `Total Tagihan: ${rp(summary.total_fee)}`,
          `Sudah Dibayar: ${rp(summary.total_paid)}`,
          `Sisa Tagihan: *${rp(summary.remaining_balance)}*`,
          ...summary.receipts.flatMap((r) => [
            `Nota #${r.receipt_number}: ${r.items.map((it) => `${it.name} (${rp(it.amount)})`).join(', ')}`,
          ]),
        ].join('\n')
      )}`;

  if (loading) return <div className="p-3 text-xs text-navy/60">Memuat data pembayaran...</div>;

  return (
    <div className="space-y-4 rounded-2xl border border-navy/15 bg-softgray/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-navy/10 pb-2.5">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-gold-dark" />
          <h4 className="text-sm font-extrabold text-navy-deep">Catatan Pembayaran & Nota Digital</h4>
        </div>
        {summary && (
          <span className="rounded-full bg-navy/10 px-3 py-0.5 text-[11px] font-extrabold text-navy-deep">
            {summary.status === 'paid' ? 'LUNAS' : summary.status === 'partial' ? 'CICILAN' : 'BELUM BAYAR'}
          </span>
        )}
      </div>

      {msg && (
        <div className={`rounded-xl px-3 py-2 text-xs font-semibold ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-navy/10 bg-white p-3">
          <p className="text-[11px] text-navy/60">Total Tagihan</p>
          <p className="text-sm font-extrabold text-navy-deep">{rp(summary?.total_fee || 0)}</p>
          <div className="mt-2 flex gap-1.5">
            <input type="number" value={feeInput} onChange={(e) => setFeeInput(e.target.value)} placeholder="Mis. 1000000" className="w-full rounded-lg border border-navy/20 px-2 py-1 text-xs" />
            <button type="button" disabled={saving} onClick={saveFee} className="rounded-lg bg-navy px-2.5 py-1 text-xs font-bold text-white">Set</button>
          </div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
          <p className="text-[11px] text-emerald-800">Sudah Dibayar</p>
          <p className="text-sm font-extrabold text-emerald-900">{rp(summary?.total_paid || 0)}</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
          <p className="text-[11px] text-amber-800">Sisa Kekurangan</p>
          <p className="text-sm font-extrabold text-amber-950">{rp(summary?.remaining_balance || 0)}</p>
          {summary && summary.receipts.length > 0 && (
            <a href={waHref} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white">
              <Send className="h-3 w-3" /> Kirim WA
            </a>
          )}
        </div>
      </div>

      <form onSubmit={submitReceipt} className="space-y-2.5 rounded-xl border border-navy/10 bg-white p-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-extrabold text-navy-deep">Input Item Pembayaran</p>
          <button type="button" onClick={() => setItems([...items, { name: '', amount: 0 }])} className="inline-flex items-center gap-1 rounded-lg bg-softgray px-2 py-1 text-[11px] font-bold text-navy">
            <Plus className="h-3 w-3" /> Tambah Item
          </button>
        </div>
        {items.map((it, idx) => (
          <div key={idx} className="flex gap-2">
            <input type="text" required value={it.name} onChange={(e) => { const n = [...items]; n[idx].name = e.target.value; setItems(n); }} placeholder="Nama item (mis. Baju Seragam)" className="flex-1 rounded-lg border border-navy/20 px-2.5 py-1.5 text-xs" />
            <input type="number" required min={1000} value={it.amount || ''} onChange={(e) => { const n = [...items]; n[idx].amount = Number(e.target.value); setItems(n); }} placeholder="Nominal" className="w-32 rounded-lg border border-navy/20 px-2.5 py-1.5 text-xs font-semibold" />
            {items.length > 1 && (
              <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="p-1 text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
            )}
          </div>
        ))}
        <div className="grid gap-2 sm:grid-cols-2">
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="rounded-lg border border-navy/20 px-2.5 py-1.5 text-xs font-semibold">
            <option value="Tunai di Sekolah">Tunai di Sekolah</option>
            <option value="Transfer Bank">Transfer Bank</option>
          </select>
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Catatan (opsional)" className="rounded-lg border border-navy/20 px-2.5 py-1.5 text-xs" />
        </div>
        <div className="flex items-center justify-between border-t border-navy/10 pt-2">
          <span className="text-xs font-bold">Total Nota: {rp(draftTotal)}</span>
          <button type="submit" disabled={saving || draftTotal <= 0} className="inline-flex items-center gap-1 rounded-xl bg-gold px-3.5 py-1.5 text-xs font-extrabold text-navy-deep disabled:opacity-50">
            <CheckCircle2 className="h-3.5 w-3.5" /> Simpan Nota
          </button>
        </div>
      </form>

      {summary && summary.receipts.length > 0 && (
        <div className="space-y-2">
          {summary.receipts.map((r) => (
            <div key={r.id} className="rounded-xl border border-navy/10 bg-white p-3 text-xs">
              <div className="flex items-center justify-between border-b border-navy/10 pb-1.5">
                <span className="font-extrabold text-navy-deep">#{r.receipt_number} - {r.payment_method}</span>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-emerald-700">{rp(r.total_amount)}</span>
                  <button type="button" onClick={() => delReceipt(r.id)} className="text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
              {r.items.map((it, i) => (
                <div key={i} className="mt-1 flex justify-between text-navy/80">
                  <span>- {it.name}</span>
                  <span>{rp(it.amount)}</span>
                </div>
              ))}
              <p className="mt-1.5 text-[10px] text-navy/50">Diterima oleh: {r.received_by}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
