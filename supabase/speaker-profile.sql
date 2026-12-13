-- Speaker profiles: one private row per signed-in user, plus a private file bucket.
-- Only the owner can read or change their row. If the owner switches "share" on, other members
-- of the same firm can read that row (bio and topics only; files stay private to the owner).
create table if not exists speaker_profiles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  firm_id     text not null references firms(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  shared      boolean not null default false,
  updated_at  timestamptz not null default now()
);
alter table speaker_profiles enable row level security;

drop policy if exists "Owner manages own speaker profile" on speaker_profiles;
create policy "Owner manages own speaker profile" on speaker_profiles
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from firm_members fm where fm.user_id = auth.uid() and fm.firm_id = speaker_profiles.firm_id)
  );

drop policy if exists "Firm members read shared speaker profiles" on speaker_profiles;
create policy "Firm members read shared speaker profiles" on speaker_profiles
  for select to authenticated
  using (
    shared
    and exists (select 1 from firm_members fm where fm.user_id = auth.uid() and fm.firm_id = speaker_profiles.firm_id)
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('speaker-files', 'speaker-files', false, 5242880,
  array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Owner reads own speaker files" on storage.objects;
create policy "Owner reads own speaker files" on storage.objects for select to authenticated
  using (bucket_id = 'speaker-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Owner adds own speaker files" on storage.objects;
create policy "Owner adds own speaker files" on storage.objects for insert to authenticated
  with check (bucket_id = 'speaker-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Owner updates own speaker files" on storage.objects;
create policy "Owner updates own speaker files" on storage.objects for update to authenticated
  using (bucket_id = 'speaker-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Owner deletes own speaker files" on storage.objects;
create policy "Owner deletes own speaker files" on storage.objects for delete to authenticated
  using (bucket_id = 'speaker-files' and (storage.foldername(name))[1] = auth.uid()::text);

-- Private per-user data that must follow the person across devices (e.g. writing style). Owner only.
create table if not exists user_private (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  firm_id     text not null references firms(id) on delete cascade,
  data        jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
alter table user_private enable row level security;
drop policy if exists "Owner manages own private data" on user_private;
create policy "Owner manages own private data" on user_private
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from firm_members fm where fm.user_id = auth.uid() and fm.firm_id = user_private.firm_id)
  );
