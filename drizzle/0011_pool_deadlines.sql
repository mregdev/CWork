ALTER TABLE project_enrollments ADD COLUMN deadline_at TEXT;

UPDATE project_enrollments
SET deadline_at = strftime('%Y-%m-%dT%H:%M:%SZ', datetime(created_at, '+3 days'))
WHERE scope = 'piscine' AND deadline_at IS NULL;
