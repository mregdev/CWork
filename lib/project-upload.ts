type UploadFile = { name: string; size: number; webkitRelativePath: string };
type Project = { id: string; exercises: Array<{ id: string; file: string; files?: string[] }> };

function exerciseFiles(exercise: Project['exercises'][number]) {
  return exercise.files?.length ? exercise.files : [exercise.file];
}

/** Only expected exercise files are uploaded. Notes, PDFs and editor files stay local. */
export function selectProjectUpload<T extends UploadFile>(files: T[], project: Project) {
  if (!files.length) throw new Error(`${project.id} klasörü boş veya seçilmedi.`);
  const selected = new Map<string, T>();
  let ignored = 0;
  let layout = '';
  for (const file of files) {
    const segments = file.webkitRelativePath.split('/');
    if (segments[0].toLowerCase() !== project.id || segments.some((part) => !part || part === '.' || part === '..' || part.includes('\\'))) {
      throw new Error(`Lütfen adı ${project.id} olan proje klasörünü seç. ex00 veya rendu alt klasörünü değil.`);
    }
    const legacy = segments[1] === 'rendu';
    const relative = segments.slice(legacy ? 2 : 1);
    if (!/^ex\d{2}$/.test(relative[0] ?? '') || ['.keep', '.DS_Store', 'Thumbs.db'].includes(file.name)) { ignored++; continue; }
    const expected = project.exercises.find((exercise) => exercise.id === relative[0]);
    if (relative.length !== 2 || !expected || !exerciseFiles(expected).includes(relative[1]) || file.name !== relative[1]) {
      throw new Error(`Beklenmeyen egzersiz dosyası: ${file.webkitRelativePath}. Test dosyalarını exXX klasörlerinin dışında tut.`);
    }
    if (file.size > 65536) throw new Error(`${file.name} 64 KB sınırını aşıyor.`);
    const currentLayout = legacy ? 'rendu' : 'direct';
    const selectedKey = `${relative[0]}/${relative[1]}`;
    if (selected.has(selectedKey) || (layout && layout !== currentLayout)) throw new Error('Aynı projede iki teslim düzeni veya yinelenen dosya bulundu. Egzersizleri yalnızca proje kökünde veya eski rendu klasöründe tut.');
    layout = currentLayout;
    selected.set(selectedKey, file);
  }
  if (!selected.size) throw new Error('Teslimde en az ex00 bulunmalı.');
  const selectedExercises = project.exercises.filter((exercise) =>
    exerciseFiles(exercise).some((name) => selected.has(`${exercise.id}/${name}`)),
  );
  for (const exercise of selectedExercises) {
    const missingFile = exerciseFiles(exercise).find((name) => !selected.has(`${exercise.id}/${name}`));
    if (missingFile) throw new Error(`${exercise.id}/${missingFile} eksik. Egzersizin bütün dosyaları birlikte teslim edilmeli.`);
  }
  const selectedIndexes = project.exercises
    .map((exercise, index) => selectedExercises.includes(exercise) ? index : -1)
    .filter((index) => index >= 0);
  const lastSelected = Math.max(...selectedIndexes);
  const gap = project.exercises.find((exercise, index) => index <= lastSelected && !selectedExercises.includes(exercise));
  if (gap) throw new Error(`${gap.id}/${gap.file} eksik. Egzersizler ex00'dan başlayarak arada boşluk bırakmadan teslim edilmeli.`);
  const omitted = project.exercises.slice(lastSelected + 1).flatMap((exercise) => exerciseFiles(exercise).map((name) => `${exercise.id}/${name}`));
  return { files: Array.from(selected.values()), ignored, missing: [] as string[], omitted };
}
