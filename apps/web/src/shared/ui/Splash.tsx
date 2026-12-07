import { useEffect, useRef, useState } from 'react';

/** Навіть якщо відео не завантажилось, заставка не тримає сайт довше. */
const MAX_MS = 3500;
const FADE_MS = 300;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Заставка при відкритті сайту. Тло саме чорне: iOS не вміє прозорість у VP9
 * і малює там чорний, тож на всіх пристроях вигляд однаковий.
 */
export function Splash() {
  const [state, setState] = useState<'play' | 'fade' | 'gone'>(() =>
    reducedMotion() ? 'gone' : 'play',
  );
  const video = useRef<HTMLVideoElement>(null);
  const close = () => setState((s) => (s === 'play' ? 'fade' : s));

  useEffect(() => {
    if (state === 'gone') return;
    if (state === 'fade') {
      const t = setTimeout(() => setState('gone'), FADE_MS);
      return () => clearTimeout(t);
    }
    // Автовідтворення можуть заборонити (напр. режим енергозбереження).
    video.current?.play().catch((e: DOMException) => {
      if (e.name === 'NotAllowedError') close();
    });
    const t = setTimeout(close, MAX_MS);
    return () => clearTimeout(t);
  }, [state]);

  if (state === 'gone') return null;
  return (
    <div
      aria-hidden="true"
      onClick={close}
      className={`fixed inset-0 z-[1000] flex items-center justify-center bg-black transition-opacity duration-300 ${
        state === 'fade' ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <video
        ref={video}
        src="/splash-house.webm"
        className="h-48 w-48"
        autoPlay
        muted
        playsInline
        preload="auto"
        onEnded={close}
        onError={close}
      />
    </div>
  );
}
