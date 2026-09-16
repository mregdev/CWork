import { shellModules } from './shell-curriculum';

export type ProgressStatus =
  | 'locked'
  | 'queued'
  | 'active'
  | 'revision'
  | 'passed';

export type MainMilestone = {
  id: string;
  label: string;
  status: ProgressStatus;
  projects: string[];
  projectStatuses?: Record<string, ProgressStatus>;
};

export type PiscineExercise = {
  id: string;
  title: string;
  file: string;
  files?: string[];
  status: ProgressStatus;
};

export type PiscineModule = {
  track?: 'c' | 'shell';
  automated?: boolean;
  subjectUrl?: string;
  xp?: number;
  durationDays?: number;
  id: string;
  title: string;
  summary: string;
  status: ProgressStatus;
  completed: number;
  total: number;
  currentExercise?: string;
  exercises: PiscineExercise[];
};

function exercises(
  names: Array<[string, string, string[]?]>,
  moduleStatus: ProgressStatus,
): PiscineExercise[] {
  return names.map(([title, file, files], index) => ({
    id: `ex${index.toString().padStart(2, '0')}`,
    title,
    file,
    ...(files ? { files } : {}),
    status: moduleStatus === 'active' ? 'active' : 'locked',
  }));
}

export function cursusProjectId(project: string): string {
  return project.toLocaleLowerCase('en-US').replaceAll(' ', '-').replaceAll('/', '-');
}

export const mainMilestones: MainMilestone[] = [
  {
    id: 'm0',
    label: 'Milestone 0',
    status: 'queued',
    projects: ['Libft'],
  },
  {
    id: 'm1',
    label: 'Milestone 1',
    status: 'locked',
    projects: ['Born2beroot', 'ft_printf', 'get_next_line'],
  },
  {
    id: 'm2',
    label: 'Milestone 2',
    status: 'locked',
    projects: ['FdF', 'fract-ol', 'minitalk', 'pipex', 'push_swap', 'so_long'],
  },
  {
    id: 'm3',
    label: 'Milestone 3',
    status: 'locked',
    projects: ['minishell', 'Philosophers'],
  },
  {
    id: 'm4',
    label: 'Milestone 4',
    status: 'locked',
    projects: [
      'CPP 00',
      'CPP 01',
      'CPP 02',
      'CPP 03',
      'CPP 04',
      'cub3d / miniRT',
      'NetPractice',
    ],
  },
  {
    id: 'm5',
    label: 'Milestone 5',
    status: 'locked',
    projects: [
      'CPP 05',
      'CPP 06',
      'CPP 07',
      'CPP 08',
      'CPP 09',
      'ft_irc / webserv',
      'Inception',
    ],
  },
  {
    id: 'm6',
    label: 'Milestone 6',
    status: 'locked',
    projects: ['ft_transcendence'],
  },
];

