-- RAW HAIRS - bookings as payable records, bank-transfer-only payment flow,
-- printable receipts, and bank details for customers.
--
-- Decisions (2026-12-17):
--   * Bank transfer is the only payment route for the demo. Paystack routes
--     and the webhook are kept in the code but switched off in the UI.
--   * Every payment is confirmed by the owner (or a service-role caller)
--     before it counts. Nothing is marked paid automatically.
--   * A payment can belong to an order OR a booking (never neither).
--   * Each confirmed payment gets a sequential receipt number.

-- ---------------------------------------------------------------------------
-- 1) Schema changes
-- ---------------------------------------------------------------------------
alter table public.payments alter column order_id drop not null;

alter table public.payments
  add column if not exists booking_id uuid references public.bookings(id) on delete restrict,
  add column if not exists receipt_number text unique,
  add column if not exists receipt_issued_at timestamptz;

alter table public.payments drop constraint if exists payments_target_check;
alter table public.payments
  add constraint payments_target_check check (order_id is not null or booking_id is not null);

create index if not exists payments_booking_idx on public.payments(booking_id);

-- Amount the customer is charged for the booking (service price plus any
-- agreed extras), in kobo. Set by the owner; defaults from the service price.
alter table public.bookings
  add column if not exists charge_kobo bigint not null default 0 check (charge_kobo >= 0);

update public.bookings b
   set charge_kobo = round(s.price * 100)::bigint
  from public.services s
 where s.id = b.service_id
   and b.charge_kobo = 0
   and s.price is not null;

-- ---------------------------------------------------------------------------
-- 2) Receipt numbering
-- ---------------------------------------------------------------------------
create sequence if not exists public.receipt_number_seq;

create or replace function public.assign_receipt_number(p_payment_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.payments
     set receipt_number = 'RH-' || lpad(nextval('public.receipt_number_seq')::text, 6, '0'),
         receipt_issued_at = now()
   where id = p_payment_id
     and receipt_number is null;
end $$;
revoke all on function public.assign_receipt_number(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Public bank details (read by the checkout and booking screens)
-- ---------------------------------------------------------------------------
create or replace function public.public_bank_details()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'bank_name', nullif(settings->>'bank_name', ''),
      'account_name', nullif(settings->>'account_name', ''),
      'account_number', nullif(settings->>'account_number', '')
    )
    from public.store_settings
    where id = 'default'
  ), '{}'::jsonb);
$$;
revoke all on function public.public_bank_details() from public;
grant execute on function public.public_bank_details() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4) Customer submits a transfer for their booking
-- ---------------------------------------------------------------------------
create or replace function public.submit_booking_transfer(
  p_booking_id uuid,
  p_sender_name text,
  p_bank text,
  p_transfer_reference text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_booking public.bookings;
  v_payment public.payments;
begin
  if v_user is null then
    return jsonb_build_object('ok', false, 'error', 'sign_in_required');
  end if;

  select * into v_booking from public.bookings where id = p_booking_id;
  if not found or v_booking.customer_id is distinct from v_user then
    return jsonb_build_object('ok', false, 'error', 'not_your_booking');
  end if;
  if v_booking.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'booking_cancelled');
  end if;
  if v_booking.charge_kobo <= 0 then
    return jsonb_build_object('ok', false, 'error', 'amount_not_set');
  end if;
  if coalesce(trim(p_sender_name), '') = '' or coalesce(trim(p_bank), '') = ''
     or coalesce(trim(p_transfer_reference), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'missing_details');
  end if;

  if exists (
    select 1 from public.payments
     where booking_id = p_booking_id
       and status in ('awaiting_verification', 'successful')
  ) then
    return jsonb_build_object('ok', false, 'error', 'already_submitted');
  end if;

  insert into public.payments (booking_id, payment_method, status, amount_kobo, currency, reference,
                               provider, provider_response)
  values (
    p_booking_id, 'bank_transfer', 'awaiting_verification', v_booking.charge_kobo, 'NGN',
    'BOOK-' || substr(replace(p_booking_id::text, '-', ''), 1, 12) || '-' ||
      substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
    trim(p_bank),
    jsonb_build_object(
      'sender_name', trim(p_sender_name),
      'bank', trim(p_bank),
      'transfer_reference', trim(p_transfer_reference),
      'submitted_at', now()
    )
  )
  returning * into v_payment;

  return jsonb_build_object('ok', true, 'payment_id', v_payment.id, 'status', 'awaiting_verification');
