import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileImage, LoaderCircle } from 'lucide-react';
import { callErp, decodeAuthorizedImagePreview, type AuthorizedFilePreview } from './api';
import { translate, type UiLanguage } from './i18n';

export default function AuthorizedImagePreview({
  accessToken,
  cacheScope,
  fileId,
  alt,
  className,
  fallback,
  large = false,
  language = 'en',
}: {
  accessToken: string;
  cacheScope: string;
  fileId: string;
  alt: string;
  className: string;
  fallback?: ReactNode;
  large?: boolean;
  language?: UiLanguage;
}) {
  const imageRef = useRef<HTMLSpanElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  useEffect(() => {
    setIsVisible(false);
    const element = imageRef.current;
    if (!fileId || !element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setIsVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '120px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [fileId]);
  const imageQuery = useQuery({
    queryKey: ['authorized-image-preview', cacheScope, fileId],
    queryFn: async ({ signal }) => {
      const preview = await callErp<AuthorizedFilePreview>(accessToken, 'getAuthorizedFilePreview', [fileId], signal);
      decodeAuthorizedImagePreview(preview);
      return preview;
    },
    enabled: Boolean(fileId) && isVisible,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const [previewUrl, setPreviewUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setPreviewUrl('');
    setFailed(false);
    if (!imageQuery.data) return;
    const objectUrl = URL.createObjectURL(decodeAuthorizedImagePreview(imageQuery.data));
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [imageQuery.data]);

  return <span ref={imageRef} className={`authorized-image ${className}${large ? ' large' : ''}`}>
    {previewUrl && !failed
      ? <img src={previewUrl} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      : imageQuery.isPending && fileId
        ? <LoaderCircle className="spin-icon" size={large ? 24 : 14} aria-label={translate(language, 'Loading image preview…')} />
        : (imageQuery.isError || failed) && large
          ? <span className="image-preview-fallback">
            <FileImage size={28} aria-hidden="true" />
            <small title={imageQuery.error instanceof Error ? imageQuery.error.message : undefined}>{translate(language, 'Image preview could not be loaded.')}</small>
            <button type="button" className="button secondary compact" onClick={(event) => {
              event.stopPropagation();
              void imageQuery.refetch();
            }}>{translate(language, 'Retry')}</button>
          </span>
          : fallback || <FileImage size={large ? 28 : 16} aria-hidden="true" />}
  </span>;
}
