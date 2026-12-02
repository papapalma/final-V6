import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { animate, useMotionValue, type AnimationPlaybackControls, type MotionValue } from 'motion/react';
import {
  DRAG_COMMIT_THRESHOLD_PX,
  IDLE_DIM_DELAY_MS,
  VELOCITY_WINDOW_MS,
  applySoftBounds,
  computeFabBounds,
  computeSnapTarget,
  computeVelocity,
  readStoredFabPosition,
  readViewportMetrics,
  resolveFabCoords,
  writeStoredFabPosition,
  type DockSide,
  type FabBounds,
  type StoredFabPosition,
  type VelocitySample,
  type ViewportMetrics,
} from './fabPosition';

export interface DockedFabState {
  side: DockSide;
  x: number;
  y: number;
}

export interface UseDraggableFabOptions {
  isDrawerOpen: boolean;
  totalUnreadCount: number;
  prefersReducedMotion: boolean;
  onToggleDrawer: () => void;
}

export interface UseDraggableFabResult {
  x: MotionValue<number>;
  y: MotionValue<number>;
  docked: DockedFabState;
  viewport: ViewportMetrics;
  isDragging: boolean;
  isPressed: boolean;
  isHovered: boolean;
  isDimmed: boolean;
  handlers: {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerEnter: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onFocus: () => void;
    onBlur: () => void;
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  };
}

interface GestureSession {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  committed: boolean;
  samples: VelocitySample[];
}

interface InitialSnapshot {
  viewport: ViewportMetrics;
  stored: StoredFabPosition;
  bounds: FabBounds;
  docked: DockedFabState;
}

function createInitialSnapshot(): InitialSnapshot {
  const viewport = readViewportMetrics();
  const stored = readStoredFabPosition();
  const bounds = computeFabBounds(viewport);
  const coords = resolveFabCoords(stored, bounds);
  return {
    viewport,
    stored,
    bounds,
    docked: { side: stored.side, x: coords.x, y: coords.y },
  };
}