end $$;
revoke all on function public.submit_booking_transfer(uuid, text, text, text) from public;
grant execute on function public.submit_booking_transfer(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5) Owner records a transfer they have already checked in their bank
--    (for example a transfer the customer made without using the form).
-- ---------------------------------------------------------------------------
create or replace function public.admin_record_booking_payment(
  p_booking_id uuid,
  p_amount_kobo bigint,
  p_sender_name text,
  p_bank text,
  p_transfer_reference text,
  p_note text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text := coalesce(auth.jwt() ->> 'role', '');
  v_booking public.bookings;
  v_payment public.payments;
begin
  if v_role <> 'service_role' and not (select public.is_raw_hairs_owner()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'booking_not_found');
  end if;
  if v_booking.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'booking_cancelled');
  end if;
  if p_amount_kobo is null or p_amount_kobo <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_amount');
  end if;
  if coalesce(trim(p_sender_name), '') = '' or coalesce(trim(p_bank), '') = ''
     or coalesce(trim(p_transfer_reference), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'missing_details');
  end if;

  insert into public.payments (booking_id, payment_method, status, amount_kobo, currency, reference,
                               provider, provider_response, verified_by, verified_at)
  values (
    p_booking_id, 'bank_transfer', 'successful', p_amount_kobo, 'NGN',
    'BOOKPAY-' || substr(replace(p_booking_id::text, '-', ''), 1, 12) || '-' ||
      substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
    trim(p_bank),
    jsonb_build_object(
      'sender_name', trim(p_sender_name),
      'bank', trim(p_bank),
      'transfer_reference', trim(p_transfer_reference),
      'admin_note', nullif(trim(coalesce(p_note, '')), ''),
      'recorded_by_owner', true,
      'recorded_at', now()
    ),
    auth.uid(),
    now()
  )
  returning * into v_payment;

  perform public.assign_receipt_number(v_payment.id);

  if v_booking.status = 'pending' then
    update public.bookings set status = 'confirmed' where id = p_booking_id;
  end if;

  select * into v_payment from public.payments where id = v_payment.id;
  return jsonb_build_object('ok', true, 'payment_id', v_payment.id, 'receipt_number', v_payment.receipt_number);
end $$;
revoke all on function public.admin_record_booking_payment(uuid, bigint, text, text, text, text) from public;
grant execute on function public.admin_record_booking_payment(uuid, bigint, text, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6) Booking charge: new bookings take the service price; the RPC keeps the
--    same validation and slot rules as Phase 5.
-- ---------------------------------------------------------------------------
create or replace function public.create_booking(
  p_service_id uuid,
  p_scheduled_at timestamptz,
  p_customer_name text,
  p_customer_phone text,
  p_notes text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_service public.services;
  v_conflict boolean;
  v_id uuid;
begin
  if v_user is null then
    return jsonb_build_object('ok', false, 'error', 'sign_in_required');
  end if;
  if p_scheduled_at is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_time');
  end if;
  if p_scheduled_at < now() + interval '1 hour' then
    return jsonb_build_object('ok', false, 'error', 'booking_too_soon');
  end if;
  if p_scheduled_at > now() + interval '90 days' then
    return jsonb_build_object('ok', false, 'error', 'booking_too_far');
  end if;
  if coalesce(trim(p_customer_name), '') = '' or coalesce(trim(p_customer_phone), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'missing_details');
  end if;

  select * into v_service from public.services
   where id = p_service_id and is_active;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'service_unavailable');
  end if;

  select exists(
    select 1 from public.bookings b
     where b.service_id = p_service_id
       and b.status in ('pending', 'confirmed')
       and b.scheduled_at < p_scheduled_at
             + make_interval(mins => coalesce(v_service.duration_minutes, 60) + 30)
       and b.scheduled_at > p_scheduled_at
             - make_interval(mins => coalesce(v_service.duration_minutes, 60) + 30)
  ) into v_conflict;
  if v_conflict then
    return jsonb_build_object('ok', false, 'error', 'slot_taken');
  end if;

  insert into public.bookings
    (customer_id, service_id, customer_name, customer_phone, scheduled_at, status, notes, charge_kobo)
  values
    (v_user, p_service_id, trim(p_customer_name), trim(p_customer_phone),
     p_scheduled_at, 'pending', nullif(trim(coalesce(p_notes, '')), ''),
     coalesce(round(v_service.price * 100)::bigint, 0))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'booking_id', v_id, 'scheduled_at', p_scheduled_at);
