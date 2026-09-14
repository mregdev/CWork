import { calculateExperience } from '../experience';
import { effectiveProjectGrades } from './effective-grades';

export async function userExperience(userId: string) {
  const grades = await effectiveProjectGrades(userId);
  return calculateExperience(
    grades.map((grade) => ({
      scope: grade.scope,
      itemId: grade.itemId,
      score: grade.score,
      outcome: grade.outcome,
    })),
  );
}
