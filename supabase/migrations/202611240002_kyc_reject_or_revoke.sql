begin;

create function public.reject_or_revoke_kyc(
  target_profile_id bigint,
  review_action text,
  review_note text,
  reviewed_id_document text,
  reviewed_selfie text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  recipient public.profiles.auth_user_id%type;
  notification_title text;
  notification_message text;
begin
  if not public.is_kyc_reviewer() then
    raise exception 'Administrative approval required' using errcode = '42501';
  end if;

  if review_action = 'reject' then
    update public.profiles
    set kyc_status = 'rejected', kyc_note = review_note
    where id = target_profile_id
      and kyc_status = 'pending'
      and id_document_url is not distinct from reviewed_id_document
      and kyc_selfie_path is not distinct from reviewed_selfie
    returning auth_user_id into recipient;

    notification_title := 'تم رفض طلب التحقق ❌';
    notification_message := 'تم رفض بيانات هويتك. السبب: ' || review_note || '. يمكنك إعادة الإرسال مع تصحيح البيانات.';
  elsif review_action = 'revoke' then
    update public.profiles
    set kyc_status = 'none', kyc_note = null, national_id = null,
        id_document_url = null, kyc_selfie_path = null
    where id = target_profile_id
      and kyc_status = 'verified'
      and id_document_url is not distinct from reviewed_id_document
      and kyc_selfie_path is not distinct from reviewed_selfie
    returning auth_user_id into recipient;

    notification_title := 'تم إلغاء توثيق هويتك ⚠️';
    notification_message := 'تم إلغاء توثيق هويتك من قِبل الإدارة. الملاحظة: ' || review_note || '. يمكنك إعادة تقديم بيانات هويتك.';
  else
    raise exception 'Invalid review action' using errcode = '22023';
  end if;

  if not found then
    raise exception 'The verification request changed. Reload it before reviewing.';
  end if;

  if recipient is not null then
    insert into public.notifications (auth_user_id, title, message, type)
    values (recipient, notification_title, notification_message, 'error');
  end if;
end;
$$;

revoke all on function public.reject_or_revoke_kyc(bigint, text, text, text, text) from public, anon;
grant execute on function public.reject_or_revoke_kyc(bigint, text, text, text, text) to authenticated;

commit;