end $$;
revoke all on function public.create_booking(uuid, timestamptz, text, text, text) from public;
grant execute on function public.create_booking(uuid, timestamptz, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7) Owner confirms or rejects a bank transfer. Handles both order payments
--    (original behaviour, unchanged) and booking payments (new).
-- ---------------------------------------------------------------------------
create or replace function public.admin_confirm_bank_transfer(p_payment_id uuid, p_confirmed boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text := coalesce(auth.jwt() ->> 'role', '');
  v_payment public.payments;
  v_order public.orders;
  v_booking public.bookings;
begin
  if v_role <> 'service_role' and not (select public.is_raw_hairs_owner()) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  select * into v_payment from public.payments
   where id = p_payment_id and payment_method = 'bank_transfer'
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'payment_not_found');
  end if;
  if v_payment.status <> 'awaiting_verification' then
    return jsonb_build_object('ok', false, 'error', 'payment_not_pending_verification');
  end if;

  -- Booking payment
  if v_payment.booking_id is not null then
    select * into v_booking from public.bookings where id = v_payment.booking_id for update;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'booking_not_found');
    end if;

    if not p_confirmed then
      update public.payments
         set status = 'failed',
             failure_reason = coalesce(p_note, 'rejected_by_admin'),
             verified_by = auth.uid(), verified_at = now()
       where id = p_payment_id;
      return jsonb_build_object('ok', true, 'result', 'rejected', 'booking_id', v_booking.id);
    end if;

    if v_booking.status = 'cancelled' then
      update public.payments
         set status = 'failed', failure_reason = 'booking_cancelled',
             verified_by = auth.uid(), verified_at = now()
       where id = p_payment_id;
      return jsonb_build_object('ok', false, 'error', 'booking_cancelled');
    end if;

    update public.payments
       set status = 'successful',
           verified_by = auth.uid(),
           verified_at = now(),
           provider_response = coalesce(provider_response, '{}'::jsonb)
             || jsonb_build_object('admin_note', p_note)
     where id = p_payment_id;

    perform public.assign_receipt_number(p_payment_id);

    if v_booking.status = 'pending' then
      update public.bookings set status = 'confirmed' where id = v_booking.id;
    end if;

    return jsonb_build_object('ok', true, 'result', 'confirmed', 'booking_id', v_booking.id);
  end if;

  -- Order payment (unchanged business rules)
  select * into v_order from public.orders
   where id = v_payment.order_id and status = 'awaiting_payment'
   for update;
  if not found then
    update public.payments
       set status = 'failed', failure_reason = 'order_not_awaiting_payment'
     where id = v_payment.id;
    return jsonb_build_object('ok', false, 'error', 'order_not_awaiting_payment');
  end if;

  if p_confirmed then
    update public.payments
       set status = 'successful',
           verified_by = auth.uid(),
           verified_at = now(),
           provider_response = provider_response || jsonb_build_object('admin_note', p_note)
     where id = p_payment_id;

    perform public.assign_receipt_number(p_payment_id);

    update public.products p
       set stock = greatest(0, p.stock - r.qty)
      from (
        select product_id, sum(quantity) as qty
        from public.inventory_reservations
        where order_id = v_order.id and released_at is null
        group by product_id
      ) r
     where p.id = r.product_id;

    update public.inventory_reservations
       set released_at = now()
     where order_id = v_order.id and released_at is null;

    update public.orders
       set status = 'pending_admin_approval', stock_reserved_until = null
     where id = v_order.id;

    return jsonb_build_object('ok', true, 'result', 'confirmed', 'order_id', v_order.id);
  else
    update public.payments
       set status = 'failed',
           failure_reason = coalesce(p_note, 'rejected_by_admin'),
           verified_by = auth.uid(), verified_at = now()
     where id = p_payment_id;
    return jsonb_build_object('ok', true, 'result', 'rejected', 'order_id', v_order.id);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 8) Backfill receipt numbers for payments already marked successful.
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select id from public.payments
     where status = 'successful' and receipt_number is null
     order by created_at
  loop
    perform public.assign_receipt_number(r.id);
  end loop;
end $$;
