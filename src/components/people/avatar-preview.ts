import { createContext } from 'react';

// Only the workspace shell previews an unsaved choice. /me also works on its own.
export const AvatarPreview = createContext<((id?: number) => void) | null>(null);
