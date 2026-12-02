-- Avatars bucket goes private: objects are served through the authenticated
-- /api/avatars proxy in the app instead of anonymous public URLs, so avatar
-- files are only readable by organization members.

update storage.buckets set public = false where id = 'avatars';

-- Migrate stored avatar URLs from the public object URL format to the
-- authenticated proxy path. Rows that already use the proxy or external
-- providers (e.g. OAuth profile pictures) are left untouched.
update public.users
set avatar_url = '/api/avatars/' || substring(avatar_url from '/object/public/avatars/(.*)$')
where avatar_url ~ '/object/public/avatars/.+';
