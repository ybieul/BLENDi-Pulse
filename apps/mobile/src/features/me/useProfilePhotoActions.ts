// CP-R2 (decisão 3) — Foto de perfil, tirada do MeScreen sem mudança de
// comportamento: menu de opções (ActionSheet no iOS, Alert no Android),
// câmera com permissão, seletor do sistema sem permissão de galeria (CP-C3b),
// redução para 400 px e JPEG 0,7 (limite de 300 KB), envio, remoção e cache.
import { useCallback, useMemo, useState } from 'react';
import { ActionSheetIOS, Alert, Image, Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import * as FileSystem from 'expo-file-system/legacy';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { api } from '../../config/api';
import { QUERY_KEYS } from '../../config/cache.config';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useAuthStore } from '../../store/auth.store';
import { cacheProfilePhoto, clearProfilePhotoCache } from '../../components/profile/ProfilePhoto';
import { showToast } from '../../utils/toast.utils';

const PROFILE_PHOTO_MAX_DIMENSION = 400;
const PROFILE_PHOTO_COMPRESSION = 0.7;
const KILOBYTE = 1024;
const PROFILE_PHOTO_MAX_KB = 300;
const PROFILE_PHOTO_MAX_FILE_BYTES = PROFILE_PHOTO_MAX_KB * KILOBYTE;
const PROFILE_PHOTO_FILE_TYPE = 'jpeg' as const;
const PROFILE_PHOTO_MIME_TYPE = 'image/jpeg';
const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false };

interface LocalImageSize {
  width: number;
  height: number;
}

interface ProfilePhotoMutationResponse {
  success: true;
  data: {
    user: {
      id: string;
      email: string;
      name: string;
      hasProfilePhoto: boolean;
      profilePhotoUpdatedAt?: string | null;
    };
  };
}

