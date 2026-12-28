// A locally proxied API returns absolute avatar URLs. Keep the public PNG on the
// same origin so canvas readback can recognize our artwork on the first request.
export function avatarImageUrl(src: string) {
  const gateway = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '');
  if (!gateway || import.meta.env.VITE_SERVER_URL || !src.startsWith(gateway + '/')) return src;
  const path = src.slice(gateway.length);
  return /^\/api\/auth\/avatar\/[a-f0-9]{64}$/.test(path) ? path : src;
}
