ALTER TABLE users ADD COLUMN profile_badge TEXT CHECK (profile_badge IN ('staff', 'admin'));

PRAGMA optimize;
