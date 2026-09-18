import type { AutomatedEvaluationResult, EvaluationStage, ExerciseEvaluationResult } from './evaluator-types';
import { piscineModules } from './curriculum-data';
import { getGradingProfileForVersion, scoreWithProfile } from './grading-policy-data.mjs';
const stages = new Set<EvaluationStage>(['validation', 'compile', 'rules', 'review', 'link', 'runtime', 'output', 'complete']);
const c00Hints: Record<string, [string, string]> = {
  ex00: [
    'Fonksiyonun yalnızca aldığı tek karakteri yazdığını kontrol et.',
    'write çağrısına gönderilen adresi ve bayt sayısını yeniden incele.',
  ],
  ex01: [
    'Döngünün başlangıç ve bitiş karakterlerini kontrol et.',
    'Alfabenin z karakterini de içerip tam 26 karakter ürettiğinden emin ol.',
  ],
  ex02: [
    'Ters yöndeki döngünün sınırlarını kontrol et.',
    'z ile başlayıp a karakterini de yazdıktan sonra durması gerekir.',
  ],
  ex03: [
    'Rakamların karakter karşılıklarıyla sayı değerlerini karıştırmadığından emin ol.',
    '0 ve 9 sınırlarının ikisinin de çıktıda bulunduğunu kontrol et.',
  ],
  ex04: [
    'Negatif olmayan değerlerin tamamı aynı dalda ele alınmalı.',
    'Sıfır negatif değildir; çok küçük ve çok büyük int değerlerinde de karar değişmemeli.',
  ],
  ex05: [
    'Üretilen her üçlüde sıralama ve tekrar kurallarını yeniden düşün.',
    'Ayraç yalnızca kombinasyonların arasında olmalı; son 789 değerinden sonra yazılmamalı.',
  ],
  ex06: [
    'İki sayının biçimi, sırası ve aralarındaki boşlukları ayrı ayrı kontrol et.',
    '00 01 ile başlayıp 98 99 ile bitmeli; son çiftten sonra ayraç olmamalı.',
  ],
  ex07: [
    'Pozitif, negatif ve sıfır için aynı basamak mantığının nasıl işleyeceğini kontrol et.',
    'INT_MIN değerini doğrudan pozitife çevirmek int taşmasına yol açabilir.',
  ],
};


const shellHints: Record<string, [string, string]> = {
  'shell00/ex00': ['Görünen metin ile dosyanın baytları aynı şey değildir.', 'Sonda tam bir LF olmalı; BOM, CR veya fazladan boşluk olmamalı.'],
  'shell00/ex01': ['Dosya ve dizin izinlerini ayrı ayrı kontrol et.', 'Dizin 700, dosya 640; umask varsayımlarına güvenme.'],
  'shell00/ex02': ['Sabit ve sembolik bağlantıları karşılaştır.', 'Sabit bağlantıda inode aynı; sembolik bağlantı hedefi göreli olmalı.'],
  'shell00/ex03': ['Gizli girdileri ve dizin işaretlerini kontrol et.', 'Birinci seviye, LC_ALL=C sırası, her isim ayrı satır.'],
  'shell00/ex04': ['Tek bir Git komutu yeterli.', 'Son beş commitin tam hash’ini isteyen komutu yaz; ek işlem yapma.'],
  'shell00/ex05': ['Dosya türünü ve isim desenini birlikte kontrol et.', 'Dizinleri ve bağlantıları alma; boşluklu isimleri dene.'],
  'shell01/ex00': ['Uzantıyı dosya adının geri kalanından ayır.', 'Yalnızca son .sh kalkar; aynı isimli sonuçlar silinmez.'],
  'shell01/ex01': ['Başlangıç dizinini sayıp saymadığını kontrol et.', 'Nokta sayılır; sembolik bağlantılar sayılmaz ve izlenmez.'],
  'shell01/ex02': ['Satır numaraları birden başlar.', 'Boş satırlar da satırdır; tek sıralar kalır.'],
  'shell01/ex03': ['Yorum ve boş satırları önce ayır.', 'İlk iki nokta öncesi; benzersiz adlar C yereline göre sıralanır.'],
  'shell01/ex04': ['Sıralama ile aralık seçiminin sırasını düşün.', 'Sınırlar dahil; FT_LINE1 ve FT_LINE2 birden başlar.'],
  'shell01/ex05': ['Girdi ve çıktı tabanlarını ayrı kontrol et.', 'Girdiler ikilik, çıktı onluk; başta sıfır bulunabilir.'],
};

