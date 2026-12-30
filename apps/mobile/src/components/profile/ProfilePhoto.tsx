import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  View,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { LinearGradient } from 'expo-linear-gradient';

import { colors, fonts, fontWeights, layoutFractions, surface } from '@blendi/shared';
import { api } from '../../config/api';
import { createAppStorage } from '../../config/storage';
import { useColors } from '../../hooks/useColors';
import { useAuthStore } from '../../store/auth.store';
import { clearProfilePhotoCache, getProfilePhotoCacheKey } from '../../utils/profilePhotoCache.utils';
import { getInitials } from '../../utils/initials.utils';

const PROFILE_PHOTO_STORAGE = createAppStorage('blendi-pulse');
const INITIALS_BACKGROUND = colors.overlay.pulse[30];
const MIN_INITIALS_FONT_SIZE = surface.profile.initialsMinSize;
const INITIALS_FONT_SCALE = surface.profile.initialsScale;
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export type CachedProfilePhoto = {
  imageBase64: string;
  mimeType: string;
  profilePhotoUpdatedAt: string | null;
};

type GetMyProfilePhotoResponse = {
  success: true;
  data: {
    imageBase64: string;
    mimeType: string;
  };
};

export interface ProfilePhotoProps {
  userId?: string;
  fullName: string;
  hasProfilePhoto: boolean;
  profilePhotoUpdatedAt?: string | Date | null;
  size: number;
  previewImageUri?: string | null;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  /**
   * CP-R2 — 'hero': iniciais no degradê do avatar do redesign, em texto claro
   * (hero do Perfil). Padrão: o círculo de antes (cartões de compartilhar).
   */
  appearance?: 'default' | 'hero';
}

// CP-N0.3a: chave e limpeza moram em utils/profilePhotoCache.utils.ts (o
// logout do auth.store usa a limpeza); reexportadas aqui como antes.
export { getProfilePhotoCacheKey, clearProfilePhotoCache } from '../../utils/profilePhotoCache.utils';

function normalizeProfilePhotoTimestamp(value: string | Date | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toISOString();
}


export function buildProfilePhotoImageUri(imageBase64: string, mimeType: string): string {
  if (imageBase64.startsWith('data:')) {
    return imageBase64;
  }

  return `data:${mimeType};base64,${imageBase64}`;
}

function readCachedProfilePhoto(userId: string): CachedProfilePhoto | null {
  const cachedValue = PROFILE_PHOTO_STORAGE.getString(getProfilePhotoCacheKey(userId));

  if (!cachedValue) {
    return null;
  }

  try {
    const parsed = JSON.parse(cachedValue) as Partial<CachedProfilePhoto>;

    if (typeof parsed.imageBase64 !== 'string' || typeof parsed.mimeType !== 'string') {
      PROFILE_PHOTO_STORAGE.delete(getProfilePhotoCacheKey(userId));
      return null;
    }

    return {
      imageBase64: parsed.imageBase64,
      mimeType: parsed.mimeType,
      profilePhotoUpdatedAt:
        typeof parsed.profilePhotoUpdatedAt === 'string' || parsed.profilePhotoUpdatedAt === null
          ? parsed.profilePhotoUpdatedAt
          : null,
    };
  } catch {
    PROFILE_PHOTO_STORAGE.delete(getProfilePhotoCacheKey(userId));
    return null;
  }
}

export function cacheProfilePhoto(userId: string, value: CachedProfilePhoto): void {
  PROFILE_PHOTO_STORAGE.set(getProfilePhotoCacheKey(userId), JSON.stringify(value));
}


