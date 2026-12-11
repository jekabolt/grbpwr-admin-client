// @ts-nocheck
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { waitsForOperator, shownBaseKind } from 'lib/pattern-import/pieces/accept-outline';
const d = deserialize(readFileSync(process.argv[2]));
const { out, set, run, audit, chains } = d;
console.log('sizes', run.sizes.map((z) => `${z.label}(r${z.rank},c${z.classId})`).join(' '), '| run keys', Object.keys(run).join(','));
console.log('printedInk layers', set.printedInk?.length ?? 'NONE', (set.printedInk ?? []).map((l) => `c${l.classId}:${l.lines.length}`).join(' '));
console.log('classes', set.classes.map((c) => `c${c.id}:${c.role}:${c.sizeLabel ?? ''}:${c.chains.length}ch:${c.evidence.map((e) => e.kind).join('+')}`).join('\n  '));
for (const f of out.families) console.log('PIECE', f.seed, f.candidates.map((c) => `${run.sizes.find((z) => z.rank === c.rank)?.label}:${c.outcome}/${c.guard?.status ?? '-'}/${c.contourSource ?? (c.adjacentGrade ? 'derived' : 'fill')}${waitsForOperator(c, f) ? '/WAITS' : ''}`).join('  '));
console.log('audit', JSON.stringify({ writeStop: audit.writeStop, sizes: audit.sizes?.length, guardPages: audit.guardPages, ink: audit.ink, blocked: audit.blocked, unproven: audit.unproven?.slice?.(0, 6), pieces: audit.pieces?.length }).slice(0, 2500));
