import type { Conversation, Message, UserSummary } from '../services/messengerService';

export interface SeenReader {
  id: string;
  name: string;
  role: string;
  email?: string;
  avatar?: string;
  readAt: string;
}

const MIN_VALID_TIMESTAMP_MS = Date.UTC(2000, 0, 1);
const AUTO_JOIN_READ_EPSILON_MS = 1500;

function parseValidTimeMs(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < MIN_VALID_TIMESTAMP_MS) return null;
  return ms;
}

/**
 * Determine whether `participant` has genuinely read a message sent at `messageCreatedAtMs`.
 * Avoids false "Seen" badges when a user auto-joins a Program GC after an older message was
 * sent (where DB default sets `last_read_at = joined_at` before they ever open the thread).
 */
export function hasParticipantSeenMessage(
  participant: Pick<UserSummary, 'id' | 'role' | 'joinedAt' | 'lastReadAt'>,
  messageCreatedAtMs: number
): boolean {
  if (participant.role === 'super_admin') return false;
  const lastReadMs = parseValidTimeMs(participant.lastReadAt);
  if (lastReadMs === null || lastReadMs < messageCreatedAtMs) {
    return false;
  }

  const joinedMs = parseValidTimeMs(participant.joinedAt);
  if (
    joinedMs !== null &&
    messageCreatedAtMs < joinedMs &&
    Math.abs(lastReadMs - joinedMs) <= AUTO_JOIN_READ_EPSILON_MS
  ) {
    return false;
  }

  return true;
}

/**
 * List all other participants who have read a specific outgoing persisted message,
 * sorted by most recent read timestamp first.
 */
export function getMessageSeenReaders(
  message: Pick<Message, 'senderId' | 'createdAt' | 'isDeleted' | 'status'>,
  participants: UserSummary[] | undefined,
  currentUserId?: string | null
): SeenReader[] {
  if (
    !currentUserId ||
    !participants ||
    participants.length === 0 ||
    message.senderId !== currentUserId ||
    message.isDeleted ||
    message.status === 'sending' ||
    message.status === 'failed'
  ) {
    return [];
  }

  const msgCreatedMs = parseValidTimeMs(message.createdAt);
  if (msgCreatedMs === null) return [];

  const readers: SeenReader[] = [];
  for (const participant of participants) {
    if (participant.id === currentUserId) continue;
    if (!hasParticipantSeenMessage(participant, msgCreatedMs)) continue;
    readers.push({
      id: participant.id,
      name: participant.name,
      role: participant.role,
      email: participant.email,
      avatar: participant.avatar,
      readAt: participant.lastReadAt!,
    });
  }

  return readers.sort(
    (a, b) => new Date(b.readAt).getTime() - new Date(a.readAt).getTime()
  );
}

/**
 * Find the most recent outgoing persisted message that has been seen by at least one
 * other participant (used to anchor iMessage/Messenger-style "Seen" / "Seen by N" footer).
 */
export function getLatestSeenOutgoingReceipt(
  messages: Message[],
  participants: UserSummary[] | undefined,
  currentUserId?: string | null
): { messageId: string; readers: SeenReader[] } | null {
  if (!currentUserId || !participants || participants.length === 0) return null;

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.senderId !== currentUserId) continue;
    if (msg.isDeleted || msg.status === 'sending' || msg.status === 'failed') continue;
    const readers = getMessageSeenReaders(msg, participants, currentUserId);
    if (readers.length > 0) {
      return { messageId: msg.id, readers };
    }
  }

  return null;
}

/**
 * Check if the current user's latest message in a conversation list item has been seen
 * by at least one other participant.
 */
export function isLatestConversationMessageSeen(
  conversation: Pick<Conversation, 'latestMessage' | 'participants' | 'otherUser'>,
  currentUserId?: string | null
): boolean {
  if (!currentUserId || !conversation.latestMessage) return false;
  if (conversation.latestMessage.senderId !== currentUserId) return false;

  const createdMs = parseValidTimeMs(conversation.latestMessage.createdAt);
  if (createdMs === null) return false;

  const pool =
    conversation.participants && conversation.participants.length > 0
      ? conversation.participants
      : conversation.otherUser
      ? [conversation.otherUser]
      : [];

  return pool.some(
    (p) => p.id !== currentUserId && hasParticipantSeenMessage(p, createdMs)
  );
}
