'use client';

import { useEffect, useRef, useState } from 'react';

export type AuthPhase = 'idle' | 'submitting' | 'success';
export const AUTH_SUCCESS_DURATION = 2800;

/** Keep the celebration client-side; never delay or retry an authentication request. */
export function useAuthTransition() {
  const [phase, setPhase] = useState<AuthPhase>('idle');
  const mounted = useRef(true);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  function begin() {
    if (busy.current || !mounted.current) return false;
    busy.current = true;
    setPhase('submitting');
    return true;
  }

  function complete(navigate: () => void) {
    if (!mounted.current || timer.current !== null) return;
    setPhase('success');
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : AUTH_SUCCESS_DURATION;
    timer.current = setTimeout(() => {
      if (mounted.current) navigate();
    }, duration);
  }

  function fail() {
    if (!mounted.current) return false;
    busy.current = false;
    setPhase('idle');
    return true;
  }

  return { phase, submitting: phase !== 'idle', begin, complete, fail };
}
