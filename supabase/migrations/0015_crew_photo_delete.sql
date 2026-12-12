-- Crew can take back a wrong photo (wrong job, a face, a screen) for 24 hours after taking it.
-- After that only the owner can delete, so the job record stays whole.
create policy photos_crew_delete_recent on public.shift_photos for delete
  using (user_id = auth.uid() and taken_at > now() - interval '24 hours');

-- Matching rule for the file itself: crew may remove files in their own folder.
-- (The app removes the row first; a file with no row is never shown or emailed.)
create policy "crew delete own photo files" on storage.objects for delete to authenticated
  using (bucket_id = 'job-photos' and (storage.foldername(name))[1] = auth.uid()::text);
