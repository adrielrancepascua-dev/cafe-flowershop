import { useEffect, useState } from 'react';
import { getFlowerAttendanceSelfieUrl } from '../../../../services/flowers/attendance';

/** Selfie links stop working after an hour, and this page can stay open all day. */
const REFRESH_LINK_MS = 45 * 60_000;

/** Admin and co-admin only: small selfie, tap to open it full size. */
export default function AttendanceSelfie({ path, label }: { path: string; label: string }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    const load = () =>
      getFlowerAttendanceSelfieUrl(path)
        .then((next) => {
          if (cancelled) return;
          setUrl(next);
          setFailed(false);
        })
        .catch(() => !cancelled && setFailed(true));
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_LINK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [path]);

  if (!path || failed) {
    return (
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-brand-beige/50 text-center text-[10px] leading-tight text-brand-brown/60">
        {path ? 'No photo' : 'Photo deleted'}
      </span>
    );
  }
  if (!url) return <span className="block h-14 w-14 shrink-0 animate-pulse rounded-lg bg-brand-beige/60" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block shrink-0">
      <img src={url} alt={label} className="h-14 w-14 rounded-lg object-cover" loading="lazy" onError={() => setFailed(true)} />
    </a>
  );
}
