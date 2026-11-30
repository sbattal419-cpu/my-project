begin;

alter table public.profiles add column if not exists kyc_selfie_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kyc-selfies', 'kyc-selfies', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create function public.is_kyc_reviewer()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where auth_user_id = auth.uid() and role = 'admin'
  );
$$;

revoke all on function public.is_kyc_reviewer() from public, anon;
grant execute on function public.is_kyc_reviewer() to authenticated;

create policy "Upload own KYC selfie" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'kyc-selfies' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Review KYC documents and selfies" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('kyc-selfies', 'id-documents')
    and (select public.is_kyc_reviewer())
  );

create function public.guard_kyc_selfie_review()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' then
    if tg_op = 'INSERT' then
      if new.role::text = 'admin' or new.kyc_status = 'verified' then
        raise exception 'Administrative approval required' using errcode = '42501';
      end if;
    else
      if old.role is distinct from new.role then
        raise exception 'Role changes require administrative access' using errcode = '42501';
      end if;
      if new.kyc_status = 'verified' and (
        old.kyc_status is distinct from new.kyc_status
        or old.kyc_selfie_path is distinct from new.kyc_selfie_path
        or old.id_document_url is distinct from new.id_document_url
        or old.national_id is distinct from new.national_id
        or old.full_name is distinct from new.full_name
        or old.auth_user_id is distinct from new.auth_user_id
      ) and not public.is_kyc_reviewer() then
        raise exception 'Administrative approval required' using errcode = '42501';
      end if;
    end if;
  end if;

  if new.kyc_selfie_path is not null and (
    new.auth_user_id is null or
    pg_catalog.split_part(new.kyc_selfie_path, '/', 1) <> new.auth_user_id::text or
    not exists (
      select 1 from storage.objects
      where bucket_id = 'kyc-selfies' and name = new.kyc_selfie_path
    )
  ) then
    raise exception 'Selfie is not available for this account';
  end if;

  -- Existing verified profiles may keep their old status until they submit a selfie.
  -- New approvals must include both documents.
  if new.kyc_status = 'verified' and
    (tg_op = 'INSERT' or old.kyc_status is distinct from new.kyc_status) and
    (new.id_document_url is null or new.kyc_selfie_path is null) then
    raise exception 'Identity document and selfie are required for approval';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_kyc_selfie_review() from public;
create trigger guard_kyc_selfie_review
before insert or update on public.profiles
for each row execute function public.guard_kyc_selfie_review();

create function public.approve_kyc_with_selfie(
  target_profile_id bigint,
  reviewed_id_document text,
  reviewed_selfie text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_kyc_reviewer() then
    raise exception 'Administrative approval required' using errcode = '42501';
  end if;

  update public.profiles
  set kyc_status = 'verified', kyc_note = null
  where id = target_profile_id
    and kyc_status = 'pending'
    and id_document_url = reviewed_id_document
    and kyc_selfie_path = reviewed_selfie
    and pg_catalog.split_part(
      pg_catalog.split_part(reviewed_id_document, '/id-documents/', 2), '/', 1
    ) = auth_user_id::text
    and exists (
      select 1 from storage.objects
      where bucket_id = 'id-documents'
        and name = pg_catalog.split_part(reviewed_id_document, '/id-documents/', 2)
    );

  if not found then
    raise exception 'The verification request changed. Reload it before approving.';
  end if;
end;
$$;

revoke all on function public.approve_kyc_with_selfie(bigint, text, text) from public, anon;
grant execute on function public.approve_kyc_with_selfie(bigint, text, text) to authenticated;

create function public.require_kyc_selfie_for_right()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    join storage.objects selfie on selfie.bucket_id = 'kyc-selfies' and selfie.name = p.kyc_selfie_path
    where p.auth_user_id = new.auth_user_id
      and p.kyc_status = 'verified'
      and p.id_document_url is not null
  ) then
    raise exception 'Identity and selfie approval is required to register a right' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.require_kyc_selfie_for_right() from public;
create trigger require_kyc_selfie_for_right
before insert on public."Rights"
for each row execute function public.require_kyc_selfie_for_right();

commit;
