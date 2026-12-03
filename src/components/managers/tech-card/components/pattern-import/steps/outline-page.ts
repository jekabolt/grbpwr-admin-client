import { useEffect, useMemo, useState, type RefObject } from 'react';
import { apply, invert } from 'lib/pattern-import/adapters/raster/affine';
import type { PagePose, PtMm } from 'lib/pattern-import/types';

export type RenderOutlinePage = (pose: PagePose) => Promise<Blob | null>;

/** At a tile overlap, prefer the page whose trim lies farthest from the inspected point. */
export function containingPage(poses: PagePose[] | undefined, point: PtMm) {
  let best: PagePose | undefined;
  let margin = -1;
  for (const pose of poses ?? []) {
    const m = pose.toSheet;
    if (Math.abs(m.a * m.d - m.b * m.c) < 1e-15) continue;
    const q = apply(invert(m), point.x, point.y);
    const edge = Math.min(q.x, q.y, pose.widthMm - q.x, pose.heightMm - q.y);
    if (edge >= 0 && edge > margin) {
      best = pose;
      margin = edge;
    }
  }
  return best;
}

export function useOutlinePage(
  element: RefObject<SVGSVGElement | null>,
  poses: PagePose[] | undefined,
  center: PtMm,
  render?: RenderOutlinePage,
) {
  const pose = useMemo(() => containingPage(poses, center), [poses, center.x, center.y]);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState<{
    pose: PagePose;
    url: string | null;
    renderer: RenderOutlinePage;
  } | null>(null);
  useEffect(() => {
    const node = element.current;
    if (!node || !render) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(node);
    return () => observer.disconnect();
  }, [element, render]);
  useEffect(() => {
    if (!visible || !pose || !render) return;
    let active = true;
    let url: string | undefined;
    // A pan can cross several tile boundaries before pointerup.
    const timer = window.setTimeout(() => {
      void render(pose)
        .then((blob) => {
          if (!active) return;
          if (blob) url = URL.createObjectURL(blob);
          setLoaded({ pose, url: url ?? null, renderer: render });
        })
        .catch(() => {
          if (active) setLoaded({ pose, url: null, renderer: render });
        });
    }, 100);
    return () => {
      active = false;
      window.clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
      setLoaded(null);
    };
  }, [pose, render, visible]);
  return {
    pose,
    loaded: visible && loaded?.pose === pose && loaded?.renderer === render ? loaded : null,
  };
}
