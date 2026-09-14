import type { PiscineModule } from './curriculum-data';

// CWork uyarlaması: resmî 42 subject sürümü veya birebir kopyası değildir.
export const shellModules: PiscineModule[] = [
  {
    id: 'shell00', title: 'Shell00', track: 'shell', automated: true,
    subjectUrl: '/subjects/shell00.pdf',
    summary: 'Terminal, dosya izinleri, bağlantılar, Git geçmişi ve dosya arama · CWork uyarlaması',
    status: 'active', completed: 0, total: 6,
    currentExercise: 'İsteğe bağlı hazırlık · tüm egzersizler açık',
    exercises: [
      ['Z', 'z'], ['Dosya ve izinler', 'permissions.sh'], ['Bağlantılar', 'links.sh'],
      ['Dizin görünümü', 'list.sh'], ['Son commitler', 'git_commit.sh'], ['Yedekleri bul', 'find_backups.sh'],
    ].map(([title, file], index) => ({ id: `ex0${index}`, title, file, status: 'active' })),
  },
  {
    id: 'shell01', title: 'Shell01', track: 'shell', automated: true,
    subjectUrl: '/subjects/shell01.pdf',
    summary: 'Değişkenler, borular, arama, sayma ve metin dönüşümleri · CWork uyarlaması',
    status: 'locked', completed: 0, total: 6,
    exercises: [
      ['Shell dosyalarını bul', 'find_sh.sh'], ['Dosyaları say', 'count_files.sh'],
      ['Bir satır atla', 'skip.sh'], ['Kullanıcı adları', 'users.sh'],
      ['Aralık ve sıralama', 'range.sh'], ['Taban dönüşümü', 'add.sh'],
    ].map(([title, file], index) => ({ id: `ex0${index}`, title, file, status: 'locked' })),
  },
];
