-- Keep historical financial attachments and their read policies intact.
-- Prevent direct client writes even if older permissive policies remain.
-- This migration does not delete objects, buckets, or transaction records.
drop policy if exists proofs_insert_owner on storage.objects;
drop policy if exists proofs_delete_owner_or_admin on storage.objects;

create policy proofs_no_client_insert on storage.objects
  as restrictive for insert to public with check (bucket_id <> 'proofs');
create policy proofs_no_client_update on storage.objects
  as restrictive for update to public
  using (bucket_id <> 'proofs') with check (bucket_id <> 'proofs');
create policy proofs_no_client_delete on storage.objects
  as restrictive for delete to public using (bucket_id <> 'proofs');

drop policy if exists transaction_proofs_insert on public.transaction_proofs;
create policy transaction_proofs_no_client_insert on public.transaction_proofs
  as restrictive for insert to public with check (false);
