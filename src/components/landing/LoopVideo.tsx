"use client";
// A muted, looping background video that stays still for people who ask for reduced motion
// (and starts again if they turn that off). Without a file it shows the placeholder still.
import { useEffect, useRef } from "react";

export function LoopVideo({ src, poster, className }: { src: string | undefined; poster: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (video === null || src === undefined) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      if (query.matches) video.pause();
      // A refused autoplay (power saving, data saver) leaves the still frame: nothing to do.
      else void video.play().catch(() => undefined);
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [src]);
  if (src === undefined) return <img className={className} src={poster} alt="" aria-hidden="true" />;
  return <video ref={ref} className={className} src={src} poster={poster} muted loop playsInline preload="metadata" aria-hidden="true" />;
}
