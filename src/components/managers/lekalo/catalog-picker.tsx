import { useState, type ChangeEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { adminService, authService } from 'api/api';
import { deviceGeneration, readAuthToken, writeAuthToken } from 'api/auth-headers';
import type { common_Material } from 'api/proto-http/admin';
import { materialSpec } from 'components/managers/materials/components/material-code';
import { MaterialThumb } from 'components/managers/materials/components/material-thumb';
import { useMaterials } from 'components/managers/materials/components/useMaterials';
import { decimalToInput } from 'utils/decimal';
import { Button, Input, Select, Text } from 'ui';
import GenericPopover from 'components/managers/lekalo/vendor/ui/components/popover';
import { z } from 'zod';
import { LABEL_BOM_SECTION } from 'components/managers/tech-card/components/label-bom';
import { labelKindOfMaterial } from 'components/managers/tech-card/components/label-material-kind';
import {
  finishMaterialLabel,
  type FinishMaterial,
  type FinishMaterialGroup,
} from './finish-material';

export const catalogFabricSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  gsm: z.number().positive().optional(),
  color: z.string().optional(),
  hex: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  roughness: z.number().min(0).max(1),
});
export type CatalogFabric = z.infer<typeof catalogFabricSchema>;

export function catalogFabric(material: common_Material): CatalogFabric {
  const gsm = Number(decimalToInput(material.fabricAttrs?.weightGsm ?? material.fabricWeightGsm));
  const color = material.color?.trim();
  const normalized = color?.toLowerCase();
  const neutralColors: Readonly<Record<string, string>> = {
    black: '#272729',
    white: '#f2f0e9',
    navy: '#27344f',
    blue: '#456a8d',
    grey: '#767575',
    gray: '#767575',
    beige: '#c7ac85',
    brown: '#795a49',
    red: '#963947',
    green: '#526a50',
    чёрный: '#272729',
    белый: '#f2f0e9',
    серый: '#767575',
    синий: '#456a8d',
    бежевый: '#c7ac85',
  };
  const fullName = [material.code, material.name].filter(Boolean).join(' · ');
  const hex =
    color && /^#[0-9a-f]{6}$/i.test(color) ? color : normalized && neutralColors[normalized];
  const description = `${material.name ?? ''} ${material.spec ?? ''}`.toLowerCase();
  const roughness = /satin|silk|атлас|ш[её]лк/.test(description)
    ? 0.39
    : /denim|wool|linen|деним|л[её]н|шерст/.test(description)
      ? 0.9
      : 0.72;
  return {
    id: Number(material.id),
    name: fullName || `Fabric #${material.id}`,
    color,
    hex: hex || undefined,
    gsm: gsm > 0 ? gsm : undefined,
    roughness,
  };
}

export function estimateFabricPreset(fabric: CatalogFabric) {
  return (fabric.gsm ?? 180) <= 150
    ? 'visual-light-woven'
    : (fabric.gsm ?? 180) >= 300
      ? 'visual-heavy-woven'
      : 'visual-medium-woven';
}

export function useWorkspaceModels(authVersion: number) {
  return useQuery({
    queryKey: ['lekalo', 'fit-models', authVersion],
    enabled: Boolean(readAuthToken()),
    retry: false,
    queryFn: () =>
      adminService.ListModels({
        limit: 50,
        offset: 0,
        orderFactor: undefined,
        gender: undefined,
        name: undefined,
      }),
  });
}

