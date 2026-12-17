import { useMemo, useState } from 'react';
import { adminApi } from '../../lib/adminApi';

/**
 * Bookings with their charge and payments. The owner sets what a booking costs,
 * records bank transfers against it, and prints a receipt for each payment.
 */

const STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'];
const naira = (kobo) => '₦' + ((Number(kobo) || 0) / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 });
const when = (value) => (value ? new Date(value).toLocaleString('en-NG') : '—');
const errText = (e) => e?.message || 'Something went wrong. Please try again.';

export default function BookingsManager({ bookings, services, payments, unavailable, saveStatus, refresh, onReceipt }) {
  const [openId, setOpenId] = useState(null);
  const [chargeDraft, setChargeDraft] = useState({});
  const [form, setForm] = useState({ amount: '', senderName: '', bank: '', reference: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const paymentsByBooking = useMemo(() => {
    const map = {};
    for (const p of payments || []) {
      if (!p.booking_id) continue;
      (map[p.booking_id] ||= []).push(p);
    }
    return map;
  }, [payments]);

  const serviceName = (id) => services.find((s) => s.id === id)?.name || 'Service';

  function openForm(b, paidKobo) {
    const balance = Math.max(0, (b.charge_kobo || 0) - paidKobo);
    setOpenId(b.id);
    setMsg('');
    setForm({ amount: balance ? String(balance / 100) : '', senderName: '', bank: '', reference: '', note: '' });
  }

  async function saveCharge(b) {
    const value = chargeDraft[b.id];
    if (value === undefined || value === '') return;
    setBusy(true);
    setMsg('');
    try {
      await adminApi.mutate('bookings', 'update', { id: b.id, values: { charge: Number(value) } });
      setChargeDraft((d) => ({ ...d, [b.id]: undefined }));
      setMsg('Booking amount saved.');
      refresh();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function recordPayment(e, b) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      const result = await adminApi.recordBookingPayment({
        booking_id: b.id,
        amount: Number(form.amount),
        sender_name: form.senderName,
        bank: form.bank,
        transfer_reference: form.reference,
        note: form.note,
      });
      setMsg(`Payment recorded. Receipt ${result.receipt_number || ''} issued.`);
      setOpenId(null);
      refresh();
    } catch (err) {
      setMsg(errText(err));
    } finally {
      setBusy(false);
    }
  }

  if (unavailable) {
    return <p className="muted">Bookings are unavailable; see the dashboard warning.</p>;
  }

  return (
    <div className="dash-stack">
      {msg && <div className="dash-alert ok" role="status">{msg}</div>}
      <div className="table-wrap">
        <table className="dash-table">
          <thead>
            <tr>
              <th>Customer</th><th>Service</th><th>When</th><th>Status</th>
              <th>Charge</th><th>Paid</th><th>Balance</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {bookings.map((b) => {
              const list = paymentsByBooking[b.id] || [];
              const paid = list.filter((p) => p.status === 'successful').reduce((a, p) => a + (p.amount_kobo || 0), 0);
              const balance = Math.max(0, (b.charge_kobo || 0) - paid);
              const draft = chargeDraft[b.id];
              return (
                <FragmentRow key={b.id}>
                  <tr>
                    <td>{b.customer_name || b.customer_phone || '—'}</td>
                    <td>{serviceName(b.service_id)}</td>
                    <td>{when(b.scheduled_at)}</td>
                    <td>
                      <select className="dash-select" aria-label="Booking status" value={b.status || 'pending'} onChange={(e) => saveStatus('bookings', b.id, e.target.value)}>
                        {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input
                          className="dash-input"
                          aria-label="Charge in naira"
                          inputMode="decimal"
                          style={{ width: 110 }}
                          value={draft !== undefined ? draft : String((b.charge_kobo || 0) / 100)}
                          onChange={(e) => setChargeDraft((d) => ({ ...d, [b.id]: e.target.value }))}
                        />
                        {draft !== undefined && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => saveCharge(b)}>Save</button>}
                      </div>
                    </td>
                    <td>{naira(paid)}</td>
                    <td>{naira(balance)}</td>
                    <td>
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => (openId === b.id ? setOpenId(null) : openForm(b, paid))}>
                        {openId === b.id ? 'Close' : 'Record transfer'}
                      </button>
                    </td>
                  </tr>
                  {list.length > 0 && (
                    <tr>
                      <td colSpan={8} className="muted small">
                        {list.map((p) => (
                          <span key={p.id} style={{ marginRight: 12 }}>
                            {naira(p.amount_kobo)} · {String(p.status || '').replaceAll('_', ' ')}
                            {p.receipt_number ? ` · ${p.receipt_number}` : ''}
                            {p.status === 'successful' && (
                              <button type="button" className="btn btn-ghost" style={{ marginLeft: 6 }} onClick={() => onReceipt(p)}>Receipt</button>
                            )}
                          </span>
                        ))}
                      </td>
                    </tr>
                  )}
                  {openId === b.id && (
                    <tr>
                      <td colSpan={8}>
                        <form className="dash-form" onSubmit={(e) => recordPayment(e, b)}>
                          <label>Amount received (₦)<input required inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
                          <label>Sender name on the transfer<input required maxLength={120} value={form.senderName} onChange={(e) => setForm({ ...form, senderName: e.target.value })} /></label>
                          <label>Bank the transfer came from<input required maxLength={120} value={form.bank} onChange={(e) => setForm({ ...form, bank: e.target.value })} /></label>
                          <label>Transfer reference / narration<input required maxLength={120} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></label>
                          <label>Note (optional)<input maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
                          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Recording…' : 'Record payment and issue receipt'}</button>
                        </form>
                      </td>
                    </tr>
                  )}
                </FragmentRow>
              );
            })}
            {!bookings.length && <tr><td colSpan={8} className="muted">No bookings</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FragmentRow({ children }) {
  return <>{children}</>;
}
