ALTER TABLE users ADD COLUMN profile_theme TEXT NOT NULL DEFAULT 'geometric';
ALTER TABLE users ADD COLUMN profile_color TEXT NOT NULL DEFAULT '#087fa3';

PRAGMA optimize;
