import { Link, useParams } from 'react-router-dom';
import { policyLinks, INSTAGRAM_URL } from '../data';
import { useSupport, whatsappUrl } from '../lib/useSupport';

// Copy the owner has not supplied yet. Shown neutrally; replace with final wording.
const PENDING = 'This page is being finalised. For any question, message us on WhatsApp or Instagram and we will reply directly.';

export default function Help() {
  const { topic } = useParams();
  const support = useSupport();
  const item = policyLinks.find((p) => p.id === topic) || policyLinks[0];
  const wa = whatsappUrl(support?.support_whatsapp || support?.support_phone);

  return (
    <div className="wrap page" style={{ maxWidth: 680 }}>
      <h1>{item.label}</h1>
      {item.id === 'contact' ? (
        <div style={{ margin: '16px 0', color: 'var(--soft)', display: 'grid', gap: 8 }}>
          {support?.support_phone && <p>Phone / WhatsApp: {support.support_phone}</p>}
          {support?.support_email && <p>Email: {support.support_email}</p>}
          {!support?.support_phone && !support?.support_email && <p>Reach us through the links below.</p>}
          <p>
            {wa && <a href={wa} target="_blank" rel="noreferrer noopener">Message us on WhatsApp</a>}
            {wa && ' · '}
            <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer noopener">Message us on Instagram</a>
          </p>
        </div>
      ) : item.id === 'delivery' ? (
        <div style={{ margin: '16px 0', color: 'var(--soft)', display: 'grid', gap: 10 }}>
          <p>Your delivery fee is shown on your order once your address is confirmed.</p>
          <p>International orders: shipping cost, carrier and timing are agreed with you on WhatsApp before any shipping fee is charged.</p>
        </div>
      ) : (
        <p style={{ margin: '16px 0', color: 'var(--soft)' }}>{PENDING}</p>
      )}
      <div className="trust" style={{ marginTop: 28 }}>
        {policyLinks.filter((p) => p.id !== item.id).map((p) => <Link key={p.id} to={`/help/${p.id}`}>{p.label}</Link>)}
      </div>
    </div>
  );
}
