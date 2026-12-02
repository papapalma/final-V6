/**
 * Pure geometry, Apple Fluid Interfaces physics, persistence, and side-aware
 * drawer placement for the movable floating Messenger button.
 */

export type DockSide = 'left' | 'right';

export interface ViewportMetrics {
  width: number;
  height: number;
  safeTop: number;
  safeRight: number;
  safeBottom: number;
  safeLeft: number;
}

export interface FabBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface StoredFabPosition {
  side: DockSide;
  yRatio: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Velocity2D {
  vx: number;
  vy: number;
}

export interface VelocitySample {
  x: number;
  y: number;
  t: number;
}

export interface SnapResult {
  side: DockSide;
  x: number;
  y: number;
  yRatio: number;
  isFlick: boolean;
}

export interface DrawerPlacement {
  isMobileSheet: boolean;
  zIndex: number;
  transformOrigin: string;
  enterX: number;
  enterY: number;
  positionStyle: {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
    width?: number;
    height?: number | string;
    maxHeight?: number | string;
  };
}

export const FAB_SIZE = 56;
export const FAB_STORAGE_KEY = 'bmdc-messenger-fab-pos';
export const DRAG_COMMIT_THRESHOLD_PX = 10;

export const TABLET_BREAKPOINT = 640;
export const DESKTOP_BREAKPOINT = 1024;
export const DESKTOP_SIDEBAR_WIDTH = 256;
export const TOPBAR_HEIGHT = 64;
export const BOTTOM_NAV_HEIGHT = 64;

export const EDGE_MARGIN_MOBILE = 16;
export const EDGE_MARGIN_WIDE = 24;
export const VERTICAL_GAP = 16;

export const HORIZONTAL_DECAY_RATE = 0.998;
export const VERTICAL_DECAY_RATE = 0.99;
export const FLICK_VELOCITY_THRESHOLD = 450;
export const RUBBERBAND_COEFF = 0.55;
export const VELOCITY_WINDOW_MS = 100;
export const VELOCITY_STALE_MS = 120;
export const MAX_VELOCITY_PX_PER_SEC = 4000;

export const IDLE_DIM_DELAY_MS = 3000;
export const IDLE_DIM_OPACITY = 0.65;

const DRAWER_WIDTH_DESKTOP = 380;
const DRAWER_MAX_HEIGHT_DESKTOP = 580;
const DRAWER_GAP = 12;
const DRAWER_MIN_STACKED_HEIGHT = 360;
const MOBILE_DRAWER_MARGIN_X = 12;
const MOBILE_DRAWER_BOTTOM_OFFSET = 84;

export function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function defaultFabPosition(): StoredFabPosition {
  return { side: 'right', yRatio: 1 };
}

function normalizeViewport(viewport: ViewportMetrics): ViewportMetrics {
  const width =
    Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : DESKTOP_BREAKPOINT;
  const height =
    Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 768;
  return {
    width,
    height,
    safeTop: Number.isFinite(viewport.safeTop) && viewport.safeTop > 0 ? viewport.safeTop : 0,
    safeRight: Number.isFinite(viewport.safeRight) && viewport.safeRight > 0 ? viewport.safeRight : 0,
    safeBottom:
      Number.isFinite(viewport.safeBottom) && viewport.safeBottom > 0 ? viewport.safeBottom : 0,
    safeLeft: Number.isFinite(viewport.safeLeft) && viewport.safeLeft > 0 ? viewport.safeLeft : 0,
  };
}

/**
 * Compute safe drag/dock bounds for the FAB's top-left corner, respecting the
 * top bar (64px), mobile bottom nav (64px + safe-area), desktop sidebar (256px),
 * and corner NotificationBadge clearance (>= 16px).
 */
export function computeFabBounds(rawViewport: ViewportMetrics): FabBounds {
  const viewport = normalizeViewport(rawViewport);
  const isDesktop = viewport.width >= DESKTOP_BREAKPOINT;
  const isWide = viewport.width >= TABLET_BREAKPOINT;
  const marginX = isWide ? EDGE_MARGIN_WIDE : EDGE_MARGIN_MOBILE;

  const minX = (isDesktop ? DESKTOP_SIDEBAR_WIDTH : 0) + viewport.safeLeft + marginX;
  const maxX = Math.max(minX, viewport.width - viewport.safeRight - marginX - FAB_SIZE);

  const minY = TOPBAR_HEIGHT + viewport.safeTop + VERTICAL_GAP;
  const bottomClearance = isDesktop ? EDGE_MARGIN_WIDE : BOTTOM_NAV_HEIGHT + VERTICAL_GAP;
  const maxY = Math.max(minY, viewport.height - viewport.safeBottom - bottomClearance - FAB_SIZE);

  return { minX, maxX, minY, maxY };
}

export function resolveFabCoords(stored: StoredFabPosition, bounds: FabBounds): Point2D {
  const ratio = clamp(Number.isFinite(stored.yRatio) ? stored.yRatio : 1, 0, 1);
  const x = stored.side === 'left' ? bounds.minX : bounds.maxX;
  const y = bounds.minY + ratio * (bounds.maxY - bounds.minY);
  return { x, y };
}

export function toStoredPosition(side: DockSide, y: number, bounds: FabBounds): StoredFabPosition {
  const span = bounds.maxY - bounds.minY;
  const yRatio = span > 0 ? clamp((y - bounds.minY) / span, 0, 1) : 1;
  return { side, yRatio };
}

/**
 * Apple WWDC rubber-band resistance past a soft boundary.
 */
export function rubberband(
  overshoot: number,
  dimension: number,
  c: number = RUBBERBAND_COEFF,
): number {
  if (overshoot === 0 || dimension <= 0) return 0;
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot));
}

