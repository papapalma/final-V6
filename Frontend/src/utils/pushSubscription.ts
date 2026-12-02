/**
 * Web Push Subscription Management
 *
 * Handles subscribing to and managing push notifications on the frontend.
 * Coordinates with the service worker and backend API.
 */

import logger from './logger';
import api from '../services/api';

// ============================================================================
// Types
// ============================================================================

export interface PushSubscriptionData {
  id: string;
  endpoint: string;
  deviceIdentifier?: string;
  isActive: boolean;
  lastUsedAt?: string;
  createdAt: string;
}

// ============================================================================
// Initialization
// ============================================================================

export interface PushSubscriptionState {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  requiresIosInstall: boolean;
}

export interface PushDiagnostics {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  swActive: boolean;
  browserSubscribed: boolean;
  serverSubscriptionCount: number;
  currentEndpointRegistered: boolean;
  isStandalone: boolean;
  isIOS: boolean;
}

export interface TestPushResult {
  sent: number;
  failed: number;
  removed: number;
  activeSubscriptions: number;
  vapidConfigured: boolean;
  errors: string[];
}

function keysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

let syncInFlight: Promise<void> | null = null;

function isIosNonStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
  if (!ios) return false;
  const standalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (navigator as any).standalone === true;
  return !standalone;
}

/**
 * Safely retrieve an active ServiceWorkerRegistration without hanging forever
 * on `navigator.serviceWorker.ready` when no SW is registered (e.g., Vite dev mode).
 */
