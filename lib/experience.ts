export type Experience = {
  xp: number;
  level: number;
  levelStartXp: number;
  nextLevelXp: number;
  levelPercent: number;
};

// Keep this module self-contained: it is also loaded by the lightweight
// grading smoke test outside the normal application module graph.
const PISCINE_PROJECT_XP: Readonly<Record<string, number>> = Object.freeze({
  shell00: 150,
  shell01: 250,
  c00: 300,
  c01: 400,
  c02: 500,
  c03: 600,
  c04: 700,
  c05: 800,
  c06: 900,
  c07: 1000,
  c08: 1100,
  c09: 1200,
});

const CURSUS_PROJECT_XP = 3000;
const MAX_REWARDED_SCORE = 125;

type Grade = {
  scope: 'piscine' | 'cursus';
  itemId: string;
  score: number;
  outcome: 'passed' | 'revision';
};

export function projectExperience(scope: Grade['scope'], score: number, itemId?: string) {
  // A validated project earns XP in direct proportion to its displayed grade.
  // Scores above 100 are real bonus work, so keep rewarding them up to the
  // platform-wide 125-point ceiling instead of silently discarding the bonus.
  const safeScore = Math.max(0, Math.min(MAX_REWARDED_SCORE, Math.round(score)));
  if (scope === 'piscine') {
    const maximum = itemId ? PISCINE_PROJECT_XP[itemId] ?? 1000 : 1000;
    return Math.round(maximum * safeScore / 100);
  }
  return Math.round(CURSUS_PROJECT_XP * safeScore / 100);
}

export function calculateExperience(grades: Grade[]): Experience {
  const bestPassed = new Map<string, Grade>();
  for (const grade of grades) {
    if (grade.outcome !== 'passed') continue;
    const key = `${grade.scope}:${grade.itemId}`;
    const current = bestPassed.get(key);
    if (!current || grade.score > current.score) bestPassed.set(key, grade);
  }
  const xp = [...bestPassed.values()].reduce((sum, grade) => sum + projectExperience(grade.scope, grade.score, grade.itemId), 0);
  const level = Math.floor(Math.sqrt(xp / 1000));
  const levelStartXp = level * level * 1000;
  const nextLevelXp = (level + 1) * (level + 1) * 1000;
  const levelPercent = Math.round((xp - levelStartXp) / (nextLevelXp - levelStartXp) * 100);
  return { xp, level, levelStartXp, nextLevelXp, levelPercent };
}
