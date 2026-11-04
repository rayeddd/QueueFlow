import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from "firebase/storage";
import { getFirebaseClient } from "@/lib/firebase/client";
import {
  validateEventImageFile,
  getEventImageStoragePath,
} from "@/lib/events/image-validation";

export * from "@/lib/events/image-validation";

export interface UploadEventImageResult {
  downloadUrl: string;
  storagePath: string;
}

export interface UploadEventImageHandle {
  promise: Promise<UploadEventImageResult>;
  cancel: () => void;
}

/**
 * Uploads an event banner image to Firebase Storage with progress tracking.
 */
export function uploadEventImage(
  userId: string,
  file: File,
  onProgress?: (percent: number) => void
): UploadEventImageHandle {
  const validation = validateEventImageFile(file);
  if (!validation.valid) {
    return {
      promise: Promise.reject(new Error(validation.error || "Invalid image file.")),
      cancel: () => {},
    };
  }

  const { storage } = getFirebaseClient();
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
      "state_changed",
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          const progress = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          onProgress(progress);
        }
      },
      (error) => {
        reject(error);
      },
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
 * Safely deletes an event image from Firebase Storage.
 * Does not throw if the file does not exist or deletion fails.
 */
export async function deleteEventImage(storagePathOrUrl: string): Promise<boolean> {
  if (!storagePathOrUrl) return false;
  try {
    const { storage } = getFirebaseClient();
    const storageRef = ref(storage, storagePathOrUrl.trim());
    await deleteObject(storageRef);
    return true;
  } catch (err: unknown) {
    console.warn("Could not delete image from Firebase Storage (may already be removed):", err);
    return false;
  }
}
