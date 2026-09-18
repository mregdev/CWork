const ARCHIVE_DELETE_URL = 'http://127.0.0.1:43142/storage/delete';
const PISCINE_ARCHIVES_DELETE_URL = 'http://127.0.0.1:43142/storage/delete-piscine-users';
const USER_ARCHIVES_DELETE_URL = 'http://127.0.0.1:43142/storage/delete-users';

/** Remove the runner-side archive when the matching database write fails.
 * Cleanup is best-effort and must never hide the original submission error. */
export async function discardEvaluationArchive(
  userId: string,
  projectId: string,
  attemptId: string,
): Promise<void> {
  await deleteEvaluationArchive(userId, projectId, attemptId);
}

/** Delete one immutable runner archive. The boolean result lets retention
 * cleanup remove its database pointer only after disk cleanup succeeded. */
export async function deleteEvaluationArchive(
  userId: string,
  projectId: string,
  attemptId: string,
): Promise<boolean> {
  try {
    const response = await fetch(ARCHIVE_DELETE_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-cwork-runner': 'local-site-v1',
      },
      body: JSON.stringify({ userId, scope: 'piscine', projectId, attemptId }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) {
      console.error('Orphan evaluation archive cleanup was rejected:', response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Orphan evaluation archive cleanup failed:', error);
    return false;
  }
}

export async function discardPiscineArchives(userIds: string[]): Promise<boolean> {
  const chunks = Array.from(
    { length: Math.ceil(userIds.length / 200) },
    (_, index) => userIds.slice(index * 200, (index + 1) * 200),
  );
  try {
    for (const chunk of chunks) {
      const response = await fetch(PISCINE_ARCHIVES_DELETE_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-cwork-runner': 'local-site-v1',
        },
        body: JSON.stringify({ userIds: chunk }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`Runner returned ${response.status}.`);
    }
    return true;
  } catch (error) {
    console.error('Piscine archive cleanup failed:', error);
    return false;
  }
}

export async function discardUserArchives(userId: string): Promise<boolean> {
  try {
    const response = await fetch(USER_ARCHIVES_DELETE_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-cwork-runner': 'local-site-v1',
      },
      body: JSON.stringify({ userIds: [userId] }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Runner returned ${response.status}.`);
    return true;
  } catch (error) {
    console.error('User archive cleanup failed:', error);
    return false;
  }
}
