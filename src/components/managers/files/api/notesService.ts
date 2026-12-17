import { adminService } from 'api/api';
import { authHeaders, bearer } from 'api/auth-headers';
import { noteAuthStatus } from 'api/session';
import type {
  CreateLibraryNoteResponse,
  GetLibraryNoteContentResponse,
  SaveLibraryNoteContentResponse,
} from 'api/proto-http/admin';

/**
 * Заметки: чтение текста, запись под сравнением отпечатков и помощник разметки.
 *
 * Отдельно от `filesService` не по объёму, а по природе: у остальных файлов содержимое
 * неизменяемо и ездит ссылкой, а у заметки оно ездит самим RPC и переписывается. Из этого
 * растут две вещи, которых больше нигде в разделе нет, — база сравнения (`base_sha256`) и
 * конфликт, приезжающий ДАННЫМИ ответа, а не отказом.
 */

/**
 * Потолок содержимого — тот же, что у сервера (`entity.MaxLibraryNoteBytes`), и меряется В
 * БАЙТАХ.
 *
 * Не в символах: у сервера предел про то, сколько текста ездит по RPC, и кириллическая
 * заметка в utf-8 весит вдвое больше своей длины. Считать здесь символы значило бы обещать
 * человеку вдвое больше места, чем ему дадут, и узнать об этом он мог бы только отказом на
 * сохранении — то есть ровно в тот момент, когда текст уже набран.
 */
export const NOTE_MAX_BYTES = 512 * 1024;

/**
 * Потолок ОДНОГО обращения к помощнику — тот же `maxNoteFormatRunes`, и меряется В РУНАХ.
 *
 * Здесь наоборот: сервер считает руны (`utf8.RuneCountInString`), чтобы кириллическая заметка
 * не получала вдвое меньше текста за раз, чем латинская. Клиент проверяет это ДО запроса —
 * иначе состояние `toolong` зависело бы от того, доехал ли отказ, а он не доезжает, когда
 * помощник вообще не подключён.
 */
export const NOTE_FORMAT_MAX_RUNES = 12000;

/** Длина в БАЙТАХ utf-8 — та величина, которую проверяет сервер. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Длина в РУНАХ, а не `.length`.
 *
 * `'𝐀'.length === 2`: эмодзи и математические знаки в js — суррогатные пары, и по `.length`
 * клиент считал бы их за два, а сервер за одну. Расхождение видно только на самой границе,
 * то есть на той единственной заметке, где это важно.
 */
export function runeLength(text: string): number {
  return [...text].length;
}

export const notesService = {
  createNote: (args: {
    fileName: string;
    topicIds: number[];
    newTopics: string[];
    content: string;
  }): Promise<CreateLibraryNoteResponse> => adminService.CreateLibraryNote(args),

  getContent: (id: number): Promise<GetLibraryNoteContentResponse> =>
    adminService.GetLibraryNoteContent({ id }),

  /**
   * Запись. `baseSha256` — отпечаток той версии, ОТ КОТОРОЙ произошёл текущий буфер, а не
   * «последний известный отпечаток с сервера». Разница ровно в том, ради чего всё и сделано:
   * подставив свежий отпечаток под старый текст, клиент прошёл бы сравнение и молча стёр
   * чужую правку.
   */
  saveContent: (args: {
    fileId: number;
    content: string;
    baseSha256: string;
    force: boolean;
  }): Promise<SaveLibraryNoteContentResponse> => adminService.SaveLibraryNoteContent(args),
};

/*
 * Перевод отказов сервера ЖИЛ ЗДЕСЬ (`noteErrorText`) и уехал в `api/rpc-error.ts`.
 *
 * Список фраз у заметок был вторым в разделе: тот же отказ («file not found», «топик держит
 * файлы») переводился здесь по-своему, а в блоке доступа и в обсуждении не переводился вовсе.
 * Два независимых списка одних и тех же слов расходятся МОЛЧА — заметить это можно только на
 * том экране, куда не заглядывали. Разбор теперь один на раздел, и все места зовут его.
 */

