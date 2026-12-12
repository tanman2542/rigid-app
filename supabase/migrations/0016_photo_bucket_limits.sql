-- The app shrinks every photo to a 1600px JPEG (well under 1 MB), so the bucket refuses
-- anything big or anything that isn't a picture. Stops a stolen login from using it as file storage.
update storage.buckets
   set file_size_limit = 10 * 1024 * 1024,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/heic']
 where id = 'job-photos';
