-- RAW HAIRS - security fixes and customer-visible booking payment status (2026-12-18)
--
-- 1) The booking payment RPCs were executable by anonymous callers through the
--    default grants. Only the server (service role) and the owner-checked
--    admin path should run admin_record_booking_payment; customers may submit
--    their own booking transfer but anonymous callers may not.
revoke execute on function public.admin_record_booking_payment(uuid, bigint, text, text, text, text) from anon, authenticated;
revoke execute on function public.submit_booking_transfer(uuid, text, text, text) from anon;

-- 2) Customers can see the payment status and receipt number of their own bookings.
drop policy if exists "Customers read own booking payments" on public.payments;
create policy "Customers read own booking payments" on public.payments
  for select to authenticated
  using (
    exists (
      select 1 from public.bookings b
       where b.id = payments.booking_id
         and b.customer_id = (select auth.uid())
    )
  );

-- 3) Storefront contact details come from a narrow function, not from a public
--    read of the whole settings row (which also held private sales targets).
create or replace function public.public_store_contact()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'store_name', coalesce(nullif(settings->>'store_name', ''), 'RAW HAIRS'),
      'support_phone', coalesce(nullif(settings->>'support_phone', ''), nullif(settings->>'whatsapp', '')),
      'support_whatsapp', coalesce(nullif(settings->>'support_whatsapp', ''), nullif(settings->>'whatsapp', '')),
      'support_email', nullif(settings->>'support_email', ''),
      'currency', 'NGN'
    )
    from public.store_settings
    where id = 'default'
  ), '{}'::jsonb);
$$;
revoke all on function public.public_store_contact() from public;
grant execute on function public.public_store_contact() to anon, authenticated;

drop policy if exists "Public reads store settings" on public.store_settings;
