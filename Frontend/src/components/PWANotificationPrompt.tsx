import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Bell, Share, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';
import { Button } from './ui/button';
import { canInstallPWA, isIOS, isStandalone } from '../utils/pwa';
import {
  isPushNotificationSupported,
  requestNotificationPermission,
  subscribeToPushNotifications,
} from '../utils/pushSubscription';

const PUSH_DISMISS_KEY = 'bmdc-push-prompt-dismissed';
const IOS_TIP_DISMISS_KEY = 'bmdc-ios-push-tip-dismissed';
const PUSH_DISMISS_DAYS = 7;
const IOS_TIP_DISMISS_DAYS = 14;
const PUBLIC_PATHS = new Set(['/', '/login', '/register', '/offline', '/share', '/404']);

function isDismissedRecently(storageKey: string, days: number): boolean {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return false;
    const elapsedDays = (Date.now() - Number(raw)) / (1000 * 60 * 60 * 24);
    return Number.isFinite(elapsedDays) && elapsedDays < days;
  } catch {
    return false;
  }
}

export default function PWANotificationPrompt() {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const [iosTipMode, setIosTipMode] = useState(false);
  const [enabling, setEnabling] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || !user || PUBLIC_PATHS.has(location.pathname)) {
      setVisible(false);
      return;
    }

    const standalone = isStandalone();
    const iosBrowser = isIOS() && !standalone;

    if (iosBrowser) {
      if (isDismissedRecently(IOS_TIP_DISMISS_KEY, IOS_TIP_DISMISS_DAYS)) {
        setVisible(false);
        return;
      }
      const timer = setTimeout(() => {
        setIosTipMode(true);
        setVisible(true);
      }, 2500);
      return () => clearTimeout(timer);
    }

    if (!isPushNotificationSupported() || Notification.permission !== 'default') {
      setVisible(false);
      return;
    }

    if (isDismissedRecently(PUSH_DISMISS_KEY, PUSH_DISMISS_DAYS)) {
      setVisible(false);
      return;
    }

    // Avoid colliding with PWAInstallPrompt when install banner is active in browser mode
    const installDismissed = (() => {
      try {
        return Boolean(localStorage.getItem('pwa-install-dismissed'));
      } catch {
        return false;
      }
    })();

    if (!standalone && canInstallPWA() && !installDismissed) {
      setVisible(false);
      return;
    }

    const delayMs = standalone ? 1200 : 3500;
    const timer = setTimeout(() => {
      setIosTipMode(false);
      setVisible(true);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [isAuthenticated, user, location.pathname]);

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(
        iosTipMode ? IOS_TIP_DISMISS_KEY : PUSH_DISMISS_KEY,
        Date.now().toString()
      );
    } catch {
      // Ignore storage errors
    }
  };

  const handleEnable = async () => {
    if (enabling) return;
    setEnabling(true);
    try {
      const granted = await requestNotificationPermission();
      if (!granted) {
        toast.info('Notifications not enabled', {
          description: 'You can turn them on anytime under Settings → PWA.',
        });
        setVisible(false);
        return;
      }

      const subId = await subscribeToPushNotifications();
      setVisible(false);
      if (subId) {
        toast.success('Notifications enabled', {
          description: 'You will now receive real-time alerts even when the app is closed.',
        });
      } else {
        toast.success('Permission granted', {
          description: 'Your device subscription will finish syncing automatically.',
        });
      }
    } finally {
      setEnabling(false);
    }
  };

  if (!visible || !user) {
    return null;
  }

  const isTrainee = user.role === 'trainee';
  const description = iosTipMode
    ? 'Tap Share → Add to Home Screen, then open the installed app to receive background push alerts.'
    : isTrainee
      ? 'Get instant alerts for attendance reminders, new messages, announcements, and application updates.'
      : 'Get instant alerts for pending reviews, new trainee registrations, messages, and announcements.';

  return (
    <div
      role="region"
      aria-label="Enable push notifications"
      className="fixed bottom-4 left-4 right-4 z-40 md:left-auto md:right-4 md:max-w-sm motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4 duration-200"
    >
      <div className="rounded-2xl border border-border bg-card p-4 shadow-lg">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            {iosTipMode ? <Share className="size-5" aria-hidden="true" /> : <Bell className="size-5" aria-hidden="true" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-semibold leading-snug text-foreground">
                {iosTipMode ? 'Install App for iOS Alerts' : 'Turn On Push Alerts'}
              </p>
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Dismiss notification prompt"
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X className="size-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {description}
            </p>
            <div className="mt-3 flex items-center gap-2">
              {!iosTipMode && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleEnable}
                  disabled={enabling}
                  className="py-2 px-3.5 text-xs font-medium active:scale-[0.97]"
                >
                  {enabling ? 'Enabling...' : 'Enable Notifications'}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={handleDismiss}
                className="py-2 px-3.5 text-xs text-muted-foreground"
              >
                {iosTipMode ? 'Got it' : 'Not now'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
