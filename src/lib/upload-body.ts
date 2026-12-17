/**
 * ТЕЛО ЗАГРУЗКИ — ИЗ ПАМЯТИ, А НЕ С ДИСКА.
 *
 * Safari 26.5–26.6 (WebKit bug 319985) теряет байты «дискового» File в multipart-теле XHR и
 * fetch: заголовки частей уходят, а содержимое файла — нет. Сервер успевает прочитать `meta` и
 * заголовок части `file`, ждёт байтов, которые не придут, и край DO через ~15 с отвечает 408 без
 * CORS-заголовков — в консоли это выглядит как «Origin … is not allowed», а соседние запросы на том
 * же соединении падают с «network connection was lost». Сам File при этом исправен: `arrayBuffer()`
 * отдаёт правильные байты. Поэтому файл читается в память здесь, в JS, и в FormData кладётся уже
 * Blob из памяти — его Safari отправляет целиком.
 *
 * Цена — файл целиком в памяти вкладки. Потолок загрузки 95 мб, это приемлемо.
 */
export async function inMemoryBlob(file: Blob): Promise<Blob> {
  const bytes = await file.arrayBuffer();
  return new Blob([bytes], { type: file.type || 'application/octet-stream' });
}
