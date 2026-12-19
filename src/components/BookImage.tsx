import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { getBookImageBlob } from '../services/storage';

interface BookImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  bookId: string;
  imageKey?: string;
}

export function BookImage({ bookId, imageKey, src, ...props }: BookImageProps) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!imageKey) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    getBookImageBlob(bookId, imageKey).then(blob => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [bookId, imageKey]);
  const source = imageKey ? url : src;
  return source ? <img {...props} src={source} /> : null;
}
