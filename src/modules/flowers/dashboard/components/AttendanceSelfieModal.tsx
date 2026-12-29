import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera } from 'lucide-react';
import type { FlowerAttendanceAction, FlowerAttendancePerson } from '../../shared/types/flower-attendance';

const SELFIE_WIDTH = 480;

function drawSelfie(source: CanvasImageSource, width: number, height: number, mirror: boolean): string {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, SELFIE_WIDTH / width);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This device could not take the photo.');
  if (mirror) {
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
  }
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7);
}

interface AttendanceSelfieModalProps {
  person: FlowerAttendancePerson;
  action: FlowerAttendanceAction;
  onCancel: () => void;
  /** Saves the clock-in/out. Throws with a message to show here. */
  onSnap: (selfieDataUrl: string) => Promise<void>;
}

export default function AttendanceSelfieModal({ person, action, onCancel, onSnap }: AttendanceSelfieModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const savingRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [cameraBlocked, setCameraBlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selfie, setSelfie] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let closed = false;

    async function openCamera() {
      try {
        const opened = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        if (closed) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        if (videoRef.current) {
          videoRef.current.srcObject = opened;
          await videoRef.current.play();
        }
      } catch {
        if (!closed) setCameraBlocked(true);
      }
    }

    void openCamera();
    return () => {
      closed = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function save(dataUrl: string) {
    // Ref guard: a fast double tap would otherwise save twice.
    if (savingRef.current) return;
    savingRef.current = true;
    setSelfie(dataUrl);
    setSaving(true);
    setErrorMessage('');
    try {
      await onSnap(dataUrl);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save. Please try again.');
      setSelfie('');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function snap() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    void save(drawSelfie(video, video.videoWidth, video.videoHeight, true));
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      await save(drawSelfie(image, image.width, image.height, false));
    } catch {
      setErrorMessage('That photo could not be read. Please try again.');
    }
  }

  const title = action === 'in' ? 'Time in' : 'Time out';

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-brand-dark/60 p-3">
      <div role="dialog" aria-modal="true" aria-label={`${title}: ${person.name}`} className="flower-card w-full max-w-lg overflow-hidden">
        <div className="px-4 py-3 sm:px-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-accent">{title}</p>
          <p className="font-serif text-xl font-semibold text-brand-dark">{person.name}</p>
        </div>

        <div className="relative flex aspect-[4/3] max-h-[60vh] w-full items-center justify-center bg-brand-dark">
          {cameraBlocked ? (
            <div className="px-6 text-center text-sm text-white">
              {selfie ? (
                <img src={selfie} alt="Your selfie" className="mx-auto max-h-56 rounded-xl" />
              ) : (
                <>
                  <p>The camera is blocked or not available. Allow the camera for this site, then try again, or take the photo below.</p>
                  <label className="flower-btn-secondary mt-4 cursor-pointer bg-white">
                    <Camera className="mr-2 h-4 w-4" />
                    Open camera
                    <input type="file" accept="image/*" capture="user" className="sr-only" onChange={(event) => void handleFile(event)} />
                  </label>
                </>
              )}
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                muted
                playsInline
                onLoadedData={() => setReady(true)}
                className="h-full w-full -scale-x-100 object-cover"
              />
              {selfie ? <img src={selfie} alt="Your selfie" className="absolute inset-0 h-full w-full object-cover" /> : null}
              {!ready ? <p className="absolute text-sm text-white">Opening the camera...</p> : null}
            </>
          )}
        </div>

        <div className="p-4 sm:p-5">
          {errorMessage ? (
            <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {errorMessage}
            </p>
          ) : null}
          <div className="flex gap-2">
            <button type="button" className="flower-btn-secondary" onClick={onCancel} disabled={saving}>
              Cancel
            </button>
            {!cameraBlocked ? (
              <button type="button" className="flower-btn-primary flex-1" onClick={snap} disabled={!ready || saving}>
                {saving ? 'Saving...' : `Snap ${person.name}`}
              </button>
            ) : saving ? (
              <p className="flex flex-1 items-center justify-center text-sm font-semibold text-brand-brown">Saving...</p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
