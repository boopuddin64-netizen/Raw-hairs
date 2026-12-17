import { useEffect, useState } from 'react';
import { fetchBankDetails, submitBookingTransfer, formatKobo, checkoutErrorMessage } from '../lib/checkout';

/** Bank account the customer pays into. Shows a clear message until the owner sets it. */
export function BankDetails({ amountKobo, reference }) {
  const [details, setDetails] = useState(null);

  useEffect(() => {
    let live = true;
    fetchBankDetails().then((d) => { if (live) setDetails(d || {}); });
    return () => { live = false; };
  }, []);

  const ready = details && details.bank_name && details.account_number;

  return (
    <div className="bank-details" role="status">
      <p><strong>Pay by bank transfer</strong></p>
      {amountKobo != null && <p className="small">Amount: <strong>{formatKobo(amountKobo)}</strong></p>}
      {details == null && <p className="muted small">Loading bank details…</p>}
      {details && !ready && (
        <p className="muted small">Our bank details will be shared with you by the team. Please contact RAW HAIRS on WhatsApp.</p>
      )}
      {ready && (
        <ul className="small" style={{ listStyle: 'none', padding: 0, margin: '8px 0', display: 'grid', gap: 4 }}>
          <li><strong>Bank:</strong> {details.bank_name}</li>
          <li><strong>Account name:</strong> {details.account_name || '—'}</li>
          <li><strong>Account number:</strong> {details.account_number}</li>
          {reference && <li><strong>Narration:</strong> {reference}</li>}
        </ul>
      )}
    </div>
  );
}

/** Customer tells us about a transfer they made for their booking. */
export function BookingTransferForm({ bookingId, amountKobo, onDone }) {
  const [form, setForm] = useState({ senderName: '', bank: '', transferReference: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await submitBookingTransfer(bookingId, form);
      setSent(true);
      onDone?.();
    } catch (err) {
      setError(checkoutErrorMessage(err.code));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="notice" role="status">
        <p><strong>Transfer received.</strong> We will confirm it and send you your receipt.</p>
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 12 }}>
      <BankDetails amountKobo={amountKobo} reference={bookingId ? `BOOK-${bookingId.slice(0, 8).toUpperCase()}` : null} />
      <form className="stack" onSubmit={submit} style={{ gap: 12 }}>
        <div className="field"><label htmlFor="t-n">Sender name on the transfer</label><input id="t-n" required value={form.senderName} onChange={set('senderName')} /></div>
        <div className="field"><label htmlFor="t-b">Bank you transferred from</label><input id="t-b" required value={form.bank} onChange={set('bank')} /></div>
        <div className="field"><label htmlFor="t-r">Transfer reference / narration</label><input id="t-r" required value={form.transferReference} onChange={set('transferReference')} /></div>
        {error && <div className="notice auth-error" role="alert">{error}</div>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit transfer details'}</button>
      </form>
    </div>
  );
}
