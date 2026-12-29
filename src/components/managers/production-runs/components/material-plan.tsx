import { colourwayName } from './run-composition';
import { useQueryClient } from '@tanstack/react-query';
import {
  MaterialPlanBlocker,
  MaterialPlanContribution,
  MaterialPlanRow,
  common_ProductionRun,
  googletype_Decimal,
} from 'api/proto-http/admin';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { useMaterials } from 'components/managers/materials/components/useMaterials';
import {
  IssueStockModal,
  MovementTarget,
} from 'components/managers/materials/components/movement-modals';
import { wireInt } from 'components/managers/tech-card/components/schema';
import { useTechCard } from 'components/managers/tech-cards/components/useTechCardQuery';
import { ROUTES, SECTION } from 'constants/routes';
import { notify } from 'lib/stores/store';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, CalloutBox, DataTable, EmptyCell, GroupLabel, Row, Text, useDoneFlash } from 'ui';
import { decimalToInput } from 'utils/decimal';
import { productionRunKeys, useMaterialPlan } from './useProductionRuns';

const num = (d?: googletype_Decimal) => decimalToInput(d) || '0';
const isShort = (r: MaterialPlanRow) => Number(r.shortage?.value) > 0;
// What is still to go into the run: need − already issued. The issue dialog opens on it, not on
// the warehouse shortage (which is 0 whenever stock covers the need).
const toIssue = (r?: MaterialPlanRow): string => {
  const left = Number(r?.required?.value ?? 0) - Number(r?.issued?.value ?? 0);
  return left > 0 ? String(Math.round(left * 1000) / 1000) : '';
};
// issued_variance (gap-04): signed issued − required. Blank until anything is issued; a material
// issued exactly per plan shows an explicit "0" — '—' would read as "untouched".
const variance = (d?: googletype_Decimal, issued?: googletype_Decimal) => {
  const n = Number(d?.value);
  if (!d?.value || !Number.isFinite(n)) return '—';
  if (n === 0) return Number(issued?.value) > 0 ? '0' : '—';
  return `${n > 0 ? '+' : ''}${Number(n.toFixed(3))}`;
};

// One slot's contributions, grouped for the breakdown. Keys pass through wireInt — the generated
// types say number but grpc-gateway serializes int64 as a JSON string.
type SlotGroup = {
  key: string;
  slotName: string;
  section: string;
  rows: MaterialPlanContribution[];
};

type BlockerGroup = {
  key: number;
  slotName: string;
  colorwayCount: number;
  plannedQty: number;
  reasons: string[];
};

const sectionLabel = (s?: string) =>
  (s ?? '').replace('TECH_CARD_BOM_SECTION_', '').toLowerCase().replace('unknown', '');

