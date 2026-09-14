import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { runSandbox } from './sandbox.mjs';

export const generationExercises = new Set(['ex01', 'ex02', 'ex03', 'ex05', 'ex06']);
const review = () => ({ stage: 'review', message: 'Çıktı testleri geçti. Kullanılan yöntemin kazanımı karşılayıp karşılamadığı otomatik olarak kesinleştirilemedi. Puan kırılmadı; bu deneme için akran incelemesi gerekiyor.' });
const reject = () => ({ stage: 'rules', message: 'Bu egzersizde diziyi veya kombinasyonları çalışma sırasında üretmelisin. Çıktıya ulaşan fonksiyonlarda tekrar üretimi bulunamadı; hazır çıktıyı tek seferde veya peş peşe sabit çağrılarla yazdırmak bu kazanımı karşılamaz.' });

function nodes(root) {
  const result = [], pending = [root];
  while (pending.length) {
    const node = pending.pop();
    if (!node || typeof node !== 'object') continue;
    result.push(node);
    if (Array.isArray(node.inner)) pending.push(...node.inner);
  }
  return result;
}
function callee(call) {
  const refs = nodes(call.inner?.[0]).filter((n) => n.kind === 'DeclRefExpr');
  return refs.length === 1 && refs[0].referencedDecl?.kind === 'FunctionDecl' ? refs[0].referencedDecl.name : null;
}

// Conservative syntactic proof, not an attempt to solve arbitrary C semantics.
// Unresolved calls/control flow are sent to a person instead of marked wrong.
export function inspectGeneration(ast, entry) {
  const functions = new Map(nodes(ast).filter((n) => n.kind === 'FunctionDecl' && n.inner?.some((c) => c.kind === 'CompoundStmt')).map((n) => [n.name, n]));
  if (!functions.has(entry)) return review();
  const reachable = new Set(), calls = new Map();
  const pending = [entry];
  let uncertain = false;
  while (pending.length) {
    const name = pending.pop();
    if (reachable.has(name) || name === 'write') continue;
    const body = functions.get(name);
    if (!body) { uncertain = true; continue; }
    reachable.add(name);
    const contents = nodes(body);
    if (contents.some((n) => ['GotoStmt', 'IndirectGotoStmt', 'GCCAsmStmt', 'MSAsmStmt'].includes(n.kind))) uncertain = true;
    const targets = contents.filter((n) => n.kind === 'CallExpr').map(callee);
    if (targets.includes(null)) uncertain = true;
    calls.set(name, targets.filter(Boolean));
    pending.push(...targets.filter(Boolean));
  }
  // A loop which computes a buffer, unfamiliar dispatch, or recursion needs
  // review unless we can connect its body to the actual output call.
  function outputs(name, seen = new Set()) {
    if (name === 'write') return true;
    if (seen.has(name)) return false;
    const nextSeen = new Set([...seen, name]);
    return (calls.get(name) ?? []).some((target) => outputs(target, nextSeen));
  }
  function recursive(name, target = name, seen = new Set()) {
    if (seen.has(name)) return false;
    return (calls.get(name) ?? []).some((next) => next === target || (next !== 'write' && recursive(next, target, new Set([...seen, name]))));
  }
  // Multi-character literal writes may be a canned answer hidden inside a
  // one-iteration loop. Separators remain valid; ambiguous buffering is reviewed.
  const fixedChunks = [...reachable].some((name) => nodes(functions.get(name)).some((n) => n.kind === 'CallExpr' && callee(n) === 'write'
    && nodes(n.inner?.[2]).some((arg) => arg.kind === 'StringLiteral' && !['" "', '", "', '"-"'].includes(arg.value))
    && !nodes(n.inner?.[3]).some((arg) => arg.kind === 'IntegerLiteral' && arg.value === '1')));
  let hasIteration = false;
  for (const name of reachable) {
    for (const loop of nodes(functions.get(name)).filter((n) => ['ForStmt', 'WhileStmt', 'DoStmt'].includes(n.kind))) {
      hasIteration = true;
      const body = loop.kind === 'DoStmt' ? loop.inner?.[0] : loop.inner?.at(-1);
      const condition = loop.kind === 'DoStmt' ? loop.inner?.[1] : loop.kind === 'WhileStmt' ? loop.inner?.[0] : loop.inner?.[2];
      // Constant conditions include dead/fake loops; never use these as proof.
      const changes = nodes(loop).some((n) => (n.kind === 'UnaryOperator' && ['++', '--'].includes(n.opcode)) || n.kind === 'CompoundAssignOperator' || (n.kind === 'BinaryOperator' && n.opcode === '='));
      const dependsOnState = nodes(condition).some((n) => n.kind === 'DeclRefExpr' && ['VarDecl', 'ParmVarDecl'].includes(n.referencedDecl?.kind));
      const producesOutput = nodes(body).some((n) => n.kind === 'CallExpr' && outputs(callee(n)));
      if (producesOutput && dependsOnState && changes && !uncertain && !fixedChunks) return null;
    }
  }
  // Recursion is an equally valid generation strategy. A reviewer handles
  // indirect recursion where the static call graph cannot be resolved.
  if ([...reachable].some((name) => recursive(name) && outputs(name)) && !uncertain && !fixedChunks) return null;
  if (uncertain || hasIteration || [...reachable].some((name) => recursive(name))) return review();
  return reject();
}

export async function checkGeneration(directory, exercise) {
  if (!generationExercises.has(exercise.id)) return null;
  const result = await runSandbox(directory, ['/bin/sh', '-c',
    'exec /usr/bin/clang -std=c17 -Xclang -ast-dump=json -fsyntax-only "$1" > /input/learning-ast.json',
    '53-learning', '/input/' + exercise.file], { writable: true, seconds: 6, memory: 512 });
  if (result.code !== 0 || result.outputLimited) return review();
  const file = join(directory, 'learning-ast.json');
  if ((await stat(file)).size > 8 * 1024 * 1024) return review();
  try { return inspectGeneration(JSON.parse(await readFile(file, 'utf8')), exercise.title); }
  catch { return review(); }
}
