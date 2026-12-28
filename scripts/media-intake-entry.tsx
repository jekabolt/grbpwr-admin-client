// Стенд приёмки ⌘V: НАСТОЯЩИЙ хук слота, настоящая приёмная модалка, настоящий движок очереди.
//
// Здесь не переписано ничего из проверяемого. Стенд даёт только то, без чего компоненты не живут
// (клиент запросов), и рукоятки, которыми проба ЧИТАЕТ результат: сколько раз позвали владельца
// слота, с какими id и жива ли страница под свёрнутой отправкой. Вставка имитируется настоящим
// событием `paste` с настоящим `DataTransfer` — тем же путём, которым её ловит `usePasteFiles`.
//
// «Соседнее поле» рядом со слотом — не украшение: «форма кликабельна во время отправки» иначе
// доказывать нечем, а именно это владелец и просил («не убираемая модалка… так быть не должно»).
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import type { common_MediaFull } from 'api/proto-http/admin';
import { useMediaIntake } from 'components/managers/media/utils/useMediaIntake';
import { usePendingFiles } from 'components/managers/media/utils/usePendingFiles';
import { useSnackBarStore } from 'lib/stores/store';
import type { PasteAccept } from 'components/managers/media/utils/usePasteFiles';

type MountOpts = {
  allowFiles?: boolean;
  limit?: number;
  accept?: PasteAccept;
  lockAspect?: boolean;
  aspect?: number;
  purpose?: string;
  /**
   * СЛОТ ВНУТРИ ЧУЖОГО МОДАЛЬНОГО ОКНА — рабочая конфигурация, а не экзотика: ровно так приёмка
   * живёт внутри диалога выбора медиа (`media-selector.tsx`) и внутри вложений задачи. Пока
   * открыт ЛЮБОЙ модальный слой Radix, `document.body` стоит в `pointer-events: none`
   * (`react-dismissable-layer`: `ownerDocument.body.style.pointerEvents = 'none'`), и «auto»
   * возвращается только самим слоям. Свёрнутая пилюля порталится в body — то есть НЕ слой.
   */
  insideModal?: boolean;
};

type IntakeProbe = {
  mount: (opts: MountOpts) => void;
  /** Открыто ли ещё чужое модальное окно, внутри которого живёт слот. */
  hostOpen: () => boolean;
  /** Сколько РАЗ позвали владельца слота: пачка обязана прийти одним вызовом, а не тремя. */
  calls: () => number;
  attachedFiles: () => number[];
  /** id всего доставленного, по порядку. Число, а не наличие. */
  delivered: () => number[];
  /** Клики по соседнему полю: страница под свёрнутой отправкой обязана оставаться живой. */
  clicks: () => number;
  /** Слот сообщает «идёт приёмка» — та же величина, которую читают чужие потребители. */
  busy: () => boolean;
  /** Последнее сказанное вслух: отброшенное по потолку обязано быть названо. */
  said: () => string;

  // ── ДВИЖОК ОЧЕРЕДИ БЕЗ ЭКРАНА ──────────────────────────────────────────────────────────────
  //
  // Кроп на строке, КОТОРАЯ УЖЕ УЕХАЛА, через приёмку недостижим: она закрывает панель кропа при
  // отправке. А через полосу загрузки библиотеки — достижим: там «send all» панель не закрывает,
  // и пока пачку держит живой сосед, соседняя строка успевает стать `done`. Движок у них ОДИН,
  // поэтому проверяется он сам: строка — это ровно то, из чего рисуется плитка («cropped · N KB»).
  engineMount: () => void;
  engineAdd: (count: number) => void;
  engineUpload: () => void;
  engineCrop: (index: number, dataUrl: string) => Promise<string | null>;
  engineRows: () => {
    status: string;
    cropped: boolean;
    size: number;
    mediaId?: number;
  }[];
};

declare global {
  interface Window {
    __intake: IntakeProbe;
  }
}