export function applySoftBounds(
  raw: number,
  min: number,
  max: number,
  dimension: number,
): number {
  if (raw < min) {
    return min + rubberband(raw - min, dimension);
  }
  if (raw > max) {
    return max + rubberband(raw - max, dimension);
  }
  return raw;
}

/**
 * Apple WWDC exponential momentum projection: (v / 1000) * rate / (1 - rate).
 */
export function projectMomentum(
  velocityPxPerSec: number,
  rate: number = HORIZONTAL_DECAY_RATE,
): number {
  if (!Number.isFinite(velocityPxPerSec) || velocityPxPerSec === 0) return 0;
  return (velocityPxPerSec / 1000) * (rate / (1 - rate));
}

/**
 * Derive release velocity (px/s) from recent pointer samples inside the
 * trailing window. Returns zero if the user paused before releasing.
 */
export function computeVelocity(samples: readonly VelocitySample[], releaseTime: number): Velocity2D {
  if (samples.length < 2) {
    return { vx: 0, vy: 0 };
  }

  const latest = samples[samples.length - 1];
  if (releaseTime - latest.t > VELOCITY_STALE_MS) {
    return { vx: 0, vy: 0 };
  }

  const cutoff = latest.t - VELOCITY_WINDOW_MS;
  let earliest = samples[0];
  for (let i = samples.length - 2; i >= 0; i -= 1) {
    earliest = samples[i];
    if (earliest.t <= cutoff) {
      break;
    }
  }

  const dtSec = (latest.t - earliest.t) / 1000;
  if (dtSec < 0.004) {
    return { vx: 0, vy: 0 };
  }

  return {
    vx: clamp((latest.x - earliest.x) / dtSec, -MAX_VELOCITY_PX_PER_SEC, MAX_VELOCITY_PX_PER_SEC),
    vy: clamp((latest.y - earliest.y) / dtSec, -MAX_VELOCITY_PX_PER_SEC, MAX_VELOCITY_PX_PER_SEC),
  };
}

/**
 * Project release velocity forward to select the target left/right edge and
 * clamped vertical resting coordinate.
 */
