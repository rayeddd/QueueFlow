import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import { getMobileStorage } from './firebase';
import {
  validateEventImageFile,
  getEventImageStoragePath,
} from '../../../src/lib/events/image-validation';

export * from '../../../src/lib/events/image-validation';

export interface UploadEventImageResult {
  downloadUrl: string;
  storagePath: string;
}

export interface UploadEventImageHandle {
  promise: Promise<UploadEventImageResult>;
  cancel: () => void;
}

/**
 * Uploads an event cover image to Firebase Storage under `events/{userId}/...` with progress tracking.
 */
export function uploadEventImage(
  userId: string,
  file: File,
  onProgress?: (percent: number) => void
): UploadEventImageHandle {
  const validation = validateEventImageFile(file);
  if (!validation.valid) {
    return {
      promise: Promise.reject(new Error(validation.error || 'Invalid image file.')),
      cancel: () => {},
    };
  }

  const storage = getMobileStorage();
  if (!storage) {
    return {
      promise: Promise.reject(new Error('Image storage is not configured on this build.')),
      cancel: () => {},
    };
  }

  const storagePath = getEventImageStoragePath(userId, file.name);
  const storageRef = ref(storage, storagePath);
  const uploadTask = uploadBytesResumable(storageRef, file, {
    contentType: file.type,
    customMetadata: {
      uploadedBy: userId,
      originalName: file.name,
    },
  });

  const promise = new Promise<UploadEventImageResult>((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => reject(error),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
          resolve({ downloadUrl, storagePath });
        } catch (err) {
          reject(err);
        }
      }
    );
  });

  return {
    promise,
    cancel: () => uploadTask.cancel(),
  };
}

/**
 * Safely deletes an event cover image from Firebase Storage without throwing.
 */
export async function deleteEventImage(storagePathOrUrl: string): Promise<boolean> {
  if (!storagePathOrUrl) return false;
  const storage = getMobileStorage();
  if (!storage) {
    console.warn('[QueueFlow Mobile] Could not delete event image: Firebase Storage is not configured.');
    return false;
  }
  try {
    const storageRef = ref(storage, storagePathOrUrl.trim());
    await deleteObject(storageRef);
    return true;
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : 'Unknown storage error';
    console.warn(
      '[QueueFlow Mobile] Could not delete image from Firebase Storage (may already be removed):',
      detail
    );
    return false;
  }
}

