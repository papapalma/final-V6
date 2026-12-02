import React, { useCallback, useMemo } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useMessenger } from '../../contexts/MessengerContext';
import { ConversationList } from './ConversationList';
import { ChatThread } from './ChatThread';
import { NotificationBadge, formatBadgeAriaLabel } from '../ui/notification-badge';
import { IDLE_DIM_OPACITY, computeDrawerPlacement } from './fabPosition';
import { useDraggableFab } from './useDraggableFab';
import { MessageSquare, X } from 'lucide-react';

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

export const TraineeMessengerDrawer: React.FC = () => {
  const {
    isDrawerOpen,
    setIsDrawerOpen,
    totalUnreadCount,
    activeConversationId,
    setActiveConversationId,
  } = useMessenger();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const handleToggleDrawer = useCallback(() => {
    setIsDrawerOpen(!isDrawerOpen);
  }, [isDrawerOpen, setIsDrawerOpen]);

  const { x, y, docked, viewport, isDragging, isPressed, isHovered, isDimmed, handlers } =
    useDraggableFab({
      isDrawerOpen,
      totalUnreadCount,
      prefersReducedMotion,
      onToggleDrawer: handleToggleDrawer,
    });

  const drawerPlacement = useMemo(
    () => computeDrawerPlacement(docked, viewport),
    [docked, viewport],
  );

  const handleSelectConversation = (conversationId: string) => {
    setActiveConversationId(conversationId);
  };

  const handleBackToList = () => {
    setActiveConversationId(null);
  };

  const dockAriaLabel = formatBadgeAriaLabel(
    isDrawerOpen ? 'Close Messenger' : 'Open Messenger',
    totalUnreadCount,
    'unread message',
  );

  const fabScale = prefersReducedMotion
    ? 1
    : isDragging
      ? 1.06
      : isPressed
        ? 0.94
        : isHovered
          ? 1.04
          : 1;

  const fabOpacity = isDimmed ? IDLE_DIM_OPACITY : 1;

  return (
    <>
      {/* Movable Floating Messenger Dock Button (56px harmonic touch target) */}
      <motion.button
        type="button"
        data-testid="messenger-fab"
        data-dock-side={docked.side}
        data-dragging={isDragging ? 'true' : 'false'}
        data-dimmed={isDimmed ? 'true' : 'false'}
        initial={false}
        animate={{ scale: fabScale, opacity: fabOpacity }}
        transition={{
          scale: { duration: prefersReducedMotion ? 0 : 0.14, ease: EASE_OUT },
          opacity: {
            duration: prefersReducedMotion ? 0.15 : isDimmed ? 0.3 : 0.15,
            ease: EASE_OUT,
          },
        }}
        style={{
          x,
          y,
          willChange: isPressed || isDragging ? 'transform' : 'auto',
        }}
        {...handlers}
        className={`messenger-fab fixed top-0 left-0 z-40 flex size-14 touch-none select-none items-center justify-center overflow-visible rounded-full border border-white/20 bg-gradient-to-tr from-blue-600 to-indigo-600 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 no-print ${
          isDragging
            ? 'cursor-grabbing shadow-2xl shadow-blue-600/35'
            : 'cursor-grab shadow-lg shadow-blue-600/25'
        }`}
        title={dockAriaLabel}
        aria-label={dockAriaLabel}
        aria-expanded={isDrawerOpen}
      >
        <MessageSquare className="size-6 pointer-events-none" />

        {/* Live Unread Badge */}
        <NotificationBadge
          variant="count"
          count={totalUnreadCount}
          position="corner"
          ringClassName="ring-background"
        />
      </motion.button>

      {/* FAB-Anchored Floating Messenger Drawer */}
      <AnimatePresence>
        {isDrawerOpen && (
          <motion.div
            data-testid="messenger-drawer"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    x: drawerPlacement.enterX,
                    y: drawerPlacement.enterY,
                    scale: 0.94,
                  }
            }
            animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : {
                    opacity: 0,
                    x: drawerPlacement.enterX,
                    y: drawerPlacement.enterY,
                    scale: 0.94,
                  }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0.16, ease: 'easeOut' }
                : { type: 'spring', duration: 0.28, bounce: 0.08 }
            }
            style={{
              ...drawerPlacement.positionStyle,
              zIndex: drawerPlacement.zIndex,
              transformOrigin: drawerPlacement.transformOrigin,
            }}
            role="dialog"
            aria-label="Messenger drawer"
            className="fixed flex flex-col overflow-hidden rounded-2xl border border-border bg-card/95 shadow-2xl backdrop-blur-xl no-print"
          >
            {/* Drawer Header Bar (36px harmonic bar) */}
            <div className="flex h-9 w-full shrink-0 items-center justify-between border-b border-border bg-muted/60 px-3">
              <div className="size-6" />
              <div className="h-1 w-8 rounded-full bg-muted-foreground/30" />
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="flex size-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Close"
                aria-label="Close messenger"
              >
                <X className="size-3.5" />
              </button>
            </div>

            {/* Directional List <-> Thread Navigation */}
            <div className="relative flex-1 overflow-hidden">
              <AnimatePresence mode="popLayout" initial={false}>
                {activeConversationId ? (
                  <motion.div
                    key={`thread-${activeConversationId}`}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 24 }}
                    transition={{ duration: prefersReducedMotion ? 0.15 : 0.2, ease: EASE_OUT }}
                    className="absolute inset-0"
                  >
                    <ChatThread
                      conversationId={activeConversationId}
                      onBack={handleBackToList}
                      showBackButton={true}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="conversation-list"
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -16 }}
                    transition={{ duration: prefersReducedMotion ? 0.15 : 0.2, ease: EASE_OUT }}
                    className="absolute inset-0"
                  >
                    <ConversationList
                      onSelectConversation={handleSelectConversation}
                      selectedConversationId={activeConversationId}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
