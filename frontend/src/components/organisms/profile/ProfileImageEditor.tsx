import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Camera, Upload, X } from 'lucide-react';
import { useUpdateOwnProfileImage } from '../../../hooks/useOwnProfile';
import { validateProfileImageFile } from '../../../schemas/profile.schemas';
import type { ProfileImageMimeType } from '../../../types/profile.types';
import { Alert } from '../../atoms/Alert';
import { Avatar } from '../../atoms/Avatar';
import { Button } from '../../atoms/Button';
import { Card } from '../../atoms/Card';
import { Divider } from '../../atoms/Divider';

export interface ProfileImageEditorProps {
  currentImageUrl: string | null;
  displayName: string;
  headerContent?: ReactNode;
  variant?: 'inline' | 'card';
}

interface SelectedPhotoState {
  file: File;
  contentType: ProfileImageMimeType;
  previewUrl: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function ProfileImageEditor({
  currentImageUrl,
  displayName,
  headerContent,
  variant = 'card',
}: ProfileImageEditorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const {
    uploadProfileImage,
    cancelUpload,
    isPending,
    stage,
    progress,
    reset,
  } = useUpdateOwnProfileImage();

  const [selection, setSelection] = useState<SelectedPhotoState | null>(null);
  const [previewBroken, setPreviewBroken] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const previewUrl = selection?.previewUrl ?? null;
  useEffect(() => {
    if (!previewUrl) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const clearInputElement = (): void => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleTriggerFilePicker = (): void => {
    if (isPending) return;
    setErrorMessage(null);
    setInfoMessage(null);
    setSuccessMessage(null);
    reset();
    fileInputRef.current?.click();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || isPending) {
      return;
    }

    setErrorMessage(null);
    setInfoMessage(null);
    setSuccessMessage(null);
    setPreviewBroken(false);
    reset();

    const validation = validateProfileImageFile(file);
    if (!validation.valid) {
      setSelection(null);
      setErrorMessage(validation.error);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setSelection({
      file,
      contentType: validation.contentType,
      previewUrl: objectUrl,
    });
  };

  const handleCancelSelection = (): void => {
    if (isPending) return;
    setSelection(null);
    setPreviewBroken(false);
    setErrorMessage(null);
    setInfoMessage(null);
    clearInputElement();
    reset();
  };

  const handleUpload = async (): Promise<void> => {
    if (!selection || isPending) return;

    setErrorMessage(null);
    setInfoMessage(null);
    setSuccessMessage(null);

    const outcome = await uploadProfileImage(
      selection.file,
      selection.contentType,
    );
    if (!outcome) {
      return;
    }

    if (outcome.ok) {
      setSelection(null);
      setPreviewBroken(false);
      clearInputElement();
      setSuccessMessage('Profile photo updated successfully.');
      return;
    }

    if (outcome.cancelled) {
      setInfoMessage(
        'Photo upload was cancelled. You can upload again or pick a different image.',
      );
      return;
    }

    setErrorMessage(outcome.errorMessage);
  };

  const stageLabel =
    stage === 'presigning'
      ? 'Preparing secure upload...'
      : stage === 'confirming'
        ? 'Confirming & processing photo...'
        : `Uploading photo... ${progress}%`;

  const avatarSrc = selection ? selection.previewUrl : currentImageUrl;
  const avatarAlt = selection
    ? `${displayName} selected photo preview`
    : `${displayName} profile photo`;

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/jpeg,image/png,image/webp"
      aria-label="Choose profile image file"
      disabled={isPending}
      onChange={handleFileChange}
      className="hidden"
    />
  );

  const controlsBody = (
    <div className="space-y-3">
      {selection ? (
        <div className="rounded-input border border-border-subtle bg-bg-input p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-0.5">
              <p className="truncate text-xs font-semibold text-text-primary">
                Preview: {selection.file.name}{' '}
                <span className="font-normal text-text-muted">
                  ({formatFileSize(selection.file.size)})
                </span>
              </p>
              <p className="text-[11px] text-text-secondary">
                {previewBroken
                  ? 'Browser preview could not be rendered for this file. You can still upload or select another image.'
                  : 'Your saved profile photo remains unchanged until upload is confirmed.'}
              </p>
            </div>

            {!isPending ? (
              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCancelSelection}
                  leftIcon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Cancel Selection
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => void handleUpload()}
                  leftIcon={
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                >
                  Upload Photo
                </Button>
              </div>
            ) : null}
          </div>

          {isPending ? (
            <div className="mt-3 space-y-2 border-t border-border-subtle pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-text-primary">
                  {stageLabel}
                </span>
                {stage === 'uploading' ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={cancelUpload}
                  >
                    Cancel Upload
                  </Button>
                ) : null}
              </div>

              <div
                role="progressbar"
                aria-label="Profile photo upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                className="h-2 w-full overflow-hidden rounded-full bg-bg-card"
              >
                <div
                  className="h-full bg-accent-bright transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {errorMessage ? <Alert variant="error">{errorMessage}</Alert> : null}
      {infoMessage ? <Alert variant="info">{infoMessage}</Alert> : null}
      {successMessage ? (
        <Alert variant="success">{successMessage}</Alert>
      ) : null}
    </div>
  );

  if (variant === 'inline') {
    return (
      <div className="space-y-4">
        {fileInput}
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
            <div className="flex shrink-0 flex-col items-center gap-2">
              <Avatar
                src={avatarSrc}
                name={displayName}
                alt={avatarAlt}
                size="xl"
                onImageError={() => {
                  if (selection) {
                    setPreviewBroken(true);
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={handleTriggerFilePicker}
                leftIcon={
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                }
              >
                Change Photo
              </Button>
            </div>

            {headerContent}
          </div>
        </div>

        {selection || errorMessage || infoMessage || successMessage
          ? controlsBody
          : null}
      </div>
    );
  }

  return (
    <Card>
      {fileInput}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar
            src={avatarSrc}
            name={displayName}
            alt={avatarAlt}
            size="lg"
            onImageError={() => {
              if (selection) {
                setPreviewBroken(true);
              }
            }}
          />
          <div className="min-w-0 space-y-1">
            <h2 className="font-display text-lg font-extrabold uppercase tracking-wide text-text-primary">
              Profile Photo
            </h2>
            <p className="text-xs text-text-secondary">
              JPEG, PNG, or WebP up to 5 MB. Stored securely via signed upload.
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={isPending}
          onClick={handleTriggerFilePicker}
          leftIcon={<Camera className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Change Photo
        </Button>
      </div>

      {selection || errorMessage || infoMessage || successMessage ? (
        <>
          <Divider className="my-4" />
          {controlsBody}
        </>
      ) : null}
    </Card>
  );
}
