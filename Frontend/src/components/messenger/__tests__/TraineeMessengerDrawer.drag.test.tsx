import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import {
  FAB_SIZE,
  FAB_STORAGE_KEY,
  IDLE_DIM_DELAY_MS,
  applySoftBounds,
  computeDrawerPlacement,
  computeFabBounds,
  computeSnapTarget,
  computeVelocity,
  projectMomentum,
  readStoredFabPosition,
  rubberband,
  writeStoredFabPosition,
  type ViewportMetrics,
} from '../fabPosition';

const mockMessengerState = {
  isDrawerOpen: false,
  setIsDrawerOpen: vi.fn<(open: boolean) => void>(),
  totalUnreadCount: 0,
  activeConversationId: null as string | null,
  setActiveConversationId: vi.fn<(id: string | null) => void>(),
};

let mockReducedMotion = false;

vi.mock('../../../contexts/MessengerContext', () => ({
  useMessenger: () => mockMessengerState,
}));

vi.mock('../ConversationList', () => ({
  ConversationList: () => <div data-testid="mock-conversation-list">Conversations</div>,
}));

vi.mock('../ChatThread', () => ({
  ChatThread: () => <div data-testid="mock-chat-thread">Thread</div>,
}));

vi.mock('motion/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('motion/react')>();
  return {
    ...actual,
    useReducedMotion: () => mockReducedMotion,
  };
});

import { TraineeMessengerDrawer } from '../TraineeMessengerDrawer';

// Ensure PointerEvent exists in JSDOM with clientX/clientY/pointerId/pointerType support
if (typeof window !== 'undefined' && typeof window.PointerEvent === 'undefined') {
  class PointerEventPolyfill extends MouseEvent {
    pointerId: number;
    pointerType: string;

    constructor(type: string, params: PointerEventInit = {}) {
      super(type, params);
      this.pointerId = params.pointerId ?? 1;
      this.pointerType = params.pointerType ?? 'touch';
    }
  }
  (window as unknown as { PointerEvent: typeof PointerEventPolyfill }).PointerEvent =
    PointerEventPolyfill;
}

function setViewportSize(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: height,
  });
}

function dispatchPointer(
  target: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'pointerover' | 'pointerout',
  init: { clientX?: number; clientY?: number; pointerId?: number; pointerType?: string; button?: number } = {},
) {
  const event = new window.PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    pointerId: init.pointerId ?? 1,
    pointerType: init.pointerType ?? 'touch',
    button: init.button ?? 0,
  });
  fireEvent(target, event);
}

