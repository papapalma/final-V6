import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { format, isToday } from 'date-fns';
import { useAuth } from '../../contexts/AuthContext';
import { useMessenger } from '../../contexts/MessengerContext';
import { messengerApi, Conversation, MessageAttachment } from '../../services/messengerService';
import {
  getLatestSeenOutgoingReceipt,
  getMessageSeenReaders,
} from '../../utils/messengerSeen';
import { MessageBubble } from './MessageBubble';
import { MessageInput } from './MessageInput';
import { getFileUrl } from '../../services/api';
import { Users, ArrowLeft, ArrowDown, MessageSquare, CheckCheck, X } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { toast } from 'sonner';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

interface ChatThreadProps {
  conversationId: string;
  onBack?: () => void;
  showBackButton?: boolean;
}

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];
const STICKY_BOTTOM_THRESHOLD_PX = 120;

function formatSeenTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return isToday(d) ? format(d, 'h:mm a') : format(d, 'MMM d, h:mm a');
  } catch {
    return '';
  }
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  conversationId,
  onBack,
  showBackButton = false,
}) => {
  const { user } = useAuth();
  const {
    conversations,
    activeMessages,
    setActiveMessages,
    markConversationReadLocally,
    markConversationRead,
    readReceiptVersion,
    startDMWithUser,
    syncNonce,
    getCachedThread,
    setCachedThread,
    sendMessage,
    retryMessage,
  } = useMessenger();

  const prefersReducedMotion = useReducedMotion();

  const [conversation, setConversation] = useState<Conversation | null>(
    () => getCachedThread?.(conversationId)?.conversation ?? null
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !getCachedThread?.(conversationId)
  );
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [showSeenByModal, setShowSeenByModal] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [unseenBelowCount, setUnseenBelowCount] = useState(0);

  const feedRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const loadedConversationIdRef = useRef<string | null>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const prevMsgCountRef = useRef<number>(0);
  const lastMarkedIncomingIdRef = useRef<string | null>(null);

  // Hydrate immediately from client cache (0ms), then revalidate silently from server
  useEffect(() => {
    let isMounted = true;
    const isConversationSwitch = loadedConversationIdRef.current !== conversationId;

    if (isConversationSwitch) {
      isNearBottomRef.current = true;
      setShowJumpToLatest(false);
      setUnseenBelowCount(0);
      prevMsgCountRef.current = 0;
      lastMarkedIncomingIdRef.current = null;
      setShowSeenByModal(false);

      const cached = getCachedThread?.(conversationId);
      if (cached) {
        setConversation(cached.conversation);
        setActiveMessages(cached.messages);
        setIsLoading(false);
      } else {
        setIsLoading(true);
      }
    }

    async function loadData() {
      try {
        const data = await messengerApi.getConversationMessages(conversationId);
        if (!isMounted) return;
        loadedConversationIdRef.current = conversationId;
        setConversation(data.conversation);
        const merged = setCachedThread
          ? setCachedThread(conversationId, data.conversation, data.messages)
          : data.messages;
        setActiveMessages(merged);
        markConversationReadLocally(conversationId);
      } catch (err: any) {
        console.error('Failed to load conversation messages', err);
        if (isMounted && isConversationSwitch && !getCachedThread?.(conversationId)) {
          toast.error(err?.message || 'Failed to load conversation');
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [
    conversationId,
    syncNonce,
    setActiveMessages,
    markConversationReadLocally,
    getCachedThread,
    setCachedThread,
  ]);

  // Merge latest live SSE read receipts from MessengerContext into thread participants
  const effectiveParticipants = useMemo(() => {
    const base = conversation?.participants || [];
    const liveConv = (conversations || []).find((c) => c.id === conversationId);
    const cachedConv = getCachedThread?.(conversationId)?.conversation;
    const liveSources = [
      ...(cachedConv?.participants || []),
      ...(liveConv?.participants || []),
    ];

    if (liveSources.length === 0) {
      return base.filter((p) => p.role !== 'super_admin');
    }

    const latestReadByUser = new Map<string, string>();
    for (const src of liveSources) {
      if (!src.lastReadAt) continue;
      const prev = latestReadByUser.get(src.id);
      if (!prev || new Date(src.lastReadAt).getTime() > new Date(prev).getTime()) {
        latestReadByUser.set(src.id, src.lastReadAt);
      }
    }

    const sourceList = base.length > 0 ? base : liveConv?.participants || [];
    return sourceList
      .filter((p) => p.role !== 'super_admin')
      .map((p) => {
        const liveReadAt = latestReadByUser.get(p.id);
        if (!liveReadAt) return p;
        const currMs = p.lastReadAt ? new Date(p.lastReadAt).getTime() : 0;
        const liveMs = new Date(liveReadAt).getTime();
        return liveMs > currMs ? { ...p, lastReadAt: liveReadAt } : p;
      });
  }, [conversation, conversations, conversationId, getCachedThread, readReceiptVersion]);

  const latestSeenReceipt = useMemo(
    () => getLatestSeenOutgoingReceipt(activeMessages, effectiveParticipants, user?.id),
    [activeMessages, effectiveParticipants, user?.id]
  );

  const markLatestIncomingIfVisible = () => {
    if (!markConversationRead || !user) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (!isNearBottomRef.current) return;

    const latestIncoming = [...activeMessages]
      .reverse()
      .find((m) => m.senderId !== user.id && !m.isDeleted);
    if (!latestIncoming || lastMarkedIncomingIdRef.current === latestIncoming.id) return;

    lastMarkedIncomingIdRef.current = latestIncoming.id;
    void markConversationRead(conversationId);
  };

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const effectiveBehavior: ScrollBehavior = prefersReducedMotion ? 'auto' : behavior;
    messagesEndRef.current?.scrollIntoView?.({ behavior: effectiveBehavior });
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
    setUnseenBelowCount(0);
    markLatestIncomingIfVisible();
  };

  // Track user scroll position so incoming messages never hijack reading history
  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= STICKY_BOTTOM_THRESHOLD_PX;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setShowJumpToLatest(false);
      setUnseenBelowCount(0);
      markLatestIncomingIfVisible();
    } else {
      setShowJumpToLatest(true);
    }
  };

  // Smart sticky-bottom auto-scroll + live Seen acknowledgement on incoming messages
  useEffect(() => {
    const prevCount = prevMsgCountRef.current;
    const currentCount = activeMessages.length;
    prevMsgCountRef.current = currentCount;

    if (currentCount === 0) return;

    // Initial load for this thread: jump directly to latest without slow scroll
    if (prevCount === 0) {
      messagesEndRef.current?.scrollIntoView?.({ behavior: 'auto' });
      const latestIncoming = [...activeMessages]
        .reverse()
        .find((m) => m.senderId !== user?.id && !m.isDeleted);
      if (latestIncoming) {
        lastMarkedIncomingIdRef.current = latestIncoming.id;
      }
      return;
    }

    if (currentCount > prevCount) {
      const latest = activeMessages[currentCount - 1];
      const isOwnMessage = latest?.senderId === user?.id;

      if (isOwnMessage || isNearBottomRef.current) {
        scrollToBottom('smooth');
      } else {
        setShowJumpToLatest(true);
        setUnseenBelowCount((c) => c + (currentCount - prevCount));
      }

      if (!isOwnMessage && isNearBottomRef.current) {
        markLatestIncomingIfVisible();
      }
    }
  }, [activeMessages, user?.id]);

  // Acknowledge unread messages if user switches back to this tab while viewing the bottom
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        markLatestIncomingIfVisible();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  });

  const canDirectMessageRole = (targetRole?: string): boolean => {
    if (!user) return false;
    if (user.role === 'super_admin' || targetRole === 'super_admin') {
      return false;
    }
    if (user.role === 'trainee' && targetRole === 'trainee') {
      return false;
    }
    return true;
  };

  const handleSendMessage = (content: string, attachment?: MessageAttachment) => {
    if (!user) return;
    if (sendMessage) {
      void sendMessage(conversationId, content, attachment);
      return;
    }
    // Fallback for isolated test harnesses mocking useMessenger without sendMessage
    void messengerApi.sendMessage(conversationId, content, attachment);
  };

  const handleRetryMessage = (clientKey: string) => {
    if (retryMessage) {
      void retryMessage(conversationId, clientKey);
    }
  };

  const handleUnsend = async (messageId: string) => {
    try {
      await messengerApi.unsendMessage(conversationId, messageId);
      setActiveMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, isDeleted: true, content: 'This message was unsent', attachmentUrl: null }
            : m
        )
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to unsend message');
    }
  };

  const handleDirectMessageMember = async (targetUserId: string) => {
    setShowMembersModal(false);
    await startDMWithUser(targetUserId);
  };

  const isProgramGC = conversation?.type === 'program_group';
  const otherUser = conversation?.otherUser;
  const otherParticipantsCount = useMemo(
    () => effectiveParticipants.filter((p) => p.id !== user?.id).length,
    [effectiveParticipants, user?.id]
  );
  const groupedMembers = useMemo(() => {
    const sorted = [...effectiveParticipants].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '')
    );
    return {
      staff: sorted.filter((p) => p.role !== 'trainee'),
      trainees: sorted.filter((p) => p.role === 'trainee'),
    };
  }, [effectiveParticipants]);

  return (
    <div className="flex h-full flex-col bg-background">
      {/* Header (56px harmonic height, 24px desktop horizontal padding) */}
      <div className="z-10 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          {showBackButton && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onBack}
              aria-label="Back to conversations"
              title="Back"
              className="size-8 rounded-full text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
            </Button>
          )}

          {/* Avatar */}
          {isProgramGC ? (
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-xs">
              <Users className="size-4" />
            </div>
          ) : (
            <Avatar className="size-8 shrink-0 border border-border shadow-xs">
              <AvatarImage src={otherUser?.avatar ? getFileUrl(otherUser.avatar) : undefined} />
              <AvatarFallback className="bg-gradient-to-tr from-emerald-600 to-teal-600 text-xs font-medium text-white">
                {otherUser?.name?.slice(0, 2).toUpperCase() || 'DM'}
              </AvatarFallback>
            </Avatar>
          )}

          {/* Title and metadata */}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-sm font-semibold text-foreground">
                {conversation?.title || 'Loading chat...'}
              </h2>
              {isProgramGC && (
                <Badge variant="outline" className="h-4 border-primary/30 px-1.5 py-0 text-[10px] text-primary">
                  Program GC
                </Badge>
              )}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {isProgramGC
                ? `${conversation?.participants?.length || 0} participants (Trainees & Instructors)`
                : otherUser?.role ? otherUser.role.replace(/_/g, ' ') : 'Direct Message'}
            </p>
          </div>
        </div>

        {/* Action: Program GC Members list */}
        {isProgramGC && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowMembersModal(true)}
            className="h-8 rounded-full px-3 text-xs"
          >
            <Users className="size-3.5 text-primary" />
            Members
          </Button>
        )}
      </div>

      {/* Message Feed Container (relative wrapper for floating Jump-to-latest pill) */}
      <div className="relative flex-1 overflow-hidden">
        <div
          ref={feedRef}
          onScroll={handleFeedScroll}
          className="flex h-full flex-col gap-1 overflow-y-auto px-4 pt-6 pb-4 sm:px-6 overscroll-contain"
        >
          {isLoading && activeMessages.length === 0 ? (
            /* Lightweight chat-bubble shimmer skeleton on cold cache miss */
            <div className="flex flex-col gap-3 py-2" aria-label="Loading messages">
              <div className="flex justify-start">
                <div className="messenger-shimmer h-11 w-48 rounded-2xl rounded-bl-xs bg-muted" />
              </div>
              <div className="flex justify-end">
                <div className="messenger-shimmer h-10 w-56 rounded-2xl rounded-br-xs bg-primary/15" />
              </div>
              <div className="flex justify-start">
                <div className="messenger-shimmer h-14 w-64 rounded-2xl rounded-bl-xs bg-muted" />
              </div>
              <div className="flex justify-end">
                <div className="messenger-shimmer h-10 w-40 rounded-2xl rounded-br-xs bg-primary/15" />
              </div>
            </div>
          ) : activeMessages.length === 0 ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
              className="flex h-full flex-col items-center justify-center p-6 text-center text-muted-foreground"
            >
              <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <MessageSquare className="size-6" />
              </div>
              <p className="text-sm font-semibold text-foreground">
                No messages yet
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed">
                {isProgramGC
                  ? 'Welcome to the Program Group Chat! Send a message to communicate with instructors and classmates.'
                  : 'Send a private message to start this 1-on-1 direct conversation.'}
              </p>
            </motion.div>
          ) : (
            <motion.div
              key={conversationId}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
              className="flex flex-col gap-1"
            >
              {activeMessages.map((msg, index) => {
                const isCurr = msg.senderId === user?.id;
                const prevMsg = activeMessages[index - 1];
                const showAvatar = isProgramGC && (!prevMsg || prevMsg.senderId !== msg.senderId);
                const allowStartDM = !isCurr && canDirectMessageRole(msg.senderRole);
                const msgReaders = isCurr
                  ? getMessageSeenReaders(msg, effectiveParticipants, user?.id)
                  : [];
                const isAnchorSeenMessage = latestSeenReceipt?.messageId === msg.id;

                return (
                  <React.Fragment key={msg.clientKey || msg.id}>
                    <MessageBubble
                      message={msg}
                      isCurrentUser={isCurr}
                      onUnsend={handleUnsend}
                      onStartDM={allowStartDM ? handleDirectMessageMember : undefined}
                      onRetry={handleRetryMessage}
                      showAvatar={showAvatar}
                      isSeen={msgReaders.length > 0}
                    />
                    {isAnchorSeenMessage && latestSeenReceipt && (
                      <motion.div
                        key={`seen-${msg.id}-${latestSeenReceipt.readers.length}`}
                        initial={
                          prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94 }
                        }
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{
                          duration: prefersReducedMotion ? 0.14 : 0.16,
                          ease: EASE_OUT,
                        }}
                        style={{ transformOrigin: 'right center' }}
                        className="-mt-1 mb-2 flex justify-end px-1"
                      >
                        {isProgramGC ? (
                          <button
                            type="button"
                            onClick={() => setShowSeenByModal(true)}
                            aria-label={`Seen by ${latestSeenReceipt.readers.length} ${
                              latestSeenReceipt.readers.length === 1 ? 'person' : 'people'
                            }`}
                            className="messenger-press-row inline-flex min-h-7 items-center gap-1.5 rounded-full border border-border/70 bg-card/85 px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-2xs backdrop-blur-xs hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span className="flex -space-x-1.5">
                              {latestSeenReceipt.readers.slice(0, 3).map((reader) => (
                                <Avatar
                                  key={reader.id}
                                  className="size-4 border border-card ring-1 ring-border/50"
                                >
                                  <AvatarImage
                                    src={reader.avatar ? getFileUrl(reader.avatar) : undefined}
                                  />
                                  <AvatarFallback className="bg-primary/15 text-[8px] font-bold text-primary">
                                    {(reader.name || 'U').slice(0, 1).toUpperCase()}
                                  </AvatarFallback>
                                </Avatar>
                              ))}
                            </span>
                            <span>
                              {latestSeenReceipt.readers.length === 1
                                ? `Seen by ${latestSeenReceipt.readers[0].name.split(' ')[0]}`
                                : `Seen by ${latestSeenReceipt.readers.length}`}
                            </span>
                          </button>
                        ) : (
                          <span
                            title={`Seen by ${latestSeenReceipt.readers[0].name} at ${formatSeenTime(
                              latestSeenReceipt.readers[0].readAt
                            )}`}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground select-none tabular-nums"
                          >
                            <CheckCheck className="size-3.5 text-primary" aria-hidden="true" />
                            <span>
                              Seen
                              {formatSeenTime(latestSeenReceipt.readers[0].readAt)
                                ? ` · ${formatSeenTime(latestSeenReceipt.readers[0].readAt)}`
                                : ''}
                            </span>
                          </span>
                        )}
                      </motion.div>
                    )}
                  </React.Fragment>
                );
              })}
            </motion.div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Floating Jump-to-Latest / New Messages Pill */}
        <AnimatePresence>
          {showJumpToLatest && (
            <motion.button
              type="button"
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              transition={{ duration: prefersReducedMotion ? 0.14 : 0.16, ease: EASE_OUT }}
              onClick={() => scrollToBottom('smooth')}
              className="messenger-press-row absolute bottom-3 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-card/95 px-3.5 py-1.5 text-xs font-semibold text-foreground shadow-md backdrop-blur-md hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>
                {unseenBelowCount > 0
                  ? `${unseenBelowCount} new ${unseenBelowCount === 1 ? 'message' : 'messages'}`
                  : 'Jump to latest'}
              </span>
              <ArrowDown className="size-3.5 text-primary" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Message Input Toolbar */}
      <MessageInput
        conversationId={conversationId}
        onSendMessage={handleSendMessage}
        disabled={isLoading && activeMessages.length === 0}
      />

      {/* Apple-crafted Seen By Modal (Program GC read receipts) */}
      <Dialog open={showSeenByModal} onOpenChange={setShowSeenByModal}>
        <DialogContent
          hideCloseButton
          className="w-[92vw] gap-0 overflow-hidden p-0 sm:max-w-md"
        >
          <DialogHeader className="flex flex-row items-center justify-between gap-3 border-b border-border/80 bg-card/90 px-6 py-4 text-left backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <CheckCheck className="size-4" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base font-semibold leading-tight text-foreground">
                  Seen by
                </DialogTitle>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {latestSeenReceipt?.readers.length || 0} of {otherParticipantsCount}{' '}
                  {otherParticipantsCount === 1 ? 'participant' : 'participants'}
                </p>
              </div>
            </div>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close seen by list"
                className="size-11 shrink-0 rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9"
              >
                <X className="size-4" />
              </Button>
            </DialogClose>
          </DialogHeader>

          <div className="max-h-[58vh] space-y-1.5 overflow-y-auto px-4 py-3 overscroll-contain">
            {(latestSeenReceipt?.readers || []).map((reader) => {
              const isStaff = reader.role !== 'trainee';
              return (
                <div
                  key={reader.id}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/35 px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar className="size-9 shrink-0 border border-border">
                      <AvatarImage src={reader.avatar ? getFileUrl(reader.avatar) : undefined} />
                      <AvatarFallback
                        className={`text-xs font-bold text-white ${
                          isStaff ? 'bg-primary' : 'bg-emerald-600'
                        }`}
                      >
                        {(reader.name || 'U').slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-foreground">
                          {reader.name}
                        </span>
                        {isStaff && (
                          <Badge
                            variant="secondary"
                            className="h-4 px-1.5 py-0 text-[9px] font-medium"
                          >
                            {reader.role === 'local_admin' ? 'Admin' : 'Staff'}
                          </Badge>
                        )}
                      </div>
                      {reader.email && (
                        <p className="truncate text-xs text-muted-foreground">{reader.email}</p>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                    {formatSeenTime(reader.readAt)}
                  </span>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Apple-crafted Members Modal (Role-scoped DM triggers, grouped Staff vs Trainees) */}
      <Dialog open={showMembersModal} onOpenChange={setShowMembersModal}>
        <DialogContent
          hideCloseButton
          className="w-[92vw] gap-0 overflow-hidden p-0 sm:max-w-md"
        >
          <DialogHeader className="flex flex-row items-center justify-between gap-3 border-b border-border/80 bg-card/90 px-6 py-4 text-left backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Users className="size-4" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base font-semibold leading-tight text-foreground">
                  Program GC Participants
                </DialogTitle>
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {effectiveParticipants.length}{' '}
                  {effectiveParticipants.length === 1 ? 'member' : 'members'} in your organization
                </p>
              </div>
            </div>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close participants"
                className="size-11 shrink-0 rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9"
              >
                <X className="size-4" />
              </Button>
            </DialogClose>
          </DialogHeader>

          <div className="max-h-[60vh] overflow-y-auto px-4 py-3 overscroll-contain">
            {[
              { label: 'Staff & Administrators', items: groupedMembers.staff },
              { label: 'Trainees', items: groupedMembers.trainees },
            ]
              .filter((section) => section.items.length > 0)
              .map((section, sectionIdx) => (
                <div key={section.label}>
                  <h3
                    className={`px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground ${
                      sectionIdx === 0 ? 'mt-1 mb-2' : 'mt-5 mb-2'
                    }`}
                  >
                    {section.label} ({section.items.length})
                  </h3>
                  <div className="space-y-1.5">
                    {section.items.map((participant) => {
                      const isSelf = participant.id === user?.id;
                      const isStaff = participant.role !== 'trainee';
                      const allowMemberDM = !isSelf && canDirectMessageRole(participant.role);

                      return (
                        <div
                          key={participant.id}
                          className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/35 px-3.5 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <Avatar className="size-9 shrink-0 border border-border">
                              <AvatarImage
                                src={participant.avatar ? getFileUrl(participant.avatar) : undefined}
                              />
                              <AvatarFallback
                                className={`text-xs font-bold text-white ${
                                  isStaff ? 'bg-primary' : 'bg-emerald-600'
                                }`}
                              >
                                {(participant.name || 'U').slice(0, 2).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-sm font-semibold text-foreground">
                                  {participant.name} {isSelf && '(You)'}
                                </span>
                                {isStaff && (
                                  <Badge className="h-4 px-1.5 py-0 text-[9px] font-medium">
                                    {participant.role === 'local_admin' ? 'Admin' : 'Staff'}
                                  </Badge>
                                )}
                              </div>
                              <p className="truncate text-xs text-muted-foreground">
                                {participant.email}
                              </p>
                            </div>
                          </div>

                          {allowMemberDM && (
                            <Button
                              size="sm"
                              variant={isStaff ? 'default' : 'ghost'}
                              onClick={() => handleDirectMessageMember(participant.id)}
                              className="messenger-press-row h-9 shrink-0 rounded-xl px-3.5 py-2 text-xs"
                            >
                              <MessageSquare className="size-3.5" />
                              {isStaff ? 'Message Staff' : 'Message'}
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
