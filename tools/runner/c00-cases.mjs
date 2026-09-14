function sequence(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
}

export function c00Case(exercise) {
  const next = sequence(0x53c000 + Number(exercise.id.slice(2)));
  if (exercise.id === 'ex00') {
    const bytes = Array.from({ length: 256 }, (_, i) => i);
    for (let i = bytes.length - 1; i > 0; i--) { const j = next() % (i + 1); [bytes[i], bytes[j]] = [bytes[j], bytes[i]]; }
    return { name: '256 olası char değerini tek tek yazdırma', inputs: bytes, expected: Buffer.from(bytes), harness: `void ft_putchar(char);\nint main(void) { unsigned char values[] = {${bytes.join(',')}}; unsigned int i; for (i=0; i<sizeof(values); i++) ft_putchar((char)values[i]); return 0; }\n` };
  }
  if (exercise.id === 'ex04' || exercise.id === 'ex07') {
    const values = [-2147483648,2147483647,0,-1,1,-10,10,-100,100,-1000,1000,-42,42,1000000000,-1000000000,
      ...Array.from({ length: 48 }, () => next() | 0)];
    const numbers = exercise.id === 'ex07';
    const expected = Buffer.from(values.map((value) => numbers ? String(value) : value < 0 ? 'N' : 'P').join(numbers ? '|' : ''));
    const calls = values.map((value, index) => `${numbers && index ? '(void)write(1,"|",1);' : ''}${exercise.title}(${value});`).join('\n');
    return { name: numbers ? 'int sınırları ve rastgele sayıları yazdırma' : 'negatif, sıfır ve pozitif int değerlerini sınıflandırma', inputs: values, expected, harness: `#include <unistd.h>\nvoid ${exercise.title}(int);\nint main(void) { ${calls}\nreturn 0; }\n` };
  }
  // A stateless function must produce the complete sequence on every call.
  return { name: 'fonksiyonu art arda iki kez çağırma', expected: Buffer.concat([exercise.expected, exercise.expected]), harness: `void ${exercise.title}(void);\nint main(void) { ${exercise.title}(); ${exercise.title}(); return 0; }\n` };
}
