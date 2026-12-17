import { adminService } from 'api/api';
import type {
  CreateLibraryNoteResponse,
  GetLibraryNoteContentResponse,
  ListNoteContentSavesResponse,
  SaveLibraryNoteContentResponse,
} from 'api/proto-http/admin';

/**
 * Заметки: чтение текста, запись под сравнением отпечатков.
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

/** Длина в БАЙТАХ utf-8 — та величина, которую проверяет сервер. */
export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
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

  /** Кто сохранял заметку после `since` (мс), новые первыми. */
  listSaves: (fileId: number, since: number): Promise<ListNoteContentSavesResponse> =>
    adminService.ListNoteContentSaves({ fileId, since: new Date(since).toISOString() }),
};

/*
 * Перевод отказов сервера ЖИЛ ЗДЕСЬ (`noteErrorText`) и уехал в `api/rpc-error.ts`.
 *
 * Список фраз у заметок был вторым в разделе: тот же отказ («file not found», «топик держит
 * файлы») переводился здесь по-своему, а в блоке доступа и в обсуждении не переводился вовсе.
 * Два независимых списка одних и тех же слов расходятся МОЛЧА — заметить это можно только на
 * том экране, куда не заглядывали. Разбор теперь один на раздел, и все места зовут его.
 */