export function useDraggableFab({
  isDrawerOpen,
  totalUnreadCount,
  prefersReducedMotion,
  onToggleDrawer,
}: UseDraggableFabOptions): UseDraggableFabResult {
  const initialRef = useRef<InitialSnapshot | null>(null);
  if (initialRef.current === null) {
    initialRef.current = createInitialSnapshot();
  }
  const initial = initialRef.current;

  const x = useMotionValue<number>(initial.docked.x);
  const y = useMotionValue<number>(initial.docked.y);

  const [viewport, setViewport] = useState<ViewportMetrics>(initial.viewport);
  const [docked, setDocked] = useState<DockedFabState>(initial.docked);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isPressed, setIsPressed] = useState<boolean>(false);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [isIdle, setIsIdle] = useState<boolean>(false);
  const [wakeNonce, setWakeNonce] = useState<number>(0);

  const viewportRef = useRef<ViewportMetrics>(initial.viewport);
  const boundsRef = useRef<FabBounds>(initial.bounds);
  const storedRef = useRef<StoredFabPosition>(initial.stored);
  const gestureRef = useRef<GestureSession | null>(null);
  const animXRef = useRef<AnimationPlaybackControls | null>(null);
  const animYRef = useRef<AnimationPlaybackControls | null>(null);
  const suppressClickRef = useRef<boolean>(false);
  const suppressClickTimerRef = useRef<number | null>(null);
  const prevUnreadRef = useRef<number>(totalUnreadCount);

  const stopAnimations = useCallback(() => {
    animXRef.current?.stop();
    animYRef.current?.stop();
    animXRef.current = null;
    animYRef.current = null;
  }, []);

  const clearSuppressClickTimer = useCallback(() => {
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
  }, []);

  const wake = useCallback(() => {
    setIsIdle(false);
    setWakeNonce((n) => n + 1);
  }, []);

  // Wake to 100% opacity whenever unread count increases (new incoming message)
  useEffect(() => {
    const prev = prevUnreadRef.current;
    prevUnreadRef.current = totalUnreadCount;
    if (totalUnreadCount > prev) {
      wake();
    }
  }, [totalUnreadCount, wake]);

  // AssistiveTouch 3s idle auto-dim lifecycle
  const shouldStayBright = isDrawerOpen || isDragging || isPressed || isHovered || isFocused;

  useEffect(() => {
    if (shouldStayBright) {
      setIsIdle(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsIdle(true);
    }, IDLE_DIM_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [shouldStayBright, wakeNonce]);

  // Re-clamp cleanly on resize or orientation change
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleResize = () => {
      const nextViewport = readViewportMetrics();
      const nextBounds = computeFabBounds(nextViewport);
      viewportRef.current = nextViewport;
      boundsRef.current = nextBounds;
      setViewport(nextViewport);

      // Avoid snapping while user is mid-drag; pointerup will snap using updated bounds
      if (gestureRef.current?.committed) return;

      stopAnimations();
      const coords = resolveFabCoords(storedRef.current, nextBounds);
      x.set(coords.x);
      y.set(coords.y);
      setDocked({ side: storedRef.current.side, x: coords.x, y: coords.y });
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('orientationchange', handleResize, { passive: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, [stopAnimations, x, y]);

  // Clean up running springs and timers on unmount
  useEffect(() => {
    return () => {
      stopAnimations();
      clearSuppressClickTimer();
    };
  }, [stopAnimations, clearSuppressClickTimer]);

  const finishGesture = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const session = gestureRef.current;
      if (!session || session.pointerId !== e.pointerId) return;

      try {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore if capture was already released or unsupported
      }

      gestureRef.current = null;
      setIsPressed(false);

      if (!session.committed) {
        // If the user tapped mid-flight during a snap spring, finish settling to the docked edge
        const expected = resolveFabCoords(storedRef.current, boundsRef.current);
        if (Math.hypot(x.get() - expected.x, y.get() - expected.y) > 0.5) {
          if (prefersReducedMotion) {
            x.set(expected.x);
            y.set(expected.y);
          } else {
            const settleConfig = { type: 'spring' as const, duration: 0.36, bounce: 0 };
            animXRef.current = animate(x, expected.x, settleConfig);
            animYRef.current = animate(y, expected.y, settleConfig);
          }
        }
        wake();
        return;
      }

      setIsDragging(false);
      suppressClickRef.current = true;
      clearSuppressClickTimer();
      suppressClickTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
        suppressClickTimerRef.current = null;
      }, 400);

      const now = performance.now();
      const velocity = computeVelocity(session.samples, now);
      const snap = computeSnapTarget({ x: x.get(), y: y.get() }, velocity, boundsRef.current);

      const nextStored: StoredFabPosition = { side: snap.side, yRatio: snap.yRatio };
      storedRef.current = nextStored;
      writeStoredFabPosition(nextStored);
      setDocked({ side: snap.side, x: snap.x, y: snap.y });

      if (prefersReducedMotion) {
        x.set(snap.x);
        y.set(snap.y);
      } else {
        const springConfig = snap.isFlick
          ? { type: 'spring' as const, duration: 0.38, bounce: 0.16 }
          : { type: 'spring' as const, duration: 0.36, bounce: 0 };

        animXRef.current = animate(x, snap.x, { ...springConfig, velocity: velocity.vx });
        animYRef.current = animate(y, snap.y, { ...springConfig, velocity: velocity.vy });
      }

      wake();
    },
    [clearSuppressClickTimer, prefersReducedMotion, wake, x, y],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (gestureRef.current !== null) return;

      // Interrupt any running snap spring immediately from its live on-screen position
      stopAnimations();
      const liveX = x.get();
      const liveY = y.get();

      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Fallback safely when synthetic pointerId cannot be captured
      }

      const now = performance.now();
      gestureRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        grabOffsetX: e.clientX - liveX,
        grabOffsetY: e.clientY - liveY,
        committed: false,
        samples: [{ x: liveX, y: liveY, t: now }],
      };

      setIsPressed(true);
      setIsIdle(false);
    },
    [stopAnimations, x, y],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const session = gestureRef.current;
      if (!session || session.pointerId !== e.pointerId) return;

      if (!session.committed) {
        const travel = Math.hypot(
          e.clientX - session.startClientX,
          e.clientY - session.startClientY,
        );
        if (travel < DRAG_COMMIT_THRESHOLD_PX) return;
        session.committed = true;
        setIsDragging(true);
      }

      const bounds = boundsRef.current;
      const vp = viewportRef.current;
      const rawX = e.clientX - session.grabOffsetX;
      const rawY = e.clientY - session.grabOffsetY;

      const boundedX = applySoftBounds(rawX, bounds.minX, bounds.maxX, vp.width);
      const boundedY = applySoftBounds(rawY, bounds.minY, bounds.maxY, vp.height);

      x.set(boundedX);
      y.set(boundedY);

      const now = performance.now();
      session.samples.push({ x: boundedX, y: boundedY, t: now });

      // Retain a short trailing history for velocity calculation
      const minKeepTime = now - VELOCITY_WINDOW_MS * 2;
      while (session.samples.length > 2 && session.samples[0].t < minKeepTime) {
        session.samples.shift();
      }
    },
    [x, y],
  );

  const onPointerEnter = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse') {
      setIsHovered(true);
    }
  }, []);

  const onPointerLeave = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse') {
      setIsHovered(false);
    }
  }, []);

  const onFocus = useCallback(() => {
    setIsFocused(true);
  }, []);

  const onBlur = useCallback(() => {
    setIsFocused(false);
  }, []);

  const onClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        clearSuppressClickTimer();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      wake();
      onToggleDrawer();
    },
    [clearSuppressClickTimer, onToggleDrawer, wake],
  );

  return {
    x,
    y,
    docked,
    viewport,
    isDragging,
    isPressed,
    isHovered,
    isDimmed: !shouldStayBright && isIdle,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finishGesture,
      onPointerCancel: finishGesture,
      onPointerEnter,
      onPointerLeave,
      onFocus,
      onBlur,
      onClick,
    },
  };
}