export function computeSnapTarget(
  current: Point2D,
  velocity: Velocity2D,
  bounds: FabBounds,
): SnapResult {
  const projectedX = current.x + projectMomentum(velocity.vx, HORIZONTAL_DECAY_RATE);
  const midX = (bounds.minX + bounds.maxX) / 2;
  const side: DockSide = projectedX < midX ? 'left' : 'right';
  const x = side === 'left' ? bounds.minX : bounds.maxX;

  const projectedY = current.y + projectMomentum(velocity.vy, VERTICAL_DECAY_RATE);
  const y = clamp(projectedY, bounds.minY, bounds.maxY);

  const speed = Math.hypot(velocity.vx, velocity.vy);
  const isFlick = speed >= FLICK_VELOCITY_THRESHOLD;
  const { yRatio } = toStoredPosition(side, y, bounds);

  return { side, x, y, yRatio, isFlick };
}

/**
 * Compute adaptive drawer geometry anchored to the FAB's current docked edge:
 * - Mobile (< 640px): full-width sheet layered above the FAB with quadrant-matched origin.
 * - Tablet/Desktop (>= 640px): 380px floating panel aligned to the FAB's left/right edge,
 *   opening above or below (or beside on tight mid-height screens) so the FAB stays usable.
 */
export function computeDrawerPlacement(
  fab: { side: DockSide; x: number; y: number },
  rawViewport: ViewportMetrics,
): DrawerPlacement {
  const viewport = normalizeViewport(rawViewport);
  const inTopHalf = fab.y + FAB_SIZE / 2 < viewport.height / 2;

  if (viewport.width < TABLET_BREAKPOINT) {
    return {
      isMobileSheet: true,
      zIndex: 45,
      transformOrigin: `${inTopHalf ? 'top' : 'bottom'} ${fab.side}`,
      enterX: 0,
      enterY: inTopHalf ? -16 : 16,
      positionStyle: {
        left: MOBILE_DRAWER_MARGIN_X + viewport.safeLeft,
        right: MOBILE_DRAWER_MARGIN_X + viewport.safeRight,
        bottom: MOBILE_DRAWER_BOTTOM_OFFSET + viewport.safeBottom,
        height: '72dvh',
        maxHeight: '85dvh',
      },
    };
  }

  const isDesktop = viewport.width >= DESKTOP_BREAKPOINT;
  const topLimit = TOPBAR_HEIGHT + viewport.safeTop + VERTICAL_GAP;
  const bottomClearance = isDesktop ? EDGE_MARGIN_WIDE : BOTTOM_NAV_HEIGHT + VERTICAL_GAP;
  const bottomLimit = viewport.height - viewport.safeBottom - bottomClearance;

  const spaceAbove = fab.y - DRAWER_GAP - topLimit;
  const spaceBelow = bottomLimit - (fab.y + FAB_SIZE + DRAWER_GAP);
  const rightEdgeOffset = Math.max(EDGE_MARGIN_MOBILE, viewport.width - (fab.x + FAB_SIZE));

  const horizontalAnchor =
    fab.side === 'left' ? { left: fab.x } : { right: rightEdgeOffset };

  // Prefer opening above when FAB sits in the lower region with enough height
  if (spaceAbove >= DRAWER_MIN_STACKED_HEIGHT && spaceAbove >= spaceBelow) {
    const height = Math.min(DRAWER_MAX_HEIGHT_DESKTOP, Math.floor(spaceAbove));
    return {
      isMobileSheet: false,
      zIndex: 45,
      transformOrigin: `bottom ${fab.side}`,
      enterX: 0,
      enterY: 16,
      positionStyle: {
        ...horizontalAnchor,
        bottom: Math.round(viewport.height - (fab.y - DRAWER_GAP)),
        width: DRAWER_WIDTH_DESKTOP,
        height,
      },
    };
  }

  // Flip below when FAB sits in the upper region with enough height
  if (spaceBelow >= DRAWER_MIN_STACKED_HEIGHT) {
    const height = Math.min(DRAWER_MAX_HEIGHT_DESKTOP, Math.floor(spaceBelow));
    return {
      isMobileSheet: false,
      zIndex: 45,
      transformOrigin: `top ${fab.side}`,
      enterX: 0,
      enterY: -16,
      positionStyle: {
        ...horizontalAnchor,
        top: Math.round(fab.y + FAB_SIZE + DRAWER_GAP),
        width: DRAWER_WIDTH_DESKTOP,
        height,
      },
    };
  }

  // Mid-height FAB on a shorter viewport: place horizontally beside the FAB when width allows
  const usableHeight = Math.max(300, Math.floor(bottomLimit - topLimit));
  const height = Math.min(DRAWER_MAX_HEIGHT_DESKTOP, usableHeight);
  const contentWidth =
    viewport.width -
    (isDesktop ? DESKTOP_SIDEBAR_WIDTH : 0) -
    viewport.safeLeft -
    viewport.safeRight;

  if (contentWidth >= DRAWER_WIDTH_DESKTOP + FAB_SIZE + EDGE_MARGIN_WIDE * 2 + DRAWER_GAP) {
    const top = Math.round(
      clamp(
        fab.y + FAB_SIZE / 2 - height / 2,
        topLimit,
        Math.max(topLimit, bottomLimit - height),
      ),
    );
    const besideAnchor =
      fab.side === 'left'
        ? { left: Math.round(fab.x + FAB_SIZE + DRAWER_GAP) }
        : { right: Math.round(viewport.width - fab.x + DRAWER_GAP) };

    return {
      isMobileSheet: false,
      zIndex: 45,
      transformOrigin: `center ${fab.side}`,
      enterX: fab.side === 'left' ? -16 : 16,
      enterY: 0,
      positionStyle: {
        ...besideAnchor,
        top,
        width: DRAWER_WIDTH_DESKTOP,
        height,
      },
    };
  }

  // Narrow & short tablet fallback: anchor within safe vertical bounds above FAB layer
  return {
    isMobileSheet: false,
    zIndex: 45,
    transformOrigin: `${inTopHalf ? 'top' : 'bottom'} ${fab.side}`,
    enterX: 0,
    enterY: inTopHalf ? -16 : 16,
    positionStyle: {
      ...horizontalAnchor,
      bottom: Math.round(viewport.height - bottomLimit),
      width: Math.min(DRAWER_WIDTH_DESKTOP, Math.floor(viewport.width - EDGE_MARGIN_WIDE * 2)),
      height,
    },
  };
}