/* ── помощник разметки ──────────────────────────────────────────────────────────────────── */

/** Чем именно кончилось обращение к помощнику. Слова для человека собирает панель. */
export type NoteFormatFailureKind =
  /**
   * помощника нет. Сюда ведут ТРИ разные причины, и клиент их не различает: ключа модели нет;
   * ключ есть, а слуг модели у провайдера мёртв (модель настраивается в admin → AI providers) — оба приезжают ОДНИМ
   * `FailedPrecondition`, и разделить их можно только сверкой с английской фразой сервера, что
   * тут запрещено (см. `formatNoteMarkdown`); третья — 404/405/501, помощника на этом контуре
   * не выкатывали вовсе. На бете такой отказ штатный, а не поломка. Поэтому панель называет
   * СОСТОЯНИЕ и не называет причину, а причину ищут в консоли — её кладёт туда `logRefusal`.
   */
  | 'off'
  /**
   * НАСТРОЙКА СЛОМАНА: ключ есть, а слуг модели у провайдера не обслуживается
   * (`AI_MODEL_UNAVAILABLE` в `details`). Отделено от `off` намеренно и не ради точности слов.
   *
   * На бете ключа нет, и «помощник не подключён» — правда, спокойное штатное состояние. НА ПРОДЕ
   * КЛЮЧ ЕСТЬ, и снятый слуг выглядел там ровно так же: норма, которая никого не побудит
   * разбираться. То есть, убрав из текста неправду, мы заодно сделали поломку ТИХОЙ — а прошлый
   * случай был плох ровно тем, что о поломке никто не знал, пока человек не пожаловался.
   * Повторять по-прежнему бессмысленно, поэтому кнопки «retry» у этого состояния нет.
   */
  | 'misconfigured'
  /** текст длиннее, чем помощник берёт за раз. */
  | 'toolong'
  /** человек нажал «отменить». */
  | 'aborted'
  /** всё остальное: сеть, шлюз, пустой ответ модели, права. */
  | 'error';

/**
 * `message` ЧИТАЕТСЯ НЕ ВСЕГДА, И ЭТО НАДО ЗНАТЬ ДО ТОГО, КАК ЕГО ПРАВИТЬ.
 *
 * Панель печатает его дословно только у `error`. У `off` и `toolong` она пишет СВОИ слова:
 * первому нельзя называть причину (их три и они неразличимы), второму нужно назвать число
 * знаков, которого здесь нет. Для этих двух `message` — диагностическая строка: она попадает в
 * стек, но не на экран, и правка её экрана не меняет. Подробность отказа для человека кладёт в
 * консоль `logRefusal`.
 */
export class NoteFormatError extends Error {
  readonly kind: NoteFormatFailureKind;
  constructor(kind: NoteFormatFailureKind, message: string) {
    super(message);
    this.name = 'NoteFormatError';
    this.kind = kind;
  }
}

/** Коды grpc, которые шлюз кладёт в тело отказа. Нужны ровно два, остальное — «ошибка». */
const GRPC_INVALID_ARGUMENT = 3;
const GRPC_FAILED_PRECONDITION = 9;

/**
 * Машинночитаемая причина отказа: `google.rpc.Status.details` → `ErrorInfo.reason`.
 *
 * Канал не новый и не выдуманный под этот случай: шлюз проносит `details` в тело JSON, а
 * `api.ts` уже разбирает их для нарушений полей (`utils/field-errors.ts`) — здесь та же форма
 * разбора, только про другой тип детали. Именно поэтому причина едет ТАК, а не подстрокой
 * английской фразы сервера: фраза принадлежит серверу и может быть переписана в любой момент,
 * а `reason` — это контракт.
 */
