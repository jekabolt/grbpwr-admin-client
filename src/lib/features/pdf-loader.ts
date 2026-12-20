/**
 * Загрузка pdf для читалки.
 *
 * pdfjs тянется динамическим импортом — как в utils/preview.ts. Большинство сессий читалку не
 * открывают вовсе, и полтора мегабайта разбора pdf в основном бандле платили бы все.
 */
let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

export function loadPdfjs(): Promise<typeof import('pdfjs-dist')> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((pdfjs) => {
      // Воркер лежит в пакете; import.meta.url даёт Vite отпечатать и раздать его самому —
      // CDN здесь запретил бы CSP.
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url,
      ).toString();
      return pdfjs;
    });
  }
  return pdfjsPromise;
}
