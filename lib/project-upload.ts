type UploadFile = { name: string; size: number; webkitRelativePath: string };
type Project = { id: string; exercises: Array<{ id: string; file: string }> };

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
    if (relative.length !== 2 || !expected || relative[1] !== expected.file || file.name !== expected.file) {
      throw new Error(`Beklenmeyen egzersiz dosyası: ${file.webkitRelativePath}. Test dosyalarını exXX klasörlerinin dışında tut.`);
    }
    if (file.size > 65536) throw new Error(`${file.name} 64 KB sınırını aşıyor.`);
    const currentLayout = legacy ? 'rendu' : 'direct';
    if (selected.has(relative[0]) || (layout && layout !== currentLayout)) throw new Error('Aynı projede iki teslim düzeni bulundu. Egzersizleri yalnızca proje kökünde veya eski rendu klasöründe tut.');
    layout = currentLayout;
    selected.set(relative[0], file);
  }
  if (!selected.size) throw new Error('Teslimde en az ex00 bulunmalı.');
  const selectedIndexes = project.exercises
    .map((exercise, index) => selected.has(exercise.id) ? index : -1)
    .filter((index) => index >= 0);
  const lastSelected = Math.max(...selectedIndexes);
  const gap = project.exercises.find((exercise, index) => index <= lastSelected && !selected.has(exercise.id));
  if (gap) throw new Error(`${gap.id}/${gap.file} eksik. Egzersizler ex00'dan başlayarak arada boşluk bırakmadan teslim edilmeli.`);
  const omitted = project.exercises.slice(lastSelected + 1).map((exercise) => `${exercise.id}/${exercise.file}`);
  return { files: Array.from(selected.values()), ignored, missing: [] as string[], omitted };
}