export function ShirtCatalogPicker({
  selected,
  onPick,
  presets,
  onPreset,
  value,
  disabled,
  onSignedIn,
}: {
  selected?: CatalogFabric;
  onPick: (value: CatalogFabric) => void;
  presets: { value: string; label: string }[];
  onPreset: (value: string) => void;
  value: string;
  disabled: boolean;
  onSignedIn: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [stockOnly, setStockOnly] = useState(false);
  const [signedIn, setSignedIn] = useState(() => Boolean(readAuthToken()));
  const catalog = useMaterials('', false, open && signedIn);
  const stock = useQuery({
    queryKey: ['lekalo', 'fabric-stock'],
    retry: false,
    enabled: open && signedIn,
    queryFn: () =>
      adminService.ListMaterialStock({
        section: '',
        q: '',
        withStockOnly: false,
        belowMinOnly: false,
      }),
  });
  const quantities = new Map(
    (stock.data?.rows ?? []).map((row) => [
      Number(row.material?.id),
      decimalToInput(row.onHand) || '0',
    ]),
  );
  const catalogErrorStatus = (catalog.error as (Error & { status?: number }) | null)?.status;
  const needsSignIn = !signedIn || catalogErrorStatus === 401;
  const matches = (catalog.data?.materials ?? [])
    .filter((material) => {
      if (!(Number(material.id) > 0) || material.archived) return false;
      if (
        material.materialClass !== 'MATERIAL_CLASS_FABRIC' &&
        !['TECH_CARD_BOM_SECTION_FABRIC', 'TECH_CARD_BOM_SECTION_LINING'].includes(
          material.section ?? '',
        )
      )
        return false;
      if (stockOnly && Number(quantities.get(Number(material.id)) ?? '0') <= 0) return false;
      return [material.name, material.code, material.color, materialSpec(material)]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase());
    })
    .sort(
      (a, b) =>
        Number(Number(quantities.get(Number(b.id))) > 0) -
        Number(Number(quantities.get(Number(a.id))) > 0),
    );
  return (
    <div className='space-y-2'>
      <GenericPopover
        open={open}
        onOpenChange={setOpen}
        noTail
        triggerProps={{
          disabled,
          'aria-label': 'Choose material',
          className: 'max-w-full border border-borderColor bg-bgColor px-2 py-1',
        }}
        openElement={
          <Text component='span' size='micro' className='truncate'>
            {selected?.name ?? 'Choose warehouse fabric'}
          </Text>
        }
      >
        <div className='w-80 max-w-[calc(100vw-2rem)] space-y-2' aria-label='Fabric library'>
          {needsSignIn ? (
            <WarehouseSignIn
              onSignedIn={() => {
                setSignedIn(true);
                onSignedIn();
                void catalog.refetch();
                void stock.refetch();
              }}
            />
          ) : (
            <>
              <Input
                name='fabric-search'
                inputMode='search'
                placeholder='search fabrics'
                aria-label='Search fabrics'
                value={search}
                onChange={(event: ChangeEvent<HTMLInputElement>) => setSearch(event.target.value)}
              />
              <Button
                type='button'
                size='xs'
                variant='secondary'
                aria-pressed={stockOnly}
                disabled={!stock.isSuccess}
                onClick={() => setStockOnly(!stockOnly)}
              >
                In stock
              </Button>
              {stock.isError && (
                <Text component='p' size='micro' role='status'>
                  Warehouse availability is temporarily unavailable.
                </Text>
              )}
              {catalog.isError ? (
                <div className='flex items-center justify-between gap-2'>
                  <Text component='p' role='status' size='micro'>
                    {catalogErrorStatus === 403
                      ? 'This account does not have access to the material catalog.'
                      : 'The material catalog is temporarily unavailable.'}
                  </Text>
                  <Button
                    type='button'
                    size='xs'
                    variant='secondary'
                    onClick={() => {
                      void catalog.refetch();
                      void stock.refetch();
                    }}
                  >
                    Retry
                  </Button>
                </div>
              ) : catalog.isLoading ? (
                <Text component='p' size='micro' role='status'>
                  Loading fabrics…
                </Text>
              ) : (
                <ul
                  className='max-h-80 divide-y divide-hairline overflow-y-auto'
                  aria-label='Warehouse fabrics'
                >
                  {matches.map((material) => {
                    const fabric = catalogFabric(material);
                    const qty = stock.isSuccess ? quantities.get(fabric.id) ?? '0' : undefined;
                    return (
                      <li key={fabric.id}>
                        <Button
                          type='button'
                          variant='default'
                          onClick={() => {
                            onPick(fabric);
                            setOpen(false);
                          }}
                          className='flex h-auto w-full items-center gap-2 p-2 text-left hover:bg-pageBg'
                          aria-pressed={selected?.id === fabric.id}
                        >
                          <MaterialThumb material={material} size='sm' />
                          <span className='min-w-0 flex-1'>
                            <span className='block break-words'>{fabric.name}</span>
                            <span className='block text-micro text-labelColor'>
                              {materialSpec(material)}
                            </span>
                          </span>
                          {qty !== undefined && (
                            <span className='shrink-0 text-micro'>
                              {qty} {material.unit}
                            </span>
                          )}
                        </Button>
                      </li>
                    );
                  })}
                  {!matches.length && <li className='p-2 text-micro'>No matching fabrics.</li>}
                </ul>
              )}
            </>
          )}
        </div>
      </GenericPopover>
      <Select
        name='preview-fabric'
        placeholder='Preview fabric'
        items={presets}
        value={selected ? '' : value}
        onValueChange={onPreset}
        disabled={disabled}
      />
    </div>
  );
}

function WarehouseSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [loginError, setLoginError] = useState('');
  const [loginPending, setLoginPending] = useState(false);
  return (
    <form
      className='space-y-2'
      onSubmit={async (event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        setLoginPending(true);
        setLoginError('');
        try {
          const gen = deviceGeneration();
          const data = await authService.Login({
            username: String(fields.get('username') ?? ''),
            password: String(fields.get('password') ?? ''),
          });
          if (!data.authToken) {
            setLoginError('Could not sign in to the material catalog.');
            return;
          }
          writeAuthToken(data.authToken, gen);
          onSignedIn();
        } catch (error) {
          setLoginError(
            (error as Error & { status?: number }).status &&
              (error as Error & { status?: number }).status! < 500
              ? 'Could not sign in to the material catalog.'
              : 'The material catalog is temporarily unavailable.',
          );
        } finally {
          setLoginPending(false);
        }
      }}
    >
      <Text component='p' size='micro'>
        Sign in to see the warehouse catalog and availability.
      </Text>
      <Input
        name='username'
        placeholder='Username'
        aria-label='Username'
        autoComplete='username'
        required
      />
      <Input
        name='password'
        type='password'
        placeholder='Password'
        aria-label='Password'
        autoComplete='current-password'
        required
      />
      <Button type='submit' size='xs' variant='main' disabled={loginPending}>
        Sign in
      </Button>
      {loginError && (
        <Text component='p' role='alert' variant='errorLabel'>
          {loginError}
        </Text>
      )}
    </form>
  );
}

export type WarehouseButton = {
  article: FinishMaterial;
  diameterMm?: number;
  button?: 'two-hole' | 'three-hole' | 'four-hole';
  color?: string;
};

function warehouseButton(material: common_Material): WarehouseButton | undefined {
  const article = articleFromMaterial(material);
  if (!article) return;
  const count = material.hardwareAttrs?.buttonHoles;
  const button =
    count === 2 ? 'two-hole' : count === 3 ? 'three-hole' : count === 4 ? 'four-hole' : undefined;
  const name = material.name?.trim();
  if (
    !button &&
    !/(?:^|[^a-z])(?:under[ -]?buttons?|backing[ -]?buttons?|buttons?)(?:[^a-z]|$)|пуговиц/iu.test(
      name ?? '',
    ) &&
    !(
      material.materialClass === 'MATERIAL_CLASS_HARDWARE' &&
      /(?:^|[^a-z])buttons?(?:[^a-z]|$)|пуговиц/iu.test(material.spec ?? '')
    )
  )
    return;
  const mm = Number(decimalToInput(material.hardwareAttrs?.diameterMm));
  return {
    article,
    diameterMm: mm >= 3 && mm <= 60 ? mm : undefined,
    button,
    color: /^#[0-9a-f]{6}$/i.test(material.color ?? '') ? material.color : undefined,
  };
}