describe('fabPosition pure physics & layout engine', () => {
  it('computes mobile safe bounds respecting top bar, bottom nav, badge margin, and OS safe-area', () => {
    const mobile: ViewportMetrics = {
      width: 390,
      height: 844,
      safeTop: 0,
      safeRight: 0,
      safeBottom: 0,
      safeLeft: 0,
    };
    expect(computeFabBounds(mobile)).toEqual({
      minX: 16,
      maxX: 390 - 16 - FAB_SIZE,
      minY: 80,
      maxY: 844 - 80 - FAB_SIZE,
    });

    const mobileWithNotch: ViewportMetrics = {
      width: 390,
      height: 844,
      safeTop: 47,
      safeRight: 0,
      safeBottom: 34,
      safeLeft: 0,
    };
    expect(computeFabBounds(mobileWithNotch)).toEqual({
      minX: 16,
      maxX: 318,
      minY: 127,
      maxY: 674,
    });
  });

  it('clears the 256px desktop sidebar on >= 1024px viewports', () => {
    const desktop: ViewportMetrics = {
      width: 1280,
      height: 800,
      safeTop: 0,
      safeRight: 0,
      safeBottom: 0,
      safeLeft: 0,
    };
    expect(computeFabBounds(desktop)).toEqual({
      minX: 256 + 24,
      maxX: 1280 - 24 - FAB_SIZE,
      minY: 80,
      maxY: 800 - 24 - FAB_SIZE,
    });
  });

  it('applies exact 1:1 coords inside bounds and monotonic rubber-band resistance outside bounds', () => {
    expect(applySoftBounds(150, 16, 318, 390)).toBe(150);

    const smallOver = applySoftBounds(340, 16, 318, 390);
    const largeOver = applySoftBounds(500, 16, 318, 390);
    expect(smallOver).toBeGreaterThan(318);
    expect(smallOver).toBeLessThan(340);
    expect(largeOver).toBeGreaterThan(smallOver);
    expect(largeOver).toBeLessThan(500);

    const under = applySoftBounds(-40, 16, 318, 390);
    expect(under).toBeLessThan(16);
    expect(under).toBeGreaterThan(-40);
    expect(rubberband(0, 390)).toBe(0);
  });

  it('projects fast flick momentum across the midline to snap to the opposite edge', () => {
    const bounds = computeFabBounds({
      width: 390,
      height: 844,
      safeTop: 0,
      safeRight: 0,
      safeBottom: 0,
      safeLeft: 0,
    });

    // Calm drop on right side stays right without flick bounce
    const calm = computeSnapTarget({ x: 240, y: 400 }, { vx: -40, vy: 0 }, bounds);
    expect(calm.side).toBe('right');
    expect(calm.x).toBe(bounds.maxX);
    expect(calm.isFlick).toBe(false);

    // Brisk leftward flick from right side crosses midline -> snaps left with flick flag
    expect(projectMomentum(-700)).toBeLessThan(-300);
    const flick = computeSnapTarget({ x: 260, y: 400 }, { vx: -700, vy: -500 }, bounds);
    expect(flick.side).toBe('left');
    expect(flick.x).toBe(bounds.minX);
    expect(flick.y).toBeLessThan(400);
    expect(flick.y).toBeGreaterThanOrEqual(bounds.minY);
    expect(flick.isFlick).toBe(true);
  });

  it('computes release velocity from trailing window and zeroes stale paused gestures', () => {
    const active = computeVelocity(
      [
        { x: 300, y: 500, t: 100 },
        { x: 220, y: 460, t: 180 },
      ],
      195,
    );
    expect(active.vx).toBeCloseTo(-1000, 0);
    expect(active.vy).toBeCloseTo(-500, 0);

    // Paused > 120ms before lifting finger -> zero velocity
    const paused = computeVelocity(
      [
        { x: 300, y: 500, t: 100 },
        { x: 220, y: 460, t: 180 },
      ],
      400,
    );
    expect(paused).toEqual({ vx: 0, vy: 0 });
  });

  it('validates and persists stored FAB position safely', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    expect(readStoredFabPosition(storage)).toEqual({ side: 'right', yRatio: 1 });

    writeStoredFabPosition({ side: 'left', yRatio: 0.35 }, storage);
    expect(readStoredFabPosition(storage)).toEqual({ side: 'left', yRatio: 0.35 });

    // Corrupt payloads safely fall back to bottom-right
    store.set(FAB_STORAGE_KEY, '{not-json');
    expect(readStoredFabPosition(storage)).toEqual({ side: 'right', yRatio: 1 });

    store.set(FAB_STORAGE_KEY, JSON.stringify({ side: 'center', yRatio: 0.5 }));
    expect(readStoredFabPosition(storage)).toEqual({ side: 'right', yRatio: 1 });
  });

  it('computes adaptive drawer placement for mobile sheet, top/bottom desktop flip, and mid-height beside mode', () => {
    const mobileVp: ViewportMetrics = {
      width: 390,
      height: 844,
      safeTop: 0,
      safeRight: 0,
      safeBottom: 0,
      safeLeft: 0,
    };
    const mobileTopLeft = computeDrawerPlacement({ side: 'left', x: 16, y: 96 }, mobileVp);
    expect(mobileTopLeft.isMobileSheet).toBe(true);
    expect(mobileTopLeft.zIndex).toBe(45);
    expect(mobileTopLeft.transformOrigin).toBe('top left');
    expect(mobileTopLeft.positionStyle.left).toBe(12);
    expect(mobileTopLeft.positionStyle.right).toBe(12);

    const desktopVp: ViewportMetrics = {
      width: 1280,
      height: 800,
      safeTop: 0,
      safeRight: 0,
      safeBottom: 0,
      safeLeft: 0,
    };
    // Bottom-left desktop -> opens above FAB aligned at left: 280 (clear of sidebar)
    const desktopBottomLeft = computeDrawerPlacement({ side: 'left', x: 280, y: 720 }, desktopVp);
    expect(desktopBottomLeft.isMobileSheet).toBe(false);
    expect(desktopBottomLeft.transformOrigin).toBe('bottom left');
    expect(desktopBottomLeft.positionStyle.left).toBe(280);
    expect(desktopBottomLeft.positionStyle.bottom).toBeGreaterThan(80);

    // Top-left desktop -> flips below FAB
    const desktopTopLeft = computeDrawerPlacement({ side: 'left', x: 280, y: 80 }, desktopVp);
    expect(desktopTopLeft.transformOrigin).toBe('top left');
    expect(desktopTopLeft.positionStyle.top).toBe(80 + FAB_SIZE + 12);
    expect(desktopTopLeft.positionStyle.left).toBe(280);

    // Mid-height on short desktop (680px tall) -> opens horizontally beside FAB
    const shortDesktop: ViewportMetrics = { ...desktopVp, height: 680 };
    const beside = computeDrawerPlacement({ side: 'left', x: 280, y: 310 }, shortDesktop);
    expect(beside.transformOrigin).toBe('center left');
    expect(beside.positionStyle.left).toBe(280 + FAB_SIZE + 12);
  });
});

