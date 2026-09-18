import { cursusProjectId, mainMilestones, piscineModules } from './curriculum-data';

export type Scope = 'piscine' | 'cursus';
export type Criterion = { id: string; label: string; points: number };
export type Rubric = { version: string; title: string; criteria: Criterion[] };

const piscineTopics: Record<string, string[]> = {
  c01: ['Pointer üzerinden yapılan değişiklikler açıklanabiliyor.', 'Swap, bölme ve kalan çıktıları doğru.', 'Dizi ters çevirme ve sıralama farklı boyutlarda doğru.', 'Adresler ve döngü sınırları geçerli.'],
  c02: ['Kopyalama ve sonlandırıcı davranışı doğru.', 'Karakter sınıfları ve dönüşümler doğru.', 'Boş dizgiler ve uzunluk sınırları kontrol edilmiş.', 'Tampon sınırları aşılmıyor.'],
  c03: ['Karşılaştırma sonuçlarının işareti doğru.', 'Birleştirme ve alt dizgi araması doğru.', 'Boş dizgi ve uzunluk sınırları kontrol edilmiş.', 'Dönüş değerleri subject ile uyumlu.'],
  c04: ['Dizgi ve sayı çıktısı doğru.', 'İşaret ve boşluk ayrıştırması subject ile uyumlu.', 'Sayı sınırları ve sıfır kontrol edilmiş.', 'Dönüşüm algoritması açıklanabiliyor.'],
  c05: ['İteratif ve özyinelemeli çözümler doğru.', 'Taban durumları tanımlanmış.', 'Asallık ve karekök uç durumları kontrol edilmiş.', 'Sonlanma ve maliyet açıklanabiliyor.'],
  c06: ['Argümanlar doğru sırayla okunuyor.', 'Çıktı biçimi subject ile uyumlu.', 'Argümansız ve boş argümanlı çağrılar denenmiş.', 'Sıralama ve karşılaştırma açıklanabiliyor.'],
  c07: ['Ayırılan alanın boyutu doğru.', 'Tahsis başarısızlığı ele alınmış.', 'Boş aralık ve dizgiler kontrol edilmiş.', 'Belleğin sahipliği ve serbest bırakılması açıklanabiliyor.'],
  c08: ['Header sembolleri ve makrolar subject ile uyumlu.', 'Yapı alanları ve sonlandırıcı kayıt doğru.', 'String kopyaları bağımsız bellek alanında tutuluyor.', 'Tahsis hatalarında ayrılmış bellek güvenle serbest bırakılıyor.', 'ft_show_tab çıktısı satır ve sayı biçimine tam uyuyor.'],
  c09: ['libft_creator.sh yalnızca beklenen kaynaklardan geçerli libft.a üretiyor.', 'Kütüphanedeki fonksiyonlar farklı girdilerde doğru çalışıyor.', 'Makefile hedefleri bağımlılıkları ve gereksiz derlemeyi doğru yönetiyor.', 'clean, fclean ve re kuralları doğru çıktı bırakıyor.', 'ft_split ayırıcı kümesini, boş alanları ve sonlandırıcı null elemanı doğru işliyor.'],
};
const projectTopics: Record<string, string[]> = {
  libft: ['Standart işlevlerin dönüş ve yan etki davranışları doğru.', 'Bellek tahsisi, kopyalama ve serbest bırakma kontrol edilmiş.'],
  born2beroot: ['Kullanıcı, sudo, SSH ve güvenlik ayarları açıklanabiliyor.', 'Sistem izleme ve disk düzeni doğrulanmış.'],
  'ft_printf': ['Subjectteki biçim belirteçleri ve dönüş uzunluğu doğru.', 'Sıfır, negatif ve boş değer davranışları denenmiş.'],
  'get_next_line': ['Satırlar ardışık çağrılarda doğru döndürülüyor.', 'EOF, okuma hatası ve kalan tampon yönetimi kontrol edilmiş.'],
  push_swap: ['İşlemler diziyi gerçekten sıralıyor.', 'Tekrarlı/geçersiz girdiler ve işlem maliyeti kontrol edilmiş.'],
  pipex: ['Pipe ve yönlendirmeler doğru süreçlere bağlanıyor.', 'Dosya tanıtıcıları, PATH ve çocuk süreçler kontrol edilmiş.'],
  minitalk: ['Sinyallerle ileti doğru aktarılıyor.', 'Uzun iletiler ve aktarımın tamamlanması kontrol edilmiş.'],
  minishell: ['Ayrıştırma, genişletme ve yönlendirmeler doğru.', 'Pipe, built-in, sinyal ve çıkış durumları denenmiş.'],
  philosophers: ['Ortak kaynaklar uygun senkronizasyonla korunuyor.', 'Ölüm, sonlanma ve deadlock senaryoları denenmiş.'],
  netpractice: ['Adresleme ve alt ağ hesapları açıklanabiliyor.', 'Ağ geçitleri ve rotalar hedef bağlantıları sağlıyor.'],
  inception: ['Servisler ve ağları container yapısına uygun.', 'Veri kalıcılığı, yeniden başlatma ve sır yönetimi kontrol edilmiş.'],
  ft_transcendence: ['Seçilen modüller uçtan uca birlikte çalışıyor.', 'Kimlik, yetki ve hata senaryoları kontrol edilmiş.'],
};
export function projectInfo(scope: string, id: string) {
  if (scope === 'piscine') {
    const piscineModule = piscineModules.find((item) => item.id === id);
    return piscineModule ? { title: piscineModule.title, subjectUrl: piscineModule.subjectUrl ?? null } : null;
  }
  if (scope === 'cursus') {
    const project = mainMilestones.flatMap((m) => m.projects).find((name) => cursusProjectId(name) === id);
    return project ? { title: project, subjectUrl: null } : null;
  }
  return null;
}
export function projectRubric(scope: Scope, id: string): Rubric {
  const info = projectInfo(scope, id);
  if (!info) throw new Error('Bilinmeyen proje.');
  // New automated-project reviews score each exercise; old saved rubrics stay unchanged.
  if (scope === 'piscine' && ['c00', 'shell00', 'shell01'].includes(id)) {
    const moduleSpec = piscineModules.find((item) => item.id === id)!;
    return { version: id === 'c00' ? '53-peer-v3' : '53-peer-v2', title: info.title + ' · 53 akran değerlendirmesi',
      criteria: moduleSpec.exercises.map((exercise, index) => ({ id: exercise.id,
        label: exercise.id + ' · ' + exercise.title + ': subject davranışı birlikte doğrulandı ve öğrenci açıklayabiliyor.'
          + (id === 'c00' && ['ex01', 'ex02', 'ex03', 'ex05', 'ex06'].includes(exercise.id) ? ' Dizi/kombinasyonlar çalışma sırasında üretiliyor; hazır cevabı yazdırma veya göstermelik döngü yok. Kullanılan alternatif yöntem kazanımı karşılıyor.' : ''),
        points: Math.floor((index + 1) * 100 / moduleSpec.total) - Math.floor(index * 100 / moduleSpec.total) })) };
  }
  let topics = piscineTopics[id];
  if (scope === 'cursus') {
    const specific = projectTopics[id] ?? (
      id.startsWith('cpp-') ? ['Modülün C++ kavramları açıklanabiliyor.', 'Nesne yaşam döngüsü ve kaynak sahipliği kontrol edilmiş.']
      : ['fdf', 'fract-ol', 'so_long', 'cub3d---minirt'].includes(id) ? ['Görüntüleme ve etkileşim subject ile uyumlu.', 'Harita/girdi doğrulaması ve pencere kapanışı kontrol edilmiş.']
      : id === 'ft_irc---webserv' ? ['Protokolün temel istekleri doğru işleniyor.', 'Birden fazla istemci ve bağlantı kapanışı denenmiş.']
      : ['Projenin temel davranışları subject ile uyumlu.', 'Projeye özgü hata ve kaynak yönetimi kontrol edilmiş.']
    );
    topics = ['Teslim derleniyor/kuruluyor; öğrenci çözümünü açıklayabiliyor.', ...specific, 'Normal ve uç durum testleri birlikte çalıştırılmış.'];
  }
  return {
    version: '53-peer-v2', title: info.title + ' · 53 akran kontrolü',
    criteria: (topics ?? []).map((label, index, criteria) => ({
      id: 'check-' + index,
      label,
      points: Math.floor((index + 1) * 100 / criteria.length) -
        Math.floor(index * 100 / criteria.length),
    })),
  };
}
export function projectHref(username: string, scope: string, id: string) {
  return '/profiles/' + encodeURIComponent(username) + '/projects/' + scope + '/' + encodeURIComponent(id);
}

export function projectEvaluationHref(
  username: string,
  scope: string,
  id: string,
  sessionId: string,
) {
  return `${projectHref(username, scope, id)}?evaluation=${encodeURIComponent(sessionId)}#evaluation-${encodeURIComponent(sessionId)}`;
}
