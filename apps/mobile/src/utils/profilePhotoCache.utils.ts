// CP-N0.3a — Chave e limpeza do cache da foto de perfil no aparelho.
// Saiu de components/profile/ProfilePhoto.tsx (que reexporta daqui) para o
// logout do auth.store poder apagar a foto da conta sem importar o
// componente (que importa o auth.store: seria um import circular).
import { createAppStorage } from '../config/storage';

const PROFILE_PHOTO_STORAGE = createAppStorage('blendi-pulse');

export function getProfilePhotoCacheKey(userId: string): string {
  return `profile_photo_${userId}`;
}

export function clearProfilePhotoCache(userId: string): void {
  PROFILE_PHOTO_STORAGE.delete(getProfilePhotoCacheKey(userId));
}