describe('TraineeMessengerDrawer movable FAB interaction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockReducedMotion = false;
    mockMessengerState.isDrawerOpen = false;
    mockMessengerState.totalUnreadCount = 0;
    mockMessengerState.activeConversationId = null;
    mockMessengerState.setIsDrawerOpen.mockImplementation((open: boolean) => {
      mockMessengerState.isDrawerOpen = open;
    });
    setViewportSize(390, 844);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('toggles drawer on a normal tap (< 10px movement)', () => {
    render(<TraineeMessengerDrawer />);
    const fab = screen.getByTestId('messenger-fab');

    dispatchPointer(fab, 'pointerdown', { clientX: 340, clientY: 730, pointerId: 1 });
    dispatchPointer(fab, 'pointermove', { clientX: 344, clientY: 733, pointerId: 1 });
    dispatchPointer(fab, 'pointerup', { clientX: 344, clientY: 733, pointerId: 1 });
    fireEvent.click(fab);

    expect(mockMessengerState.setIsDrawerOpen).toHaveBeenCalledTimes(1);
    expect(mockMessengerState.setIsDrawerOpen).toHaveBeenCalledWith(true);
    expect(fab).toHaveAttribute('data-dock-side', 'right');
  });

  it('drags past 10px, snaps to opposite edge, persists to localStorage, and suppresses trailing click', () => {
    mockReducedMotion = true;
    render(<TraineeMessengerDrawer />);
    const fab = screen.getByTestId('messenger-fab');

    expect(fab).toHaveAttribute('data-dock-side', 'right');

    // Drag from default bottom-right (318, 708) over to upper-left
    dispatchPointer(fab, 'pointerdown', { clientX: 346, clientY: 736, pointerId: 2 });
    dispatchPointer(fab, 'pointermove', { clientX: 60, clientY: 220, pointerId: 2 });
    expect(fab).toHaveAttribute('data-dragging', 'true');

    dispatchPointer(fab, 'pointerup', { clientX: 60, clientY: 220, pointerId: 2 });
    // Trailing synthetic browser click after drag release must NOT toggle drawer
    fireEvent.click(fab);

    expect(fab).toHaveAttribute('data-dragging', 'false');
    expect(fab).toHaveAttribute('data-dock-side', 'left');
    expect(mockMessengerState.setIsDrawerOpen).not.toHaveBeenCalled();

    const saved = readStoredFabPosition();
    expect(saved.side).toBe('left');
    expect(saved.yRatio).toBeLessThan(0.5);

    // Next genuine tap works immediately
    fireEvent.click(fab);
    expect(mockMessengerState.setIsDrawerOpen).toHaveBeenCalledWith(true);
  });

  it('restores persisted left-edge position on mount and anchors the open drawer to left', () => {
    setViewportSize(1280, 800);
    writeStoredFabPosition({ side: 'left', yRatio: 0.9 });
    mockMessengerState.isDrawerOpen = true;

    render(<TraineeMessengerDrawer />);

    const fab = screen.getByTestId('messenger-fab');
    const drawer = screen.getByTestId('messenger-drawer');

    expect(fab).toHaveAttribute('data-dock-side', 'left');
    expect(drawer.style.transformOrigin).toBe('bottom left');
    expect(drawer.style.left).toBe('280px');
  });

  it('re-clamps cleanly on viewport resize from desktop to mobile', () => {
    setViewportSize(1280, 800);
    writeStoredFabPosition({ side: 'left', yRatio: 0 });
    mockMessengerState.isDrawerOpen = true;

    render(<TraineeMessengerDrawer />);
    const drawerBefore = screen.getByTestId('messenger-drawer');
    expect(drawerBefore.style.left).toBe('280px');

    act(() => {
      setViewportSize(390, 844);
      window.dispatchEvent(new Event('resize'));
    });

    const drawerAfter = screen.getByTestId('messenger-drawer');
    expect(drawerAfter.style.left).toBe('12px');
    expect(drawerAfter.style.right).toBe('12px');
    expect(drawerAfter.style.transformOrigin).toBe('top left');
  });

  it('auto-dims after 3s idle even with unread messages and wakes on new unread count or interaction', () => {
    vi.useFakeTimers();
    mockMessengerState.totalUnreadCount = 7;

    const { rerender } = render(<TraineeMessengerDrawer />);
    const fab = screen.getByTestId('messenger-fab');

    // Starts bright
    expect(fab).toHaveAttribute('data-dimmed', 'false');

    // After 3000ms idle, dims even though 7 unread messages exist
    act(() => {
      vi.advanceTimersByTime(IDLE_DIM_DELAY_MS);
    });
    expect(fab).toHaveAttribute('data-dimmed', 'true');

    // Incoming unread message (7 -> 8) wakes FAB immediately
    mockMessengerState.totalUnreadCount = 8;
    rerender(<TraineeMessengerDrawer />);
    expect(fab).toHaveAttribute('data-dimmed', 'false');

    // Settles back to dimmed after another 3000ms
    act(() => {
      vi.advanceTimersByTime(IDLE_DIM_DELAY_MS);
    });
    expect(fab).toHaveAttribute('data-dimmed', 'true');

    // Touch pointerover must NOT stick hover bright
    dispatchPointer(fab, 'pointerover', { pointerType: 'touch' });
    expect(fab).toHaveAttribute('data-dimmed', 'true');

    // Fine-pointer mouse hover wakes and holds bright until pointer leaves
    dispatchPointer(fab, 'pointerover', { pointerType: 'mouse' });
    expect(fab).toHaveAttribute('data-dimmed', 'false');

    act(() => {
      vi.advanceTimersByTime(IDLE_DIM_DELAY_MS + 500);
    });
    expect(fab).toHaveAttribute('data-dimmed', 'false');

    dispatchPointer(fab, 'pointerout', { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(IDLE_DIM_DELAY_MS);
    });
    expect(fab).toHaveAttribute('data-dimmed', 'true');

    // Keyboard focus wakes and blur re-arms idle dim
    fireEvent.focus(fab);
    expect(fab).toHaveAttribute('data-dimmed', 'false');
    fireEvent.blur(fab);
    act(() => {
      vi.advanceTimersByTime(IDLE_DIM_DELAY_MS);
    });
    expect(fab).toHaveAttribute('data-dimmed', 'true');

    // Opening drawer wakes and keeps FAB bright
    mockMessengerState.isDrawerOpen = true;
    rerender(<TraineeMessengerDrawer />);
    expect(fab).toHaveAttribute('data-dimmed', 'false');
  });
});