const AI_REASON_MODEL_UNAVAILABLE = 'AI_MODEL_UNAVAILABLE';

function errorInfoReason(body: { details?: unknown } | null): string | undefined {
  const details = body?.details;
  if (!Array.isArray(details)) return undefined;
  for (const d of details) {
    if (!d || typeof d !== 'object') continue;
    const type = (d as { '@type'?: unknown })['@type'];
    // Сверка по суффиксу типа, как в `field-errors.ts`; голый объект с `reason` тоже принимается.
    if (typeof type === 'string' && !type.endsWith('ErrorInfo')) continue;
    const reason = (d as { reason?: unknown }).reason;
    if (typeof reason === 'string' && reason) return reason;
  }
  return undefined;
}

/** Путь помощника. Одна строка на запрос и на след в консоли — чтобы они не разошлись. */
const NOTE_FORMAT_PATH = '/api/admin/files/note/format';

/**
 * ЕДИНСТВЕННЫЙ СЛЕД ОТКАЗА — И ОН ОБЯЗАН БЫТЬ.
 *
 * Обращение идёт мимо `requestHandler`, а вместе с ним мимо его `console.log('[BE] …')`. Пока
 * панель называла причину сама, это была неточность; с тех пор как она НАМЕРЕННО причину не
 * называет, отсутствие следа означало бы, что слова сервера не видны нигде, кроме вкладки сети,
 * — то есть разбор следующего такого случая начинался бы с нуля. Форма строки та же, что у
 * `requestHandler`: в консоли она ищется тем же «[BE]».
 *
 * ТЕКСТ ЗАМЕТКИ В ЛОГ НЕ ЕДЕТ НИКОГДА. Печатаются только `status`, путь и `code`/`message`
 * ОТВЕТА — то есть слова сервера. Ни отправленное содержимое, ни тело успешного ответа (а это
 * сама заметка) сюда не попадают: периметр утечки на сервере закрыт намеренно, и клиент не
 * имеет права открыть его в консоли.
 */
