// Same alphabet and ten 40 ms frames as the storefront catalog's useScrambleText.
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const randomChar = () => CHARS[Math.floor(Math.random() * CHARS.length)];
export const scramble = (word: string, progress: number) =>
  word.replace(/[\p{L}\p{N}]/gu, (c) => (Math.random() < progress ? c : randomChar()));

// Fixed-size activity indicator. The server returns the whole transcript at once.
export const pendingVoiceMask = () => Array.from({ length: 6 }, randomChar).join('');