function articleFromMaterial(material: common_Material): FinishMaterial | undefined {
  const id = Number(material.id);
  const name = material.name?.trim();
  const code = material.code?.trim() || undefined;
  if (!Number.isSafeInteger(id) || id <= 0 || material.archived || (!name && !code)) return;
  return { id, name: name || code!, code: name ? code : undefined };
}

export function ShirtButtonWarehousePicker({
  onPick,
}: {
  onPick: (button: WarehouseButton) => void;
}) {
  return <WarehouseList name='buttons' onPick={onPick} describe={warehouseButton} />;
}

export type WarehouseFinishMaterial = {
  article: FinishMaterial;
  color?: string;
  section?: common_Material['section'];
  labelKind?: string;
};

function matchesFinishGroup(material: common_Material, group: FinishMaterialGroup) {
  const words = [material.name, material.code, material.spec].join(' ');
  const section = material.section ?? '';
  const thread =
    material.materialClass === 'MATERIAL_CLASS_THREAD' ||
    section === 'TECH_CARD_BOM_SECTION_THREAD';
  const trim =
    section === 'TECH_CARD_BOM_SECTION_TRIM' || section === 'TECH_CARD_BOM_SECTION_DECORATION';
  const fabric =
    material.materialClass === 'MATERIAL_CLASS_FABRIC' ||
    section === 'TECH_CARD_BOM_SECTION_FABRIC';
  const zipper = /zipper|zip fastener|молни|молн\./iu.test(words);
  const tape = /tape|binding|piping|elastic|cord|ribbon|лента|тесьм|бейк|кант|резинк|шнур/iu.test(
    words,
  );
  switch (group) {
    case 'seam':
      return thread || trim || tape;
    case 'edge':
      return thread || trim || tape || fabric;
    case 'band':
      return fabric || trim || tape;
    case 'thread':
      return thread || /thread|нит[ьки]/iu.test(words);
    case 'zipper':
      return zipper;
    case 'tape':
      return trim || tape;
    case 'boning':
      return /boning|rigilene|регилин|косточк/iu.test(words);
    case 'interfacing':
      return (
        section === 'TECH_CARD_BOM_SECTION_INTERLINING' ||
        /fusible|interfacing|interlining|дублерин|флизелин/iu.test(words)
      );
    case 'hardware':
      return (
        !zipper &&
        !warehouseButton(material) &&
        (material.materialClass === 'MATERIAL_CLASS_HARDWARE' ||
          section === 'TECH_CARD_BOM_SECTION_HARDWARE')
      );
    case 'label':
      return section === LABEL_BOM_SECTION && labelKindOfMaterial(material) !== 'barcode';
  }
}