export function isRunnerResult(value: unknown, moduleId: string): value is AutomatedEvaluationResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<AutomatedEvaluationResult>;
  const selectedModule = piscineModules.find((item) => item.id === moduleId && item.automated);
  if (!selectedModule || result.module !== moduleId || !Array.isArray(result.results)) return false;
  if (result.total !== selectedModule.total) return false;
  const versionedProfile = getGradingProfileForVersion(moduleId, result.policyVersion);
  const registeredVersion = Boolean(versionedProfile);
  const hasRepositoryUrl = typeof result.repositoryUrl === 'string';
  const hasCommitSha = typeof result.commitSha === 'string';
  if (hasRepositoryUrl !== hasCommitSha) return false;
  if (hasRepositoryUrl) {
    try {
      const repository = new URL(result.repositoryUrl!);
      if (repository.protocol !== 'https:' || repository.hostname !== 'github.com'
        || repository.username || repository.password || repository.search || repository.hash
        || repository.pathname.split('/').filter(Boolean).length !== 2
        || !/^[a-f0-9]{40}$/u.test(result.commitSha!)) return false;
    } catch { return false; }
  }
  if (registeredVersion && (result.submitted !== result.results.length || result.results.length < 1 || result.results.length > selectedModule.total)) return false;
  if (!registeredVersion && result.results.length !== selectedModule.total) return false;
  const ids = new Set<string>();
  for (const [index, raw] of result.results.entries()) {
    if (!raw || typeof raw !== 'object') return false;
    const item = raw as Partial<ExerciseEvaluationResult>;
    if (!selectedModule.exercises.some((exercise) => exercise.id === item.id && exercise.title === item.title)
      || ids.has(item.id!) || !['passed', 'failed'].includes(item.status ?? '')
      || !stages.has(item.stage as EvaluationStage) || typeof item.message !== 'string'
      || !Number.isFinite(item.durationMs) || item.durationMs! < 0) return false;
    if ((item.status === 'passed') !== (item.stage === 'complete')) return false;
    if (registeredVersion && item.id !== selectedModule.exercises[index]?.id) return false;
    ids.add(item.id!);
  }
  const passed = result.results.filter((item) => item.status === 'passed').length;
  const pending = result.results.filter((item) => item.stage === 'review').length;
  if (result.passed !== passed) return false;
  if (!registeredVersion) return result.score === Math.round((passed + pending) / selectedModule.total * 100)
    && result.outcome === (passed === selectedModule.total ? 'passed' : 'revision');
  const profile = versionedProfile;
  const grade = scoreWithProfile(profile, selectedModule.exercises.map((exercise) => exercise.id), result.results);
  return Boolean(profile && grade && result.passScore === profile.passScore && result.maxScore === profile.maxScore
    && result.score === grade.score && result.outcome === grade.outcome);
}

export function applyFeedbackLevel(result: AutomatedEvaluationResult, attempt: number): AutomatedEvaluationResult {
  const feedbackLevel = 2 as const;
  return { ...result, attempt, feedbackLevel, results: result.results.map((exercise) => {
    if (exercise.status === 'passed' || ['compile', 'link', 'rules', 'review', 'validation'].includes(exercise.stage)) return exercise;
    const hints = result.module === 'c00' ? c00Hints[exercise.id] : shellHints[result.module + '/' + exercise.id];
    return { ...exercise, message: hints ? `${exercise.message}\nKontrol et: ${hints.join(' ')}` : exercise.message };
  }) };
}
