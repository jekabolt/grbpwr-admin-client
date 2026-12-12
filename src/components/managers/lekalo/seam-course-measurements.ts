import { canonicalShirtYokePlan, planAuthoredYoke } from './fashioncraft-authored-yoke';
import type { ShirtFixture, ShirtSeam } from './fixture';
const yokePlans = new WeakMap<ShirtFixture, ReturnType<typeof planAuthoredYoke> | null>();

function measuredYokePlan(fixture: ShirtFixture) {
  const cached = yokePlans.get(fixture);
  if (cached !== undefined) return cached;
  const piece = (name: string) => {
    const choices = fixture.pieces.filter(
      ({ pieceId, block }) => (fixture.pieceDisplayNames.get(pieceId) ?? block) === name,
    );
    return choices.length === 1 ? choices[0]?.pieceId : undefined;
  };
  const yoke = piece('BP');
  const back = piece('BP_1');
  const facing = piece('BP_2');
  let plan: ReturnType<typeof planAuthoredYoke> | null = canonicalShirtYokePlan(fixture) ?? null;
  if (!plan && yoke && back && facing) {
    try {
      const authored = planAuthoredYoke(fixture, { yoke, back, facing });
      // Do not deduct intake unless the authentic internal fold guides exist.
      if (authored?.finishedPattern) plan = authored;
    } catch {
      // An unrecognized pleat is not permission to guess a length correction.
    }
  }
  yokePlans.set(fixture, plan);
  return plan;
}

export function measuredYokeSeam(fixture: ShirtFixture, seam: ShirtSeam) {
  const yoke = measuredYokePlan(fixture);
  const lengthsM = yoke?.joints.get(seam.id)?.chainMetrics.lengthsM;
  if (!lengthsM) return;
  const lengths = [lengthsM[0] * 1000, lengthsM[1] * 1000] as const;
  const finished = yoke?.finishedPattern;
  if (!finished || finished.joinId !== seam.id) return { lengths };
  const { backing, back, pleat } = finished.plan;
  const before = backing.filter(({ arcMm }) => arcMm <= pleat.first.arcMm + 1e-6);
  const after = backing.filter(({ arcMm }) => arcMm >= pleat.last.arcMm - 1e-6);
  const first = { samples: before.map(({ sewing }) => sewing), lengthMm: pleat.first.arcMm };
  const second = { samples: after.map(({ sewing }) => sewing), lengthMm: back.lengthMm - pleat.last.arcMm };
  const reverse = finished.joinBackSide === 1 && seam.direction === 'reversed';
  const runs = reverse
    ? [{ ...second, samples: second.samples.reverse() }, { ...first, samples: first.samples.reverse() }]
    : [first, second];
  return { lengths, backing: { side: finished.joinBackSide, runs } };
}
