import { getDb } from './db';

export function adminActivity(adminId: string, action: string, targetId: string | null, detail: string) {
  return getDb().prepare(`INSERT INTO admin_activity(id,admin_id,action,target_id,detail,created_at)
    VALUES (?,?,?,?,?,?)`).bind(crypto.randomUUID(), adminId, action, targetId, detail, new Date().toISOString());
}
