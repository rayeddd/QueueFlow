"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  UploadCloud,
  Image as ImageIcon,
  X,
  AlertCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import {
  validateEventImageFile,
  uploadEventImage,
  type UploadEventImageHandle,
} from "@/lib/storage/event-images";

export interface EventImageUploaderProps {
  userId: string;
  value?: string | null;
  onChange: (url: string | null) => void;
  disabled?: boolean;
  onUploadStart?: () => void;
  onUploadEnd?: () => void;
  onImageReplaced?: (oldUrl: string) => void;
  onImageRemoved?: (removedUrl: string) => void;
}

export function EventImageUploader({
  userId,
  value,
  onChange,
  disabled = false,
  onUploadStart,
  onUploadEnd,
  onImageReplaced,
  onImageRemoved,
}: EventImageUploaderProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeUploadRef = useRef<UploadEventImageHandle | null>(null);

  // Clean up any generated blob object URLs on unmount or preview changes
  useEffect(() => {
    return () => {
      if (localPreviewUrl && localPreviewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(localPreviewUrl);
      }
      if (activeUploadRef.current) {
        activeUploadRef.current.cancel();
      }
    };
  }, [localPreviewUrl]);

  const handleFileSelect = async (file: File) => {
    setError(null);

    // Validate file type & size (REQ-13)
    const validation = validateEventImageFile(file);
    if (!validation.valid) {
      setError(validation.error || "Invalid image file.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    // Set local instant preview
    const previewUrl = URL.createObjectURL(file);
    setLocalPreviewUrl(previewUrl);
    setIsUploading(true);
    setUploadProgress(0);
    if (onUploadStart) onUploadStart();

    const previousUrl = value;

    try {
      const uploadHandle = uploadEventImage(userId, file, (progress) => {
        setUploadProgress(progress);
      });
      activeUploadRef.current = uploadHandle;

      const { downloadUrl } = await uploadHandle.promise;

      // Update parent value
      onChange(downloadUrl);

      // Notify parent of replacement if there was a previous image
      if (previousUrl && previousUrl !== downloadUrl && onImageReplaced) {
        onImageReplaced(previousUrl);
      }
    } catch (err: unknown) {
      // Don't show error if user cancelled intentionally
      const errMsg = err instanceof Error ? err.message : String(err);
      if (!errMsg.includes("canceled") && !errMsg.includes("cancelled")) {
        console.error("Failed to upload event banner:", err);
        setError("Failed to upload image. Please check your connection and try again.");
      }
      // Revert local preview on failure
      setLocalPreviewUrl(null);
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      activeUploadRef.current = null;
      if (onUploadEnd) onUploadEnd();
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelect(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (disabled || isUploading) return;
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || isUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileSelect(file);
    }
  };

  const handleCancelUpload = () => {
    if (activeUploadRef.current) {
      activeUploadRef.current.cancel();
      activeUploadRef.current = null;
    }
    setIsUploading(false);
    setUploadProgress(0);
    setLocalPreviewUrl(null);
    setError(null);
    if (onUploadEnd) onUploadEnd();
  };

  const handleRemoveImage = () => {
    const oldUrl = value;
    if (localPreviewUrl && localPreviewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(localPreviewUrl);
    }
    setLocalPreviewUrl(null);
    setError(null);
    onChange(null);
    if (oldUrl && onImageRemoved) {
      onImageRemoved(oldUrl);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const displayUrl = localPreviewUrl || value;

  return (
    <div
      data-testid="event-image-uploader"
      className="flex flex-col gap-3 w-full"
      role="region"
      aria-label="Event Cover Image"
    >
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleInputChange}
        disabled={disabled || isUploading}
        data-testid="event-image-input"
        className="sr-only"
        aria-label="Select event banner image file"
      />

      {/* Error Message */}
      {error && (
        <div
          data-testid="event-image-error"
          role="alert"
          className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-rose-400 hover:text-white transition-colors"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Preview / Existing Image View */}
      {displayUrl ? (
        <div
          data-testid="event-image-preview"
          className="relative w-full aspect-video sm:h-56 rounded-2xl overflow-hidden border border-white/10 bg-black/40 group shadow-lg"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={displayUrl}
            alt="Event banner preview"
            className="w-full h-full object-cover"
          />

          {/* Gradient Scrim */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent pointer-events-none" />

          {/* Upload Progress Overlay */}
          {isUploading && (
            <div
              data-testid="event-image-uploading"
              className="absolute inset-0 bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-4 z-10"
            >
              <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
              <div className="flex flex-col items-center gap-1.5 w-full max-w-xs">
                <div className="flex items-center justify-between w-full text-xs text-slate-300">
                  <span className="font-semibold text-white">Uploading Banner...</span>
                  <span data-testid="event-image-progress" className="font-mono text-cyan-400">
                    {uploadProgress}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-500 to-indigo-500 transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleCancelUpload}
                data-testid="event-image-cancel-btn"
                className="mt-1 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-slate-300 hover:text-white transition-colors min-h-[36px]"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Action Buttons on top of image */}
          {!isUploading && (
            <div className="absolute bottom-3 right-3 flex items-center gap-2 z-10">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={disabled}
                data-testid="event-image-change-btn"
                className="px-3 py-1.5 rounded-xl bg-black/70 hover:bg-black/90 text-xs font-semibold text-white border border-white/20 backdrop-blur-md transition-all flex items-center gap-1.5 min-h-[44px] shadow-md"
              >
                <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
                <span>Change Image</span>
              </button>
              <button
                type="button"
                onClick={handleRemoveImage}
                disabled={disabled}
                data-testid="event-image-remove-btn"
                className="px-3 py-1.5 rounded-xl bg-rose-500/80 hover:bg-rose-500 text-xs font-semibold text-white border border-rose-400/30 backdrop-blur-md transition-all flex items-center gap-1.5 min-h-[44px] shadow-md"
              >
                <X className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Empty Dropzone / Upload Prompt */
        <div
          data-testid="event-image-dropzone"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => !disabled && !isUploading && fileInputRef.current?.click()}
          className={`relative border-2 border-dashed rounded-2xl p-6 sm:p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
            isDragging
              ? "border-cyan-400 bg-cyan-500/10"
              : "border-white/10 hover:border-cyan-500/40 bg-white/[0.02] hover:bg-white/[0.04]"
          } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
        >
          <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 mb-3 shadow-inner">
            {isUploading ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : isDragging ? (
              <UploadCloud className="w-6 h-6 animate-bounce" />
            ) : (
              <ImageIcon className="w-6 h-6" />
            )}
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-white">
              {isDragging ? "Drop your banner image here" : "Upload Event Banner (Optional)"}
            </span>
            <p className="text-xs text-slate-400">
              Drag & drop or tap to browse. JPEG, PNG, WebP, or GIF up to 5 MB.
            </p>
          </div>

          <button
            type="button"
            disabled={disabled || isUploading}
            className="mt-4 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white border border-white/10 transition-colors min-h-[44px] flex items-center gap-2"
          >
            <UploadCloud className="w-4 h-4 text-cyan-400" />
            <span>Select File</span>
          </button>
        </div>
      )}
    </div>
  );
}
