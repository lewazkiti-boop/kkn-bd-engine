-- Tender documents: one private bucket shared by the firm. Folder = firm id, so only firm members can reach a file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tender-files', 'tender-files', false, 26214400,
  array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = 26214400, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Firm reads tender files" on storage.objects;
create policy "Firm reads tender files" on storage.objects for select to authenticated
  using (bucket_id = 'tender-files' and exists (select 1 from firm_members fm where fm.user_id = auth.uid() and fm.firm_id::text = (storage.foldername(name))[1]));
drop policy if exists "Firm adds tender files" on storage.objects;
create policy "Firm adds tender files" on storage.objects for insert to authenticated
  with check (bucket_id = 'tender-files' and exists (select 1 from firm_members fm where fm.user_id = auth.uid() and fm.firm_id::text = (storage.foldername(name))[1]));
drop policy if exists "Firm deletes tender files" on storage.objects;
create policy "Firm deletes tender files" on storage.objects for delete to authenticated
  using (bucket_id = 'tender-files' and exists (select 1 from firm_members fm where fm.user_id = auth.uid() and fm.firm_id::text = (storage.foldername(name))[1]));
