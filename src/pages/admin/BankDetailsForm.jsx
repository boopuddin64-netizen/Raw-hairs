import { useEffect, useState } from 'react';
import { adminApi } from '../../lib/adminApi';
import { fetchBankDetails } from '../../lib/checkout';

/** Owner sets the bank account customers pay into. Shown on checkout and booking. */
export default function BankDetailsForm() {
  const [form, setForm] = useState({ bank_name: '', account_name: '', account_number: '' });
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    fetchBankDetails().then((d) => {
      if (!live) return;
      setForm({ bank_name: d?.bank_name || '', account_name: d?.account_name || '', account_number: d?.account_number || '' });
      setLoaded(true);
    });
    return () => { live = false; };
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    try {
      await adminApi.saveBankDetails(form);
      setMsg('Bank details saved. Customers will see them at checkout.');
    } catch (err) {
      setMsg(err.message || 'Bank details could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="dash-form" onSubmit={save} style={{ marginTop: 16 }}>
      <h3>Bank transfer details</h3>
      <p className="muted small">Customers see these when they pay by transfer. Leave blank until the account is ready.</p>
      <label>Bank name<input value={form.bank_name} disabled={!loaded} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} /></label>
      <label>Account name<input value={form.account_name} disabled={!loaded} onChange={(e) => setForm({ ...form, account_name: e.target.value })} /></label>
      <label>Account number (10 digits)<input inputMode="numeric" maxLength={10} value={form.account_number} disabled={!loaded} onChange={(e) => setForm({ ...form, account_number: e.target.value })} /></label>
      <button className="btn" type="submit" disabled={busy || !loaded}>{busy ? 'Saving…' : 'Save bank details'}</button>
      {msg && <p className="muted">{msg}</p>}
    </form>
  );
}