function getImageSize(uri: string): Promise<LocalImageSize> {
  return new Promise((resolve, reject) => {
    Image.getSize(
      uri,
      (width, height) => {
        resolve({ width, height });
      },
      error => {
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function getResizeDimensions({ width, height }: LocalImageSize): LocalImageSize {
  const largestDimension = Math.max(width, height);
  if (largestDimension <= PROFILE_PHOTO_MAX_DIMENSION) {
    return { width, height };
  }
  const scale = PROFILE_PHOTO_MAX_DIMENSION / largestDimension;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function processProfilePhoto(uri: string): Promise<{ previewUri: string; imageBase64: string }> {
  const imageSize = await getImageSize(uri);
  const targetSize = getResizeDimensions(imageSize);
  const manipulatedImage = await manipulateAsync(uri, [{ resize: { width: targetSize.width, height: targetSize.height } }], {
    compress: PROFILE_PHOTO_COMPRESSION,
    format: SaveFormat.JPEG,
  });

  const fileInfo = await FileSystem.getInfoAsync(manipulatedImage.uri);
  if (fileInfo.exists && typeof fileInfo.size === 'number' && fileInfo.size > PROFILE_PHOTO_MAX_FILE_BYTES) {
    throw new Error('PROFILE_PHOTO_TOO_LARGE');
  }

  const imageBase64 = (
    await FileSystem.readAsStringAsync(manipulatedImage.uri, { encoding: FileSystem.EncodingType.Base64 })
  ).trim();
  if (!imageBase64) {
    throw new Error('PROFILE_PHOTO_EMPTY_BASE64');
  }
  return { previewUri: manipulatedImage.uri, imageBase64 };
}

export interface ProfilePhotoActions {
  /** Abre o menu (tirar, escolher, remover). */
  openProfilePhotoOptions: () => void;
  /** Prévia local enquanto envia. */
  previewUri: string | null;
  isLoading: boolean;
  /** Rótulo falado do botão da foto. */
  title: string;
}

export function useProfilePhotoActions(displayUserId: string | null, hasProfilePhoto: boolean): ProfilePhotoActions {
  const { t } = useAppTranslation();
  const queryClient = useQueryClient();
  const updateUserProfile = useAuthStore(state => state.updateUserProfile);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const copy = useMemo(
    () => ({
      title: t('me.profilePhotoTitle'),
      takePhoto: t('me.takePhoto'),
      chooseFromGallery: t('me.chooseFromGallery'),
      removePhoto: t('me.removePhoto'),
      removePhotoConfirm: t('me.removePhotoConfirm'),
      uploadingPhoto: t('me.uploadingPhoto'),
      photoUpdated: t('me.photoUpdated'),
      photoRemoved: t('me.photoRemoved'),
      photoTooLarge: t('me.photoTooLarge'),
      photoError: t('me.photoError'),
      cameraPermissionDenied: t('me.cameraPermissionDenied'),
    }),
    [t],
  );

  const uploadProcessedPhoto = useCallback(
    async (sourceUri: string) => {
      if (!displayUserId) {
        showToast({ message: copy.photoError, tone: 'error' });
        return;
      }

      let processedPhoto: { previewUri: string; imageBase64: string };
      try {
        processedPhoto = await processProfilePhoto(sourceUri);
      } catch (error) {
        showToast({ message: error instanceof Error && error.message === 'PROFILE_PHOTO_TOO_LARGE' ? copy.photoTooLarge : copy.photoError, tone: 'error' });
        return;
      }

      showToast(copy.uploadingPhoto);
      setPreviewUri(processedPhoto.previewUri);
      setIsLoading(true);

      try {
        const response = await api.post<ProfilePhotoMutationResponse>('/users/profile-photo', {
          imageBase64: processedPhoto.imageBase64,
          fileType: PROFILE_PHOTO_FILE_TYPE,
        });
        const nextUpdatedAt = response.data.data.user.profilePhotoUpdatedAt ?? new Date().toISOString();
        cacheProfilePhoto(displayUserId, {
          imageBase64: processedPhoto.imageBase64,
          mimeType: PROFILE_PHOTO_MIME_TYPE,
          profilePhotoUpdatedAt: nextUpdatedAt,
        });
        updateUserProfile({
          hasProfilePhoto: response.data.data.user.hasProfilePhoto,
          profilePhotoUpdatedAt: nextUpdatedAt,
          profilePhoto: undefined,
        });
        setPreviewUri(null);
        await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile });
        showToast(copy.photoUpdated);
      } catch {
        setPreviewUri(null);
        showToast({ message: copy.photoError, tone: 'error' });
      } finally {
        setIsLoading(false);
      }
    },
    [copy, displayUserId, queryClient, updateUserProfile],
  );

  const takePhoto = useCallback(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      showToast({ message: copy.cameraPermissionDenied, tone: 'error' });
      return;
    }
    // CP-C3b: falha ao abrir a câmera (ex.: sem app de câmera) vira aviso.
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchCameraAsync(PICKER_OPTIONS);
    } catch {
      showToast({ message: copy.photoError, tone: 'error' });
      return;
    }
    if (!result.canceled && result.assets[0]?.uri) {
      await uploadProcessedPhoto(result.assets[0].uri);
    }
  }, [copy, uploadProcessedPhoto]);

  // CP-C3b: seletor do sistema (PHPicker no iOS, Photo Picker no Android) —
  // a pessoa escolhe uma foto sem o app pedir acesso à galeria inteira.
  const chooseFromGallery = useCallback(async () => {
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
    } catch {
      showToast({ message: copy.photoError, tone: 'error' });
      return;
    }
    if (!result.canceled && result.assets[0]?.uri) {
      await uploadProcessedPhoto(result.assets[0].uri);
    }
  }, [copy, uploadProcessedPhoto]);

  const removePhoto = useCallback(() => {
    Alert.alert(copy.removePhotoConfirm, undefined, [
      { text: t('common.actions.cancel'), style: 'cancel' },
      {
        text: copy.removePhoto,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            if (!displayUserId) {
              showToast({ message: copy.photoError, tone: 'error' });
              return;
            }
            setPreviewUri(null);
            setIsLoading(true);
            try {
              const response = await api.delete<ProfilePhotoMutationResponse>('/users/profile-photo');
              clearProfilePhotoCache(displayUserId);
              updateUserProfile({
                hasProfilePhoto: false,
                profilePhotoUpdatedAt: response.data.data.user.profilePhotoUpdatedAt ?? null,
                profilePhoto: undefined,
              });
              await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile });
              showToast(copy.photoRemoved);
            } catch {
              showToast({ message: copy.photoError, tone: 'error' });
            } finally {
              setIsLoading(false);
            }
          })();
        },
      },
    ]);
  }, [copy, displayUserId, queryClient, t, updateUserProfile]);

  const openProfilePhotoOptions = useCallback(() => {
    const options = [copy.takePhoto, copy.chooseFromGallery];
    if (hasProfilePhoto) options.push(copy.removePhoto);
    options.push(t('common.actions.cancel'));
    const cancelButtonIndex = options.length - 1;
    const destructiveButtonIndex = hasProfilePhoto ? options.indexOf(copy.removePhoto) : undefined;

    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: copy.title, options, cancelButtonIndex, destructiveButtonIndex },
        buttonIndex => {
          if (buttonIndex === 0) {
            void takePhoto();
            return;
          }
          if (buttonIndex === 1) {
            void chooseFromGallery();
            return;
          }
          if (hasProfilePhoto && buttonIndex === destructiveButtonIndex) {
            removePhoto();
          }
        },
      );
      return;
    }

    Alert.alert(copy.title, undefined, [
      { text: copy.takePhoto, onPress: () => void takePhoto() },
      { text: copy.chooseFromGallery, onPress: () => void chooseFromGallery() },
      ...(hasProfilePhoto ? [{ text: copy.removePhoto, style: 'destructive' as const, onPress: removePhoto }] : []),
      { text: t('common.actions.cancel'), style: 'cancel' },
    ]);
  }, [chooseFromGallery, copy, hasProfilePhoto, removePhoto, t, takePhoto]);

  return { openProfilePhotoOptions, previewUri, isLoading, title: copy.title };
}