// Estimated material requirement of the run against warehouse stock (NF-06). Two layers with
// distinct jobs (mirroring the response): the ARTICLES table is the only carrier of stock figures
// (an article shared by two slots has ONE pile of stock, counted once); the BY-SLOT breakdown is
// the factory spec — which role, which colourway, which article, how much — with no stock columns.
// Blockers (slot × colourway the plan could NOT count) surface first: a plan that silently drops a
// slot reads as "no shortage" and the run sews the wrong zip.
export function MaterialPlan({
  run,
  canEdit,
  locked = false,
  isAux = false,
}: {
  run: common_ProductionRun;
  canEdit: boolean;
  isAux?: boolean;
  // A material issue requires an OPEN run (planned/in_progress — checkRunOpen). On a received or
  // closed run the backend rejects every issue, so the button is withheld rather than offered and
  // then refused. The plan itself stays readable: it is still the record of what the run needed.
  locked?: boolean;
}) {
  const qc = useQueryClient();
  const copied = useDoneFlash();
  // Issuing stock is a warehouse write — gate on the same section the warehouse module uses,
  // or a production-only account gets a button that 403s at submit.
  const { canWrite } = usePermissions();
  const canIssue = canEdit && !locked && canWrite(SECTION.techCards);
  const runId = run.id ?? 0;
  const { data, isLoading, isError, refetch, isFetching } = useMaterialPlan(runId, runId > 0);
  const rows = data?.rows ?? [];
  const caveats = data?.caveats ?? [];
  const blockers: MaterialPlanBlocker[] = data?.blockers ?? [];
  const contributions: MaterialPlanContribution[] = data?.contributions ?? [];

  const blockerGroups = useMemo<BlockerGroup[]>(() => {
    const bySlot = new Map<
      number,
      {
        slotName: string;
        colorways: Set<string>;
        plannedQty: number;
        reasons: Set<string>;
      }
    >();
    for (const blocker of blockers) {
      const key = wireInt(blocker.bomItemId);
      let group = bySlot.get(key);
      if (!group) {
        group = {
          slotName: blocker.slotName?.trim() || 'slot',
          colorways: new Set<string>(),
          plannedQty: 0,
          reasons: new Set<string>(),
        };
        bySlot.set(key, group);
      } else if (group.slotName === 'slot' && blocker.slotName?.trim()) {
        group.slotName = blocker.slotName.trim();
      }
      const colorwayId = wireInt(blocker.colorwayId);
      group.colorways.add(
        colorwayId ? `id:${colorwayId}` : `name:${blocker.colorwayName?.trim() || 'unknown'}`,
      );
      group.plannedQty += Number(blocker.plannedQty) || 0;
      if (blocker.reason?.trim()) group.reasons.add(blocker.reason.trim());
    }
    return [...bySlot.entries()].map(([key, group]) => ({
      key,
      slotName: group.slotName,
      colorwayCount: group.colorways.size,
      plannedQty: group.plannedQty,
      reasons: [...group.reasons],
    }));
  }, [blockers]);
  const visibleBlockerGroups = blockerGroups.slice(0, 8);
  const hiddenBlockerGroups = blockerGroups.length - visibleBlockerGroups.length;

  const slotGroups = useMemo<SlotGroup[]>(() => {
    const bySlot = new Map<string, SlotGroup>();
    for (const c of contributions) {
      const key = String(wireInt(c.bomItemId)) + ':' + (c.slotName ?? '');
      let g = bySlot.get(key);
      if (!g) {
        g = { key, slotName: c.slotName || '—', section: sectionLabel(c.section), rows: [] };
        bySlot.set(key, g);
      }
      g.rows.push(c);
    }
    return [...bySlot.values()];
  }, [contributions]);

  // The run's colourways (products) so an issue can be attributed to the one it was cut for
  // (gap-07 v2 C). R1: a colourway is a product; useTechCard's live AdminColorwayRef[] is the
  // same source lines-grid.tsx uses — the name is the colourway's own.
  const techCardId = run.run?.techCardId ?? 0;
  const { data: techCard } = useTechCard(techCardId ? techCardId : undefined);
  const { data: materialsData } = useMaterials('', true, isAux);
  const materialById = useMemo(
    () => new Map((materialsData?.materials ?? []).map((material) => [material.id ?? 0, material])),
    [materialsData?.materials],
  );
  // Before a plan the server has nothing to multiply the norm by and returns no rows — that is «no
  // plan yet», not «no norm».
  const plannedTotal = (run.run?.lines ?? []).reduce((s, l) => s + (l.plannedQty ?? 0), 0);
  const noPlan = isAux && plannedTotal === 0;
  const noNormSlots =
    isAux && !noPlan && rows.length === 0 ? techCard?.techCard?.bomItems ?? [] : [];
  const colorways = useMemo(
    () =>
      (techCard?.colorways ?? [])
        .filter((cw) => (cw.colorwayId ?? 0) > 0)
        .map((cw) => ({ productId: cw.colorwayId ?? 0, label: colourwayName(cw) })),
    [techCard?.colorways],
  );

  const [issue, setIssue] = useState<{ target: MovementTarget; qty: string } | undefined>();

  const copyShortage = async () => {
    const text = rows
      .filter(isShort)
      .map((r) => `${r.materialName} — ${num(r.shortage)} ${r.unit ?? ''}`.trim())
      .join('; ');
    // The button only shows with a shortage on screen.
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copied.flash();
    } catch {
      notify({ sev: 'error', subject: 'SHORTAGE', text: 'not copied', bad: 'clipboard blocked' });
    }
  };

  return (
    <div className='flex flex-col gap-2'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Text variant='uppercase' size='small'>
          material plan
          {locked ? (
            <span className='ml-2 lowercase text-labelColor'>
              · the run is closed — materials can't be issued
            </span>
          ) : null}
        </Text>
        <div className='flex items-center gap-2'>
          {rows.some(isShort) ? (
            <Button
              type='button'
              variant='secondary'
              size='lg'
              className='uppercase'
              done={copied.on && 'copied'}
              onClick={copyShortage}
            >
              copy shortage
            </Button>
          ) : null}
          <Button
            type='button'
            variant='secondary'
            size='lg'
            className='uppercase'
            disabled={isFetching}
            onClick={() => refetch()}
          >
            {isFetching ? 'refreshing…' : 'refresh'}
          </Button>
        </div>
      </div>

      {blockers.length > 0 ? (
        <CalloutBox tone='warning' className='flex flex-col gap-1'>
          <Text
            size='micro'
            variant='label'
            tracking='label'
            component='span'
            className='font-bold uppercase'
          >
            {isAux ? 'no norm' : 'not counted — the plan is incomplete'}
          </Text>
          {visibleBlockerGroups.map((group) => (
            <Text key={group.key} size='small'>
              {isAux
                ? `${group.slotName} — no norm`
                : `${group.slotName} — ${group.colorwayCount} ${
                    group.colorwayCount === 1 ? 'colourway' : 'colourways'
                  }, ${group.plannedQty} pcs: ${group.reasons.join('; ') || 'not counted'}`}
            </Text>
          ))}
          {hiddenBlockerGroups > 0 ? (
            <Text size='small' variant='label'>
              +{hiddenBlockerGroups} more
            </Text>
          ) : null}
          {isAux ? (
            <Link to={`${ROUTES.techCards}/${techCardId}`} className='text-textBaseSize underline'>
              tech card ↗
            </Link>
          ) : (
            <Text variant='inactive' size='small'>
              fix the recipe on the{' '}
              <Link to={`${ROUTES.techCards}/${techCardId}`} className='underline'>
                tech card ↗
              </Link>
            </Text>
          )}
        </CalloutBox>
      ) : null}

      {isLoading ? (
        <Text size='small'>loading…</Text>
      ) : isError ? (
        <Text size='small'>Material plan is unavailable.</Text>
      ) : noPlan ? (
        <Text variant='inactive' size='small'>
          no plan yet
        </Text>
      ) : noNormSlots.length > 0 ? (
        <div className='flex flex-col'>
          {noNormSlots.map((slot, index) => {
            const material = materialById.get(wireInt(slot.materialId));
            const materialImage =
              material?.image?.media?.thumbnail?.mediaUrl ||
              material?.image?.media?.compressed?.mediaUrl ||
              material?.image?.media?.fullSize?.mediaUrl;
            return (
              <Row
                key={slot.lineKey || slot.id || index}
                tone='error'
                label={
                  <span className='flex min-w-0 items-center gap-2'>
                    <span className='size-8 shrink-0 overflow-hidden border border-textColor bg-pageBg'>
                      {materialImage ? (
                        <img src={materialImage} alt='' className='size-full object-cover' />
                      ) : (
                        <span
                          aria-hidden
                          className='block size-full'
                          style={material?.color ? { backgroundColor: material.color } : undefined}
                        />
                      )}
                    </span>
                    <span className='truncate'>
                      {slot.name || material?.name || `slot ${index + 1}`}
                    </span>
                  </span>
                }
                value='no norm'
              />
            );
          })}
        </div>
      ) : rows.length === 0 && blockers.length === 0 ? (
        <Text variant='inactive' size='small'>
          {isAux
            ? 'no bom slots · '
            : "no material requirement — the card's colourways have no linked materials with norms · "}
          <Link to={`${ROUTES.techCards}/${techCardId}`} className='underline'>
            {isAux ? 'tech card ↗' : 'open tech card ↗'}
          </Link>
        </Text>
      ) : rows.length === 0 ? null : isAux ? (
        <DataTable className='table-fixed'>
          <colgroup>
            <col />
            <col className='w-14 sm:w-auto' />
            <col className='w-14 sm:w-auto' />
            <col className='hidden sm:table-column' />
            {canIssue ? <col className='w-16 sm:w-auto' /> : null}
          </colgroup>
          <thead>
            <tr>
              <th data-align='left'>material</th>
              <th>need</th>
              <th>issued</th>
              <th className='hidden sm:table-cell'>sum</th>
              {canIssue ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {slotGroups.flatMap((group) =>
              group.rows.map((contribution, index) => {
                const materialId = wireInt(contribution.materialId);
                const material = materialById.get(materialId);
                const planRow = rows.find((row) => wireInt(row.materialId) === materialId);
                const image =
                  material?.image?.media?.thumbnail?.mediaUrl ||
                  material?.image?.media?.compressed?.mediaUrl ||
                  material?.image?.media?.fullSize?.mediaUrl;
                const issued = Number(planRow?.issued?.value) || 0;
                const price = Number(material?.latestPrice?.price?.value);
                const sum = Number.isFinite(price) ? (
                  `${Number((issued * price).toFixed(2))} ${material?.latestPrice?.currency || ''}`
                ) : (
                  <EmptyCell />
                );
                return (
                  <tr key={`${group.key}-${materialId}-${index}`}>
                    <td data-align='left'>
                      <span className='flex min-w-0 items-center gap-2'>
                        <span className='hidden size-8 shrink-0 overflow-hidden border border-textColor bg-pageBg sm:block'>
                          {image ? (
                            <img src={image} alt='' className='size-full object-cover' />
                          ) : (
                            <span
                              aria-hidden
                              className='block size-full'
                              style={
                                material?.color ? { backgroundColor: material.color } : undefined
                              }
                            />
                          )}
                        </span>
                        <span className='min-w-0'>
                          <span className='block truncate'>{group.slotName}</span>
                          <span className='block truncate text-labelColor'>
                            {contribution.materialName || material?.name || `#${materialId}`}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td>
                      {num(contribution.required)} {contribution.unit}
                    </td>
                    <td>
                      {num(planRow?.issued)} {planRow?.unit}
                    </td>
                    <td className='hidden sm:table-cell'>{sum}</td>
                    {canIssue ? (
                      <td>
                        <Button
                          type='button'
                          variant='secondary'
                          size='xs'
                          className='uppercase'
                          onClick={() =>
                            setIssue({
                              target: {
                                materialId,
                                materialLabel:
                                  contribution.materialName || material?.name || `#${materialId}`,
                                unit: contribution.unit ?? '',
                                onHand: decimalToInput(planRow?.onHand) || '0',
                              },
                              qty: toIssue(planRow),
                            })
                          }
                        >
                          issue…
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                );
              }),
            )}
          </tbody>
        </DataTable>
      ) : (
        <DataTable className='max-sm:block max-sm:[&_tbody]:block max-sm:[&_td]:min-w-0 max-sm:[&_td]:border-0 max-sm:[&_td]:px-0 max-sm:[&_td]:text-left max-sm:[&_td]:wrap-anywhere'>
          <thead className='max-sm:sr-only'>
            <tr>
              <th>material</th>
              <th>required</th>
              <th>on hand</th>
              <th>issued</th>
              <th>Δ vs plan</th>
              <th>shortage</th>
              {canIssue ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={wireInt(r.materialId)}
                className='max-sm:grid max-sm:grid-cols-3 max-sm:items-center max-sm:gap-x-2 max-sm:border-b max-sm:border-hairline max-sm:py-1 max-sm:last:border-b-0'
              >
                <td className='max-sm:col-span-full max-sm:font-bold'>
                  {r.materialName}
                  {r.hasSizeNorms === false ? (
                    <Text variant='inactive' size='small'>
                      per-garment norm (rough)
                    </Text>
                  ) : null}
                </td>
                <td>
                  <MaterialColumnLabel>required</MaterialColumnLabel>
                  {num(r.required)} {r.unit}
                </td>
                <td>
                  <MaterialColumnLabel>on hand</MaterialColumnLabel>
                  {num(r.onHand)}
                </td>
                <td>
                  <MaterialColumnLabel>issued</MaterialColumnLabel>
                  {num(r.issued)}
                </td>
                <td title='issued − required: >0 over-issued (scrap/overuse), <0 leftover'>
                  <MaterialColumnLabel>Δ vs plan</MaterialColumnLabel>
                  {variance(r.issuedVariance, r.issued)}
                </td>
                <td className={isShort(r) ? 'font-bold' : ''}>
                  <MaterialColumnLabel>shortage</MaterialColumnLabel>
                  {isShort(r) ? '! ' : ''}
                  {num(r.shortage)}
                </td>
                {canIssue ? (
                  <td>
                    <Button
                      type='button'
                      variant='secondary'
                      className='uppercase max-sm:w-full'
                      onClick={() =>
                        setIssue({
                          target: {
                            materialId: wireInt(r.materialId),
                            materialLabel: r.materialName ?? `#${r.materialId}`,
                            unit: r.unit ?? '',
                            onHand: decimalToInput(r.onHand) || '0',
                          },
                          qty: toIssue(r),
                        })
                      }
                    >
                      issue…
                    </Button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}

      {!isAux && slotGroups.length > 0 ? (
        <div className='flex flex-col'>
          <GroupLabel>by slot — the factory spec (no stock figures here)</GroupLabel>
          {slotGroups.map((g) => (
            <div key={g.key} className='mb-1'>
              <Text size='small' className='font-bold'>
                {g.slotName}
                {g.section ? (
                  <Text variant='inactive' size='micro' component='span' className='uppercase'>
                    {' '}
                    · {g.section}
                  </Text>
                ) : null}
              </Text>
              <DataTable>
                <tbody>
                  {g.rows.map((c, i) => (
                    <tr key={`${wireInt(c.colorwayId)}-${wireInt(c.materialId)}-${i}`}>
                      <td className='w-1/3'>{c.colorwayName || `#${c.colorwayId}`}</td>
                      <td data-align='left'>
                        {c.materialName || <EmptyCell />}
                        {c.pinned ? (
                          ''
                        ) : (
                          <Text variant='inactive' size='micro' component='span'>
                            {' '}
                            (default)
                          </Text>
                        )}
                      </td>
                      <td>
                        {num(c.required)} {c.unit}
                        {c.hasSizeNorms === false ? ' ~' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </div>
          ))}
        </div>
      ) : null}

      {caveats.length > 0 ? (
        <div className='flex flex-col gap-0.5'>
          {caveats.map((c, i) => (
            <Text key={i} variant='inactive' size='small'>
              · {c}
            </Text>
          ))}
        </div>
      ) : null}

      {issue ? (
        <IssueStockModal
          open
          onOpenChange={(v) => {
            if (!v) {
              setIssue(undefined);
              // Refresh the plan's issued/shortage and the run's actuals after a booking.
              qc.invalidateQueries({ queryKey: productionRunKeys.detail(runId) });
            }
          }}
          target={issue.target}
          defaultTarget={{ productionRunId: runId }}
          defaultQty={issue.qty}
          lockTarget
          colorways={colorways}
        />
      ) : null}
    </div>
  );
}

function MaterialColumnLabel({ children }: { children: string }) {
  return (
    <Text
      component='span'
      aria-hidden='true'
      variant='label'
      size='micro'
      className='block uppercase sm:hidden'
    >
      {children}
    </Text>
  );
}