export function ProfilePhoto({
  userId,
  fullName,
  hasProfilePhoto,
  profilePhotoUpdatedAt,
  size,
  previewImageUri,
  style,
  imageStyle,
  appearance = 'default',
}: ProfilePhotoProps) {
  const colors = useColors();
  const LOADER_COLOR = colors.overlay.plum[72];

  const authenticatedUserId = useAuthStore(state => state.user?.id ?? null);
  const resolvedUserId = userId ?? authenticatedUserId;
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const initials = useMemo(() => getInitials(fullName), [fullName]);
  const normalizedUpdatedAt = useMemo(
    () => normalizeProfilePhotoTimestamp(profilePhotoUpdatedAt),
    [profilePhotoUpdatedAt]
  );
  const initialsFontSize = useMemo(
    () => Math.max(Math.round(size * INITIALS_FONT_SCALE), MIN_INITIALS_FONT_SIZE),
    [size]
  );
  const resolvedImageUri = previewImageUri ?? imageUri;

  useEffect(() => {
    let isCancelled = false;

    if (!hasProfilePhoto || !resolvedUserId) {
      if (resolvedUserId) {
        clearProfilePhotoCache(resolvedUserId);
      }
      setImageUri(null);
      setIsLoading(false);
      return () => {
        isCancelled = true;
      };
    }

    const cachedPhoto = readCachedProfilePhoto(resolvedUserId);

    if (cachedPhoto && cachedPhoto.profilePhotoUpdatedAt === normalizedUpdatedAt) {
      setImageUri(buildProfilePhotoImageUri(cachedPhoto.imageBase64, cachedPhoto.mimeType));
      setIsLoading(false);
      return () => {
        isCancelled = true;
      };
    }

    setImageUri(null);
    setIsLoading(true);

    void (async () => {
      try {
        const response = await api.get<GetMyProfilePhotoResponse>('/users/me/photo');
        const nextCachedPhoto: CachedProfilePhoto = {
          imageBase64: response.data.data.imageBase64,
          mimeType: response.data.data.mimeType,
          profilePhotoUpdatedAt: normalizedUpdatedAt,
        };

        cacheProfilePhoto(resolvedUserId, nextCachedPhoto);

        if (!isCancelled) {
          setImageUri(buildProfilePhotoImageUri(nextCachedPhoto.imageBase64, nextCachedPhoto.mimeType));
        }
      } catch {
        if (!isCancelled) {
          setImageUri(null);
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      isCancelled = true;
    };
  }, [hasProfilePhoto, normalizedUpdatedAt, resolvedUserId]);

  const styles = StyleSheet.create({
    container: {
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    image: {
      width: layoutFractions.full,
      height: layoutFractions.full,
    },
    initialsCircle: {
      width: layoutFractions.full,
      height: layoutFractions.full,
      backgroundColor: INITIALS_BACKGROUND,
      alignItems: 'center',
      justifyContent: 'center',
    },
    initialsText: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontWeight: fontWeights.bold,
    },
  });

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
        },
        style,
      ]}
    >
      {resolvedImageUri ? (
        <Image
          source={{ uri: resolvedImageUri }}
          style={[
            styles.image,
            {
              borderRadius: size / 2,
            },
            imageStyle,
          ]}
        />
      ) : (
        <InitialsCircle
          hero={appearance === 'hero'}
          style={[styles.initialsCircle, { borderRadius: size / 2 }]}
          gradient={colors.surface.avatar.colors}
        >
          {isLoading ? (
            <ActivityIndicator color={appearance === 'hero' ? colors.surface.primaryText : LOADER_COLOR} size="small" />
          ) : (
            <Text
              style={[
                styles.initialsText,
                appearance === 'hero' && { color: colors.surface.primaryText },
                {
                  fontSize: initialsFontSize,
                  lineHeight: Math.round(initialsFontSize * surface.profile.initialsLineHeight),
                },
              ]}
            >
              {initials}
            </Text>
          )}
        </InitialsCircle>
      )}
    </View>
  );
}

/** Círculo das iniciais: liso (padrão) ou no degradê do avatar (hero). */
function InitialsCircle({
  hero,
  style,
  gradient,
  children,
}: {
  hero: boolean;
  style: StyleProp<ViewStyle>;
  gradient: readonly [string, string, ...string[]];
  children: ReactNode;
}) {
  return hero ? (
    <LinearGradient colors={gradient} start={GRADIENT_START} end={GRADIENT_END} style={style}>
      {children}
    </LinearGradient>
  ) : (
    <View style={style}>{children}</View>
  );
}