export const piscineProjectXp: Readonly<Record<string, number>> = Object.freeze({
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

export const piscineModules: PiscineModule[] = [
  {
    id: 'c00',
    subjectUrl: '/subjects/c00.pdf',
    automated: true,
    title: 'C00',
    summary: 'write, karakterler, döngüler ve sayı yazdırma',
    status: 'active',
    completed: 0,
    total: 8,
    currentExercise: 'Tüm egzersizler açık · ex00’dan başla',
    exercises: exercises([
      ['ft_putchar', 'ft_putchar.c'],
      ['ft_print_alphabet', 'ft_print_alphabet.c'],
      ['ft_print_reverse_alphabet', 'ft_print_reverse_alphabet.c'],
      ['ft_print_numbers', 'ft_print_numbers.c'],
      ['ft_is_negative', 'ft_is_negative.c'],
      ['ft_print_comb', 'ft_print_comb.c'],
      ['ft_print_comb2', 'ft_print_comb2.c'],
      ['ft_putnbr', 'ft_putnbr.c'],
    ], 'active'),
  },
  {
    id: 'c01',
    subjectUrl: '/subjects/c01.pdf',
    automated: true,
    title: 'C01',
    summary: "Pointer'lar, değerler ve int dizileri",
    status: 'locked',
    completed: 0,
    total: 9,
    exercises: exercises([
      ['ft_ft', 'ft_ft.c'],
      ['ft_ultimate_ft', 'ft_ultimate_ft.c'],
      ['ft_swap', 'ft_swap.c'],
      ['ft_div_mod', 'ft_div_mod.c'],
      ['ft_ultimate_div_mod', 'ft_ultimate_div_mod.c'],
      ['ft_putstr', 'ft_putstr.c'],
      ['ft_strlen', 'ft_strlen.c'],
      ['ft_rev_int_tab', 'ft_rev_int_tab.c'],
      ['ft_sort_int_tab', 'ft_sort_int_tab.c'],
    ], 'locked'),
  },
  {
    id: 'c02',
    subjectUrl: '/subjects/c02.pdf',
    automated: true,
    title: 'C02',
    summary: 'String kopyalama ve karakter kontrolleri',
    status: 'locked',
    completed: 0,
    total: 12,
    exercises: exercises([
      ['ft_strcpy', 'ft_strcpy.c'],
      ['ft_strncpy', 'ft_strncpy.c'],
      ['ft_str_is_alpha', 'ft_str_is_alpha.c'],
      ['ft_str_is_numeric', 'ft_str_is_numeric.c'],
      ['ft_str_is_lowercase', 'ft_str_is_lowercase.c'],
      ['ft_str_is_uppercase', 'ft_str_is_uppercase.c'],
      ['ft_str_is_printable', 'ft_str_is_printable.c'],
      ['ft_strupcase', 'ft_strupcase.c'],
      ['ft_strlowcase', 'ft_strlowcase.c'],
      ['ft_strcapitalize', 'ft_strcapitalize.c'],
      ['ft_strlcpy', 'ft_strlcpy.c'],
      ['ft_putstr_non_printable', 'ft_putstr_non_printable.c'],
    ], 'locked'),
  },
  {
    id: 'c03',
    subjectUrl: '/subjects/c03.pdf',
    automated: true,
    title: 'C03',
    summary: 'String karşılaştırma ve birleştirme',
    status: 'locked',
    completed: 0,
    total: 6,
    exercises: exercises([
      ['ft_strcmp', 'ft_strcmp.c'],
      ['ft_strncmp', 'ft_strncmp.c'],
      ['ft_strcat', 'ft_strcat.c'],
      ['ft_strncat', 'ft_strncat.c'],
      ['ft_strstr', 'ft_strstr.c'],
      ['ft_strlcat', 'ft_strlcat.c'],
    ], 'locked'),
  },
  {
    id: 'c04',
    subjectUrl: '/subjects/c04.pdf',
    automated: true,
    title: 'C04',
    summary: 'String, sayı ve taban dönüşümleri',
    status: 'locked',
    completed: 0,
    total: 4,
    exercises: exercises([
      ['ft_strlen', 'ft_strlen.c'],
      ['ft_putstr', 'ft_putstr.c'],
      ['ft_putnbr', 'ft_putnbr.c'],
      ['ft_atoi', 'ft_atoi.c'],
    ], 'locked'),
  },
  {
    id: 'c05',
    subjectUrl: '/subjects/c05.pdf',
    automated: true,
    title: 'C05',
    summary: 'İterasyon, recursion ve asal sayılar',
    status: 'locked',
    completed: 0,
    total: 8,
    exercises: exercises([
      ['ft_iterative_factorial', 'ft_iterative_factorial.c'],
      ['ft_recursive_factorial', 'ft_recursive_factorial.c'],
      ['ft_iterative_power', 'ft_iterative_power.c'],
      ['ft_recursive_power', 'ft_recursive_power.c'],
      ['ft_fibonacci', 'ft_fibonacci.c'],
      ['ft_sqrt', 'ft_sqrt.c'],
      ['ft_is_prime', 'ft_is_prime.c'],
      ['ft_find_next_prime', 'ft_find_next_prime.c'],
    ], 'locked'),
  },
  {
    id: 'c06',
    subjectUrl: '/subjects/c06.pdf',
    automated: true,
    title: 'C06',
    summary: 'Program argümanları: argc ve argv',
    status: 'locked',
    completed: 0,
    total: 3,
    exercises: exercises([
      ['ft_print_program_name', 'ft_print_program_name.c'],
      ['ft_print_params', 'ft_print_params.c'],
      ['ft_rev_params', 'ft_rev_params.c'],
    ], 'locked'),
  },
  {
    id: 'c07',
    subjectUrl: '/subjects/c07.pdf',
    automated: true,
    title: 'C07',
    summary: 'malloc, dinamik diziler ve stringler',
    status: 'locked',
    completed: 0,
    total: 4,
    exercises: exercises([
      ['ft_strdup', 'ft_strdup.c'],
      ['ft_range', 'ft_range.c'],
      ['ft_ultimate_range', 'ft_ultimate_range.c'],
      ['ft_strjoin', 'ft_strjoin.c'],
    ], 'locked'),
  },
  {
    id: 'c08',
    subjectUrl: '/subjects/c08.pdf',
    automated: true,
    title: 'C08',
    summary: 'Header dosyaları, makrolar, yapılar ve dinamik tablolar',
    status: 'locked',
    completed: 0,
    total: 6,
    exercises: exercises([
      ['ft.h', 'ft.h'],
      ['ft_boolean.h', 'ft_boolean.h'],
      ['ft_abs.h', 'ft_abs.h'],
      ['ft_point.h', 'ft_point.h'],
      ['ft_strs_to_tab', 'ft_strs_to_tab.c'],
      ['ft_show_tab', 'ft_show_tab.c'],
    ], 'locked'),
  },
  {
    id: 'c09',
    subjectUrl: '/subjects/c09.pdf',
    automated: true,
    title: 'C09',
    summary: 'Statik kütüphane, Makefile ve string parçalama',
    status: 'locked',
    completed: 0,
    total: 3,
    exercises: exercises([
      ['libft', 'libft_creator.sh', ['libft_creator.sh', 'ft_putchar.c', 'ft_swap.c', 'ft_putstr.c', 'ft_strlen.c', 'ft_strcmp.c']],
      ['Makefile', 'Makefile'],
      ['ft_split', 'ft_split.c'],
    ], 'locked'),
  },
  ...shellModules,
].map((module) => ({
  ...module,
  status: module.status as ProgressStatus,
  xp: piscineProjectXp[module.id] ?? 500,
  durationDays: 3,
}));

/**
 * Returns every Piscine module the learner may currently open and enroll in.
 *
 * The regular route exposes the first unfinished C project. Completing both
 * Shell projects quietly exposes one additional C project, but never skips
 * more than one unfinished step. Persisted active/revision/passed states stay
 * accessible so existing attempts and successful-project retries keep working.
 */
export function accessiblePiscineModuleIds(
  statuses: Readonly<Record<string, ProgressStatus>>,
): ReadonlySet<string> {
  const statusOf = (id: string) =>
    statuses[id] ?? piscineModules.find((module) => module.id === id)?.status ?? 'locked';
  const accessible = new Set(
    piscineModules
      .filter((module) => ['active', 'revision', 'passed'].includes(statusOf(module.id)))
      .map((module) => module.id),
  );

  accessible.add('shell00');
  if (statusOf('shell00') === 'passed') accessible.add('shell01');

  const cModules = piscineModules.filter((module) => module.track !== 'shell');
  const firstUnfinishedIndex = cModules.findIndex(
    (module) => statusOf(module.id) !== 'passed',
  );
  if (firstUnfinishedIndex >= 0) {
    accessible.add(cModules[firstUnfinishedIndex].id);
    const shellBridgeReady =
      statusOf('shell00') === 'passed' && statusOf('shell01') === 'passed';
    const extraModule = cModules[firstUnfinishedIndex + 1];
    if (shellBridgeReady && extraModule) accessible.add(extraModule.id);
  }

  return accessible;
}

export function previousModuleId(id: string): string | undefined {
  if (id === 'shell00' || id === 'c00') return undefined;
  if (id === 'shell01') return 'shell00';
  const index = piscineModules.findIndex((module) => module.id === id);
  return index > 0 ? piscineModules[index - 1].id : undefined;
}

export function nextModuleId(id: string): string | undefined {
  if (id === 'shell00') return 'shell01';
  if (id === 'shell01' || id === 'c09') return undefined;
  const index = piscineModules.findIndex((module) => module.id === id);
  return index >= 0 ? piscineModules[index + 1]?.id : undefined;
}