function logRefusal(
  res: Response,
  body: { code?: number; message?: string; details?: unknown[] } | null,
): void {
  const reason = errorInfoReason(body);
  const detail = [
    typeof body?.code === 'number' ? `code=${body.code}` : '',
    reason ? `reason=${reason}` : '',
    body?.message ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  console.log('[BE] response: ', res.status, res.statusText, NOTE_FORMAT_PATH, detail);
}

function apiBase(): string {
  return (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/+$/, '');
}

/**
 * ФОРМАТИРОВАНИЕ ИДЁТ МИМО `adminService`, и обе причины существенные.
 *
 * 1. ОТМЕНА. `requestHandler` не принимает `AbortSignal`, а «отменить» в панели помощника
 *    обязано быть настоящей отменой: брошенный запрос закрывает соединение, шлюз отменяет
 *    контекст, и сервер перестаёт ждать модель. Кнопка, которая только прячет панель, а
 *    минуту спустя даёт ответу вернуться и что-то заменить, — это не отмена.
 * 2. РАЗЛИЧЕНИЕ «ПОМОЩНИКА НЕТ» И «ТЕКСТ ДЛИННЫЙ». Шлюз отдаёт оба как HTTP 400
 *    (FailedPrecondition и InvalidArgument ложатся в один код), и `requestHandler` из тела
 *    берёт только `message`, выбрасывая `code`. По одному тексту сообщения это различалось бы
 *    подстрокой английской фразы — то есть ломалось бы от любой её правки на сервере. Здесь
 *    читается сам `code`.
 *
 * Всё, что уезжает, — `content`. Ни имени файла, ни тем, ни владельцев: периметр утечки
 * должен читаться из одной функции, и на сервере он ровно такой же.
 */
export async function formatNoteMarkdown(content: string, signal: AbortSignal): Promise<string> {
  let res: Response;
  const sent = bearer();
  try {
    res = await fetch(`${apiBase()}${NOTE_FORMAT_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ content }),
      signal,
    });
  } catch {
    if (signal.aborted) throw new NoteFormatError('aborted', 'cancelled');
    throw new NoteFormatError('error', "the connection dropped — the assistant didn't answer");
  }

  const text = await res.text().catch(() => '');
  const body = (() => {
    try {
      return JSON.parse(text) as {
        code?: number;
        message?: string;
        content?: string;
        details?: unknown[];
      };
    } catch {
      return null;
    }
  })();

  if (!res.ok) {
    // ДО разбора: след обязан быть одинаковым для любого исхода — и для «помощника нет», и для
    // «текст длинный», и для прав. Иначе в консоль попадали бы ровно те отказы, слова которых
    // и так видны на экране.
    logRefusal(res, body);
    const code = typeof body?.code === 'number' ? body.code : undefined;
    if (code === GRPC_FAILED_PRECONDITION) {
      // ОТСУТСТВИЕ ПРИЧИНЫ — ЭТО ТОЖЕ ОТВЕТ, И ОН ЗНАЧИТ «КАК РАНЬШЕ». Бэкенд без `details` —
      // это выкаченный ранее сервер, и клиент уезжает на бету отдельно от него: порядок деплоя
      // не гарантирован никем. Поэтому неизвестная причина и отсутствующая причина ведут в тот
      // же тихий `off`, что и до появления этого канала, а громкое состояние включает только
      // явно названный `AI_MODEL_UNAVAILABLE`.
      if (errorInfoReason(body) === AI_REASON_MODEL_UNAVAILABLE) {
        throw new NoteFormatError(
          'misconfigured',
          'misconfigured: the configured model is not served by its provider — check the route in admin → AI providers',
        );
      }
      // Диагностика, а не текст экрана: панель у `off` пишет свои слова. Строка называет
      // ветку провода, потому что это единственное, что тут известно точно.
      throw new NoteFormatError(
        'off',
        'off: FailedPrecondition (no key, or a backend without details)',
      );
    }
    if (code === GRPC_INVALID_ARGUMENT) {
      // InvalidArgument сервер отдаёт не только на превышение потолка (ещё — на пустое
      // содержимое и на невалидный utf-8). Объявлять «текст слишком длинный» по одному коду
      // значило бы показать «30 characters against a limit of 12 000» — фразу, которая
      // опровергает сама себя. Длину клиент знает точно, вот она и решает.
      const kind = runeLength(content) > NOTE_FORMAT_MAX_RUNES ? 'toolong' : 'error';
      throw new NoteFormatError(kind, "the assistant didn't take this text");
    }
    if (res.status === 401) {
      noteAuthStatus(res.status, sent);
      throw new NoteFormatError('error', 'the session expired — sign in again');
    }
    if (res.status === 403) {
      throw new NoteFormatError('error', 'the files:write right is needed');
    }
    // 404/405/501 — шлюз ещё не знает этого пути: бэкенд с помощником не выкачен. Для человека
    // это тот же исход, что и отсутствующий ключ, и врать про «ошибку» здесь незачем.
    if (res.status === 404 || res.status === 405 || res.status === 501) {
      throw new NoteFormatError('off', `off: ${res.status} (the assistant route is not deployed)`);
    }
    // Слова сервера сюда НЕ едут: панель печатает это сообщение дословно, а формулировки
    // отказа принадлежат серверу. Подробность остаётся в консоли — её положил туда `logRefusal`
    // выше. Раньше здесь стояла ссылка на `api.ts`, но эта функция ходит мимо него, и обещанной
    // строки не существовало.
    throw new NoteFormatError('error', `the server answered with a refusal (${res.status})`);
  }

  const formatted = body?.content ?? '';
  if (!formatted.trim()) {
    throw new NoteFormatError('error', 'the assistant returned an empty answer — try again');
  }
  return formatted;
}
