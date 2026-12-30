import { watchSchema, type Watch } from '../desk-rule-schema';
import { edgePositionSchema } from './edge-position';
import { z } from 'zod';
import { contourBackup, contourStamp } from '../contour-storage';
import { shirtWorkspaceIdentity } from '../fixture';
import { offsetDraft, type EdgeCommand, type BeginOffset } from './seam-offset';

const command = z.object({
  side: z.union([z.literal(0), z.literal(1)]),
  line: z.enum(['stitch', 'cut']),
  mm: z
    .number()
    .finite()
    .refine((n) => n !== 0),
  blend: z.number().finite().nonnegative().optional(),
  keepChest: z.boolean().optional(),
  depth: z.boolean().optional(),
  positions: z.array(edgePositionSchema).optional(),
});
const schema = z.object({
  version: z.string(),
  watch: watchSchema.optional(),
  drawing: z.string().min(1).optional(),
  zoom: z.boolean().optional(),
  camera: z
    .object({
      zoom: z.number().min(1).max(12),
      x: z.number().min(-0.5).max(0.5),
      y: z.number().min(-0.5).max(0.5),
    })
    .refine(({ zoom, x, y }) => Math.max(Math.abs(x), Math.abs(y)) <= (1 - 1 / zoom) / 2)
    .optional(),
  result: z.string(),
  past: z.array(command),
  future: z.array(command),
  active: z.union([z.literal(0), z.literal(1)]),
});

type Draft = ReturnType<typeof offsetDraft>;
function signature(plan: ReturnType<BeginOffset>) {
  if ('root' in plan)
    return contourStamp([
      plan.root.version,
      plan.root.geometry,
      plan.root.edits,
      plan.root.candidate.authoredPatternMarks,
    ]);
  const { doc } = plan;
  return contourStamp([
    doc.geometry,
    doc.edits,
    doc.seams,
    doc.marks,
    doc.fasteners,
    doc.darts,
    doc.elastic,
    doc.poms,
    doc.raw.gradingOrigin,
  ]);
}

// Use Contour's compare-before-write backup, but keep the seam commands
// isolated from a free contour session and from the actual project entries.
export function edgeHistory(plan: ReturnType<BeginOffset>, seam: string) {
  const f = 'root' in plan ? plan.root.candidate : plan.doc.fixture;
  const backup = contourBackup(
    'grade-edge:1:' + JSON.stringify([shirtWorkspaceIdentity(f), f.projection.sizeToken, seam]),
  );
  const version = signature(plan);
  return {
    ...backup,
    keep(
      draft: Draft,
      past: EdgeCommand[],
      future: EdgeCommand[],
      active: number,
      watch?: Watch,
      view?: { drawing?: string; zoom: boolean; camera?: import('./fit-paper').PaperView },
    ) {
      backup.save({
        version,
        result: signature(draft?.next ?? plan),
        past,
        future,
        active,
        watch,
        drawing: view?.drawing,
        zoom: view?.zoom,
        camera: view?.camera,
      });
    },
    restore() {
      backup.check();
      const saved = schema.safeParse(JSON.parse(backup.read() ?? 'null'));
      if (!saved.success || saved.data.version !== version)
        throw Error('The saved pattern changed. This draft cannot be replayed.');
      const { past, future, active, result } = saved.data;
      const draft = offsetDraft(plan, seam, past);
      if (signature(draft?.next ?? plan) !== result)
        throw Error('The restored edges differ from the draft.');
      return {
        draft,
        past,
        future,
        active,
        watch: saved.data.watch,
        drawing: saved.data.drawing,
        zoom: saved.data.zoom ?? false,
        camera: saved.data.camera,
      };
    },
  };
}