export function readStoredFabPosition(storage?: Pick<Storage, 'getItem'>): StoredFabPosition {
  const fallback = defaultFabPosition();
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return fallback;
    const raw = target.getItem(FAB_STORAGE_KEY);
    if (!raw) return fallback;

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;

    const record = parsed as Record<string, unknown>;
    const side = record.side;
    const yRatio = record.yRatio;
    if ((side !== 'left' && side !== 'right') || typeof yRatio !== 'number' || !Number.isFinite(yRatio)) {
      return fallback;
    }

    return { side, yRatio: clamp(yRatio, 0, 1) };
  } catch {
    return fallback;
  }
}

export function writeStoredFabPosition(
  pos: StoredFabPosition,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!target) return;
    target.setItem(
      FAB_STORAGE_KEY,
      JSON.stringify({
        side: pos.side,
        yRatio: Number(clamp(pos.yRatio, 0, 1).toFixed(4)),
      }),
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function parseCssPx(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function readViewportMetrics(): ViewportMetrics {
  if (typeof window === 'undefined') {
    return {
      width: DESKTOP_BREAKPOINT,
      height: 768,
      safeTop: 0,
      safeRight: 0,
      safeBottom: 0,
      safeLeft: 0,
    };
  }

  let safeTop = 0;
  let safeRight = 0;
  let safeBottom = 0;
  let safeLeft = 0;

  if (typeof document !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(document.documentElement);
    safeTop = parseCssPx(style.getPropertyValue('--safe-area-top'));
    safeRight = parseCssPx(style.getPropertyValue('--safe-area-right'));
    safeBottom = parseCssPx(style.getPropertyValue('--safe-area-bottom'));
    safeLeft = parseCssPx(style.getPropertyValue('--safe-area-left'));
  }

  return {
    width: window.innerWidth,
    height: window.innerHeight,
    safeTop,
    safeRight,
    safeBottom,
    safeLeft,
  };
}
