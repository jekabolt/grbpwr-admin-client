import { common_Sample, common_TechCardListItem } from 'api/proto-http/admin';
import { useInfiniteTechCards } from 'components/managers/tech-cards/components/useTechCardQuery';
import { sampleLabel, SampleThumb } from 'components/managers/tech-card/components/sample-picker';
import { sampleRoundLabel } from 'components/managers/tech-card/components/sample-options';
import { useSamples } from 'components/managers/tech-card/components/useSamples';
import { findInDictionary } from 'lib/features/findInDictionary';
import { useDictionary } from 'lib/providers/dictionary-provider';
import { useState } from 'react';
import { Input, Media, Placeholder, Text, Tile, Tiles } from 'ui';

const TILE_MIN = 104;

function Thumb({ url }: { url?: string }) {
  if (!url) return <Placeholder aspect='square' />;
  return <Media src={url} alt='' aspectRatio='1/1' fit='cover' />;
}

/** The new-fitting step one: every tech card as a small tile, a search over them. */
export function TechCardTiles({ onPick }: { onPick: (card: common_TechCardListItem) => void }) {
  const [query, setQuery] = useState('');
  const { data, isLoading } = useInfiniteTechCards({ name: query.trim() || undefined }, 60);
  const cards = data?.pages.flatMap((p) => p.techCards ?? []) ?? [];
  return (
    <div className='grid gap-stack'>
      <Input
        name='techCardSearch'
        value={query}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
        inputMode='search'
        placeholder='search'
        aria-label='search tech cards'
        className='max-w-xs'
      />
      {cards.length === 0 ? (
        <Text size='small' variant='inactive'>
          {isLoading ? 'loading…' : 'nothing found'}
        </Text>
      ) : (
        <Tiles min={TILE_MIN}>
          {cards.map((tc) => (
            <Tile
              key={tc.id}
              onClick={() => onPick(tc)}
              media={<Thumb url={tc.previewUrl} />}
              name={tc.name || tc.styleNumber || 'untitled'}
              sub={tc.name ? tc.styleNumber : undefined}
            />
          ))}
        </Tiles>
      )}
    </div>
  );
}

/** Step two: the picked card's samples; a click starts the fitting. */
export function SampleTiles({
  techCardId,
  busyId,
  onPick,
}: {
  techCardId: number;
  busyId: number;
  onPick: (id: number) => void;
}) {
  const { dictionary } = useDictionary();
  const { data, isLoading } = useSamples(techCardId);
  const samples = data?.samples ?? [];
  const sizeName = (s: common_Sample) =>
    s.sample?.sizeId
      ? String(findInDictionary(dictionary, s.sample.sizeId, 'size') || s.sample.sizeId)
      : undefined;
  if (!samples.length)
    return (
      <Text size='small' variant='inactive'>
        {isLoading ? 'loading…' : 'no samples'}
      </Text>
    );
  return (
    <Tiles min={TILE_MIN}>
      {samples.map((s) => (
        <Tile
          key={s.id}
          selected={s.id === busyId}
          onClick={() => onPick(s.id ?? 0)}
          media={<SampleThumb sample={s} />}
          name={sampleLabel(s, sizeName(s))}
          sub={sampleRoundLabel(s.sample?.roundNumber)}
        />
      ))}
    </Tiles>
  );
}

/** The picked card, as the same small tile. */
export function PickedStyleTile({
  card,
  fallbackName,
}: {
  card?: common_TechCardListItem;
  fallbackName?: string;
}) {
  return (
    <Tiles min={TILE_MIN}>
      <Tile
        media={<Thumb url={card?.previewUrl} />}
        name={card?.name || fallbackName || card?.styleNumber || '…'}
        sub={card?.name ? card.styleNumber : undefined}
      />
    </Tiles>
  );
}