const probe = {} as IntakeProbe;
window.__intake = probe;

const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

probe.said = () => {
  const alerts = useSnackBarStore.getState().toasts;
  return alerts.length ? alerts[alerts.length - 1].message : '';
};

function Harness({ opts }: { opts: MountOpts }) {
  const [got, setGot] = useState<common_MediaFull[][]>([]);
  const [clicks, setClicks] = useState(0);
  const [hostOpen, setHostOpen] = useState(true);
  probe.hostOpen = () => hostOpen;

  const [attachedFiles, setAttachedFiles] = useState<number[]>([]);
  probe.attachedFiles = () => attachedFiles;
  const intake = useMediaIntake({
    onFiles: opts.allowFiles
      ? (files) => setAttachedFiles((ids) => [...ids, ...files.map((file) => Number(file.id))])
      : undefined,
    enabled: true,
    accept: opts.accept ?? 'image',
    limit: opts.limit,
    aspect: opts.aspect,
    lockAspect: opts.lockAspect,
    purpose: opts.purpose,
    onMedia: (media) => setGot((prev) => [...prev, media]),
  });

  probe.calls = () => got.length;
  probe.delivered = () => got.flat().map((m) => Number(m.id));
  probe.clicks = () => clicks;
  probe.busy = () => intake.busy;

  const body = (
    <>
      <div
        data-slot
        {...intake.regionHandlers}
        style={{ width: 240, height: 160, border: '1px solid' }}
      >
        slot
        <input hidden type="file" multiple onChange={(e) => intake.openFiles(Array.from(e.target.files ?? []))} />
      </div>
      <button type='button' data-neighbour onClick={() => setClicks((c) => c + 1)}>
        neighbour field
      </button>
      <input data-text-field defaultValue='' />
      {intake.dialog}
    </>
  );

  if (!opts.insideModal) return <div>{body}</div>;

  // Тот же каркас, что у диалога выбора медиа: модальный Radix-диалог, а приёмка смонтирована
  // ВНУТРИ его содержимого.
  return (
    <DialogPrimitive.Root open={hostOpen} onOpenChange={setHostOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay data-host-overlay style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,.4)' }} />
        <DialogPrimitive.Content
          data-host-content
          style={{ position: 'fixed', left: 40, top: 40, zIndex: 50, width: 700, height: 500, background: '#fff' }}
        >
          <DialogPrimitive.Title>host picker</DialogPrimitive.Title>
          {body}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function EngineHarness() {
  const engine = usePendingFiles();
  probe.engineAdd = (count) => {
    const bin = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR4AWL6z8DwH4SZGKAAAAAA//8qMqaOAAAABklEQVQDADYSBAFv606fAAAAAElFTkSuQmCC',
      ),
      (c) => c.charCodeAt(0),
    );
    const files = Array.from(
      { length: count },
      (_, i) => new File([bin], `row-${i}.png`, { type: 'image/png' }),
    );
    engine.addFiles(files);
  };
  probe.engineUpload = () => engine.handleUploadAll();
  probe.engineCrop = (index, dataUrl) => engine.setCroppedUrl(index, dataUrl);
  probe.engineRows = () =>
    engine.previews.map((item) => ({
      status: item.status,
      cropped: !!item.croppedUrl,
      size: item.size,
      mediaId: item.mediaId,
    }));
  return <div data-engine>{engine.previews.length} rows</div>;
}

probe.engineMount = () => {
  const host = document.getElementById('root')!;
  host.innerHTML = '';
  createRoot(host).render(
    <QueryClientProvider client={qc}>
      <EngineHarness />
    </QueryClientProvider>,
  );
};

probe.mount = (opts) => {
  const host = document.getElementById('root')!;
  host.innerHTML = '';
  createRoot(host).render(
    <QueryClientProvider client={qc}>
      <Harness opts={opts} />
    </QueryClientProvider>,
  );
};