export function FinishMaterialField({
  group,
  article,
  label = 'Material',
  onChange,
}: {
  group: FinishMaterialGroup;
  article?: FinishMaterial;
  label?: string;
  onChange: (choice: WarehouseFinishMaterial | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className='grid min-w-0 gap-1.5'>
      <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-micro'>
        <span className='text-labelColor'>{label}</span>
        {article && <span className='min-w-0 break-words'>{finishMaterialLabel(article)}</span>}
        <Button
          type='button'
          size='xs'
          variant='underline'
          aria-expanded={open}
          aria-label={
            open
              ? 'Close warehouse for ' + label.toLowerCase()
              : article
                ? 'Change ' + label.toLowerCase()
                : 'Choose ' + label.toLowerCase() + ' from warehouse'
          }
          onClick={() => setOpen(!open)}
        >
          {open ? 'Close warehouse' : article ? 'Change article' : 'Choose from warehouse'}
        </Button>
        {article && (
          <Button
            type='button'
            size='xs'
            variant='underline'
            aria-label={'Unlink ' + label.toLowerCase()}
            onClick={() => onChange(undefined)}
          >
            Unlink
          </Button>
        )}
      </div>
      {open && (
        <WarehouseList
          name='materials'
          section={group === 'label' ? LABEL_BOM_SECTION : ''}
          allowAll={group !== 'label'}
          describe={(material, all) => {
            const article = articleFromMaterial(material);
            if (!article || (!all && !matchesFinishGroup(material, group))) return;
            return {
              article,
              color: /^#[0-9a-f]{6}$/i.test(material.color ?? '') ? material.color : undefined,
              section: material.section,
              labelKind: labelKindOfMaterial(material),
            };
          }}
          onPick={(choice) => {
            onChange(choice);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

function WarehouseList<Item extends { article: FinishMaterial }>({
  name,
  describe,
  allowAll,
  section = '',
  onPick,
}: {
  name: 'buttons' | 'materials';
  allowAll?: boolean;
  section?: typeof LABEL_BOM_SECTION | '';
  describe: (material: common_Material, all: boolean) => Item | undefined;
  onPick: (item: Item) => void;
}) {
  const [signedIn, setSignedIn] = useState(() => Boolean(readAuthToken()));
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(12);
  const [showAll, setShowAll] = useState(false);
  const catalog = useMaterials(section, false, signedIn);
  const stock = useQuery({
    queryKey: ['lekalo', 'fabric-stock', section],
    retry: false,
    enabled: signedIn,
    queryFn: () =>
      adminService.ListMaterialStock({
        section,
        q: '',
        withStockOnly: false,
        belowMinOnly: false,
      }),
  });
  const quantities = new Map(
    (stock.data?.rows ?? []).map((row) => [
      Number(row.material?.id),
      decimalToInput(row.onHand) || '0',
    ]),
  );
  const needsSignIn =
    !signedIn || (catalog.error as (Error & { status?: number }) | null)?.status === 401;
  const matches = (catalog.data?.materials ?? [])
    .flatMap((material) => {
      const item = describe(material, showAll);
      const keywords = [material.name, material.code, material.color, material.spec]
        .join(' ')
        .toLowerCase();
      return item && keywords.includes(search.trim().toLowerCase())
        ? [{ item, onHand: quantities.get(item.article.id) }]
        : [];
    })
    .sort((a, b) => Number(Number(b.onHand) > 0) - Number(Number(a.onHand) > 0));

  return (
    <section
      aria-label={'Warehouse ' + name}
      className='min-w-0 space-y-2 border border-borderColor p-2'
    >
      {needsSignIn ? (
        <WarehouseSignIn
          onSignedIn={() => {
            setSignedIn(true);
            void catalog.refetch();
            void stock.refetch();
          }}
        />
      ) : (
        <>
          <Input
            name={'warehouse-' + name + '-search'}
            aria-label={'Search warehouse ' + name}
            inputMode='search'
            placeholder='search by name or article'
            value={search}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setLimit(12);
              setSearch(event.target.value);
            }}
          />
          {allowAll && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              aria-pressed={showAll}
              onClick={() => {
                setShowAll(!showAll);
                setLimit(12);
              }}
            >
              {showAll ? 'Matching category' : 'All materials'}
            </Button>
          )}
          {catalog.isPending ? (
            <Text component='p' role='status' size='micro'>
              Loading {name}…
            </Text>
          ) : catalog.isError ? (
            <Text component='p' role='alert' size='micro'>
              The warehouse catalog is unavailable.
            </Text>
          ) : matches.length === 0 ? (
            <Text component='p' role='status' size='micro'>
              No matching {name}.
            </Text>
          ) : (
            <div className='divide-y divide-hairline'>
              {matches.slice(0, limit).map(({ item, onHand }) => (
                <button
                  key={item.article.id}
                  type='button'
                  className='flex w-full items-center justify-between gap-2 px-1 py-2 text-left text-micro hover:bg-pageBg'
                  onClick={() => onPick(item)}
                >
                  <span className='min-w-0 break-words'>{finishMaterialLabel(item.article)}</span>
                  <span className='shrink-0 text-mutedColor'>
                    {stock.isSuccess ? (onHand ?? '0') + ' in stock' : ''}
                  </span>
                </button>
              ))}
            </div>
          )}
          {matches.length > limit && (
            <Button
              type='button'
              size='xs'
              variant='underline'
              onClick={() => setLimit(limit + 12)}
            >
              Show more
            </Button>
          )}
        </>
      )}
    </section>
  );
}
