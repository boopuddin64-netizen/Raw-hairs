import { useEffect } from 'react';

/**
 * Printable receipt for one payment. Shown as an overlay in the admin console.
 * Print uses the browser's print dialog, so the client can print or save as PDF.
 */

const naira = (kobo) => '₦' + ((Number(kobo) || 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (value) => (value ? new Date(value).toLocaleString('en-NG') : '—');

export default function ReceiptView({ receipt, storeName, onClose }) {
  const { payment: p, kind, customer, phone, description, scheduled, reference } = receipt;
  const details = p.provider_response && typeof p.provider_response === 'object' ? p.provider_response : {};
  const brand = storeName || 'RAW HAIRS';

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="receipt-overlay" role="dialog" aria-modal="true" aria-label="Payment receipt">
      <div className="receipt-card">
        <header className="receipt-head">
          <h2>{brand}</h2>
          <p>Payment receipt</p>
        </header>

        <dl className="receipt-grid">
          <dt>Receipt no.</dt><dd>{p.receipt_number || 'Not issued yet'}</dd>
          <dt>Date</dt><dd>{when(p.receipt_issued_at || p.verified_at || p.created_at)}</dd>
          <dt>Received from</dt><dd>{customer || '—'}{phone ? ` · ${phone}` : ''}</dd>
          <dt>For</dt><dd>{description}{scheduled ? ` · ${when(scheduled)}` : ''}</dd>
          <dt>Reference</dt><dd>{kind} {String(reference || '').slice(0, 8).toUpperCase()}</dd>
          <dt>Method</dt><dd>Bank transfer{details.bank ? ` (${details.bank})` : ''}</dd>
          <dt>Sender name</dt><dd>{details.sender_name || '—'}</dd>
          <dt>Transfer reference</dt><dd>{details.transfer_reference || '—'}</dd>
          <dt>Status</dt><dd>{String(p.status || '').replaceAll('_', ' ')}</dd>
        </dl>

        <div className="receipt-total">
          <span>Amount received</span>
          <strong>{naira(p.amount_kobo)}</strong>
        </div>

        {details.admin_note && <p className="receipt-note">Note: {details.admin_note}</p>}
        <p className="receipt-foot">Thank you for choosing {brand}. Keep this receipt for your records.</p>

        <div className="receipt-actions">
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print receipt</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