async function getActiveServiceWorkerRegistration(
  timeoutMs = 2000
): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  try {
    if (typeof navigator.serviceWorker.getRegistration === 'function') {
      const existing = await navigator.serviceWorker.getRegistration();
      if (!existing) {
        return null;
      }
      if (existing.active) {
        return existing;
      }
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race<ServiceWorkerRegistration | null>([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/**
 * Check if the browser supports push notifications
 */
export function isPushNotificationSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/**
 * Return the current device's push notification capability and subscription state.
 */
export async function getPushSubscriptionState(): Promise<PushSubscriptionState> {
  const requiresIosInstall = isIosNonStandalone();
  const supported = isPushNotificationSupported();
  if (!supported) {
    return {
      supported: false,
      permission: 'unsupported',
      subscribed: false,
      requiresIosInstall,
    };
  }

  const permission = Notification.permission;
  const subscribed = permission === 'granted' ? await hasActivePushSubscription() : false;
  return {
    supported: true,
    permission,
    subscribed,
    requiresIosInstall,
  };
}

/**
 * Initialize push notifications for the app
 * Call this once during app initialization
 */
export async function initializePushNotifications(): Promise<boolean> {
  if (!isPushNotificationSupported()) {
    logger.warn('[PUSH] Push notifications not supported in this browser');
    return false;
  }

  try {
    // Request notification permission if not already granted
    if (Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        logger.info('[PUSH] User denied notification permission');
        return false;
      }
    }

    if (Notification.permission !== 'granted') {
      logger.info('[PUSH] Notifications not permitted');
      return false;
    }

    logger.info('[PUSH] Notifications initialized successfully');
    return true;
  } catch (error) {
    logger.error('[PUSH] Error initializing push notifications', { error });
    return false;
  }
}

// ============================================================================
// Subscription Management
// ============================================================================

/**
 * Subscribe a device to push notifications
 * Returns subscription ID on success
 */
export async function subscribeToPushNotifications(): Promise<string | null> {
  try {
    if (!isPushNotificationSupported()) {
      logger.warn('[PUSH] Push notifications not supported');
      return null;
    }

    // Request notification permission
    if (Notification.permission !== 'granted') {
      logger.warn('[PUSH] Notification permission not granted');
      return null;
    }

    // Get active service worker registration without hanging when none is registered
    const registration = await getActiveServiceWorkerRegistration(4000);
    if (!registration) {
      logger.warn('[PUSH] No active service worker registration available');
      return null;
    }

    // Fetch VAPID public key from backend via authenticated API client
    const vapidResponse = await api.get<{ vapidKey: string }>('/push-subscriptions/vapid');
    const vapidKey = vapidResponse.data?.vapidKey;

    if (!vapidKey) {
      logger.error('[PUSH] VAPID key not available from server');
      return null;
    }

    const expectedServerKey = urlBase64ToUint8Array(vapidKey);

    // Reuse existing browser push subscription ONLY if its VAPID applicationServerKey matches
    let pushSubscription = await registration.pushManager.getSubscription();
    if (pushSubscription?.options?.applicationServerKey) {
      const existingKeyBytes = new Uint8Array(pushSubscription.options.applicationServerKey);
      if (!keysEqual(existingKeyBytes, expectedServerKey)) {
        logger.info('[PUSH] Stale VAPID key detected on device — re-subscribing');
        await pushSubscription.unsubscribe().catch(() => {});
        pushSubscription = null;
      }
    }

    if (!pushSubscription) {
      pushSubscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedServerKey as unknown as BufferSource,
      });
    }

    // Extract subscription keys
    const subscription = pushSubscription.toJSON();
    if (!subscription.endpoint || !subscription.keys?.auth || !subscription.keys?.p256dh) {
      logger.error('[PUSH] Invalid push subscription object');
      return null;
    }

    // Register subscription with backend API (includes Bearer auth & tenant context)
    const registerResponse = await api.post<PushSubscriptionData>('/push-subscriptions', {
      endpoint: subscription.endpoint,
      keys: {
        auth: subscription.keys.auth,
        p256dh: subscription.keys.p256dh,
      },
      deviceIdentifier: getDeviceIdentifier(),
      userAgent: navigator.userAgent,
    });

    const id = registerResponse.data?.id;
    if (!id) {
      logger.error('[PUSH] Backend did not return subscription ID');
      return null;
    }

    logger.info('[PUSH] Device subscribed to push notifications', {
      subscriptionId: id,
      endpoint: subscription.endpoint.substring(0, 50) + '...',
    });

    return id;
  } catch (error: any) {
    logger.error('[PUSH] Error subscribing to push notifications', {
      error: error?.message,
      status: error?.status ?? error?.response?.status,
    });
    return null;
  }
}

/**
 * Unsubscribe a device from push notifications.
 * When `subscriptionId` is omitted, looks up and deletes the backend subscription
 * matching this device's current PushManager endpoint.
 */
export async function unsubscribeFromPushNotifications(subscriptionId?: string): Promise<boolean> {
  try {
    if (!isPushNotificationSupported()) {
      return false;
    }

    const registration = await getActiveServiceWorkerRegistration(1500);
    const pushSubscription = registration
      ? await registration.pushManager.getSubscription()
      : null;
    const currentEndpoint = pushSubscription?.endpoint || null;

    let targetId = subscriptionId;
    if (!targetId && currentEndpoint) {
      const serverSubs = await getUserPushSubscriptions();
      const matched = serverSubs.find((s) => s.endpoint === currentEndpoint);
      targetId = matched?.id;
    }

    if (pushSubscription) {
      await pushSubscription.unsubscribe();
      logger.debug('[PUSH] Unsubscribed from browser push manager');
    }

    if (targetId) {
      await api.delete(`/push-subscriptions/${targetId}`);
      logger.info('[PUSH] Unsubscribed from push notifications', { subscriptionId: targetId });
    }

    return Boolean(pushSubscription || targetId);
  } catch (error: any) {
    logger.error('[PUSH] Error unsubscribing from push notifications', {
      error: error?.message,
      subscriptionId,
    });
    return false;
  }
}

/**
 * Get all push subscriptions for the current user
 */
export async function getUserPushSubscriptions(): Promise<PushSubscriptionData[]> {
  try {
    const response = await api.get<PushSubscriptionData[]>('/push-subscriptions');
    return Array.isArray(response.data) ? response.data : [];
  } catch (error: any) {
    logger.error('[PUSH] Error fetching push subscriptions', {
      error: error?.message,
      status: error?.status ?? error?.response?.status,
    });
    return [];
  }
}

/**
 * Check if the current device has an active push subscription
 */
export async function hasActivePushSubscription(): Promise<boolean> {
  try {
    if (!isPushNotificationSupported()) {
      return false;
    }

    const registration = await getActiveServiceWorkerRegistration(1500);
    const pushSubscription = registration
      ? await registration.pushManager.getSubscription()
      : null;

    return pushSubscription !== null;
  } catch (error) {
    logger.error('[PUSH] Error checking push subscription', { error });
    return false;
  }
}

/**
 * Get the current device's push subscription endpoint
 */
export async function getCurrentDevicePushEndpoint(): Promise<string | null> {
  try {
    if (!isPushNotificationSupported()) {
      return null;
    }

    const registration = await getActiveServiceWorkerRegistration(1500);
    const pushSubscription = registration
      ? await registration.pushManager.getSubscription()
      : null;

    return pushSubscription?.endpoint || null;
  } catch (error) {
    logger.error('[PUSH] Error getting push endpoint', { error });
    return null;
  }
}

/**
 * Gather live push diagnostics for Settings → PWA troubleshooting on mobile & desktop.
 */
export async function getPushDiagnostics(): Promise<PushDiagnostics> {
  const ios =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !(window as any)?.MSStream;
  const standalone =
    typeof window !== 'undefined' &&
    Boolean(
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
        (navigator as any)?.standalone === true
    );
  const supported = isPushNotificationSupported();
  const permission: NotificationPermission | 'unsupported' = supported
    ? Notification.permission
    : 'unsupported';

  if (!supported) {
    return {
      supported: false,
      permission,
      swActive: false,
      browserSubscribed: false,
      serverSubscriptionCount: 0,
      currentEndpointRegistered: false,
      isStandalone: standalone,
      isIOS: ios,
    };
  }

  const [registration, serverSubs] = await Promise.all([
    getActiveServiceWorkerRegistration(1500),
    getUserPushSubscriptions(),
  ]);

  const activeServerSubs = serverSubs.filter((s) => s.isActive);
  const browserSub = registration
    ? await registration.pushManager.getSubscription().catch(() => null)
    : null;
  const currentEndpoint = browserSub?.endpoint || null;

  return {
    supported: true,
    permission,
    swActive: Boolean(registration?.active),
    browserSubscribed: Boolean(browserSub),
    serverSubscriptionCount: activeServerSubs.length,
    currentEndpointRegistered: Boolean(
      currentEndpoint && activeServerSubs.some((s) => s.endpoint === currentEndpoint)
    ),
    isStandalone: standalone,
    isIOS: ios,
  };
}

/**
 * Ask the backend to dispatch a real Web Push test notification to this user's devices.
 */
export async function sendTestPushNotification(): Promise<TestPushResult> {
  const response = await api.post<TestPushResult>('/push-subscriptions/test', {});
  return (
    response.data ?? {
      sent: 0,
      failed: 0,
      removed: 0,
      activeSubscriptions: 0,
      vapidConfigured: false,
      errors: ['Unexpected empty response from server'],
    }
  );
}

/**
 * Sync push subscriptions - ensure THIS device's endpoint is registered if
 * permission is granted, otherwise clean up if denied. Deduplicated in-flight.
 */
export async function syncPushSubscriptions(): Promise<void> {
  if (syncInFlight) {
    return syncInFlight;
  }

  syncInFlight = (async () => {
    try {
      if (!isPushNotificationSupported()) {
        return;
      }

      if (Notification.permission === 'granted') {
        const [currentEndpoint, serverSubs] = await Promise.all([
          getCurrentDevicePushEndpoint(),
          getUserPushSubscriptions(),
        ]);

        const hasThisDeviceOnServer = Boolean(
          currentEndpoint &&
            serverSubs.some((s) => s.isActive && s.endpoint === currentEndpoint)
        );

        if (!currentEndpoint || !hasThisDeviceOnServer) {
          logger.info('[PUSH] Syncing: registering current device push subscription with backend');
          await subscribeToPushNotifications();
        }
      } else if (Notification.permission === 'denied') {
        // Cleanup: unsubscribe if permission was revoked
        logger.info('[PUSH] Syncing: unsubscribing due to denied permission');
        const currentEndpoint = await getCurrentDevicePushEndpoint();
        const subscriptions = await getUserPushSubscriptions();
        const toRemove = currentEndpoint
          ? subscriptions.filter((s) => s.isActive && s.endpoint === currentEndpoint)
          : subscriptions.filter((s) => s.isActive);
        for (const sub of toRemove) {
          await unsubscribeFromPushNotifications(sub.id);
        }
      }
    } catch (error) {
      logger.error('[PUSH] Error syncing push subscriptions', { error });
    }
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

// ============================================================================
// Utilities
// ============================================================================

/**
 * Convert VAPID public key from base64url to Uint8Array
 * Required for PushManager.subscribe()
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }

  return outputArray;
}

/**
 * Generate a device identifier for distinguishing multiple devices per user
 */
export function getDeviceIdentifier(): string {
  const userAgent = navigator.userAgent;
  const platform = navigator.platform;
  const language = navigator.language;

  // Create a simple device identifier from browser properties
  const isMobile = /mobile|android|iphone|ipad/i.test(userAgent);
  const deviceType = isMobile ? 'mobile' : 'desktop';
  const browser = getBrowserName(userAgent);

  return `${browser}-${platform}-${deviceType}`;
}

/**
 * Extract browser name from user agent
 */
export function getBrowserName(userAgent: string): string {
  if (userAgent.includes('Edg') || userAgent.includes('Edge')) return 'edge';
  if (userAgent.includes('Chrome') && !userAgent.includes('Edge') && !userAgent.includes('Edg')) return 'chrome';
  if (userAgent.includes('Safari') && !userAgent.includes('Chrome')) return 'safari';
  if (userAgent.includes('Firefox')) return 'firefox';
  return 'unknown';
}

/**
 * Request notification permission from user
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) {
    logger.warn('[PUSH] Notifications not supported');
    return false;
  }

  if (Notification.permission === 'granted') {
    return true;
  }

  if (Notification.permission === 'denied') {
    logger.warn('[PUSH] User has previously denied notifications');
    return false;
  }

  try {
    const permission = await Notification.requestPermission();
    const granted = permission === 'granted';

    if (granted) {
      logger.info('[PUSH] User granted notification permission');
      // Auto-subscribe if permission granted
      await subscribeToPushNotifications();
    } else {
      logger.info('[PUSH] User denied notification permission');
    }

    return granted;
  } catch (error) {
    logger.error('[PUSH] Error requesting notification permission', { error });
    return false;
  }
}

/**
 * Show a deduplicated local browser notification (via SW or Notification API)
 * while the portal is open, without repeating the same tag twice.
 */
export async function showLocalAttendanceReminder(
  title: string,
  body: string,
  tag: string,
  url: string = '/trainee/attendance'
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  const dedupeKey = `bmdc-local-notif:${tag}`;
  try {
    if (window.localStorage.getItem(dedupeKey)) {
      return false;
    }
    window.localStorage.setItem(dedupeKey, new Date().toISOString());
  } catch {
    // Proceed even if storage is restricted
  }

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration?.showNotification) {
        await registration.showNotification(title, {
          body,
          icon: '/icons/bmdc-logo-192x192.png',
          badge: '/icons/bmdc-logo-72x72.png',
          tag,
          data: { url },
        });
        return true;
      }
    }

    const notif = new Notification(title, {
      body,
      icon: '/icons/bmdc-logo-192x192.png',
      tag,
    });
    notif.onclick = () => {
      window.focus();
      if (url && window.location.pathname !== url) {
        window.location.assign(url);
      }
    };
    return true;
  } catch (error) {
    logger.warn('[PUSH] Failed showing local attendance reminder', { error, tag });
    return false;
  }
}
