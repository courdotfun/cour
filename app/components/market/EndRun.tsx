"use client";
// Triggers the v8 end-of-page "Oink run" strip (public/end-run.js) each time Home mounts —
// Next renders #home client-side, so the original load-time IIFE alone would miss it.
import { useEffect } from "react";
export function EndRun() {
  useEffect(() => {
    let n = 0;
    const iv = setInterval(() => {
      const f = (window as any).__courEndRun;
      if (f || ++n > 40) {
        clearInterval(iv);
        f?.();
      }
    }, 150);
    return () => clearInterval(iv);
  }, []);
  return null;
}
