ALTER TABLE users ADD COLUMN profile_staff INTEGER NOT NULL DEFAULT 0 CHECK (profile_staff IN (0, 1));
ALTER TABLE users ADD COLUMN profile_admin INTEGER NOT NULL DEFAULT 0 CHECK (profile_admin IN (0, 1));

UPDATE users SET profile_staff = 1 WHERE profile_badge = 'staff';
UPDATE users SET profile_admin = 1 WHERE profile_badge = 'admin';

PRAGMA optimize;
