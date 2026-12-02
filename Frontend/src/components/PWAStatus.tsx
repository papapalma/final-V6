import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Switch } from './ui/switch';
import { Label } from './ui/label';
import { BrandLogo } from './BrandLogo';
import {
  Download,
  Bell,
  BellOff,
  Wifi,
  WifiOff,
  Smartphone,
  Monitor,
  HardDrive,
  Trash2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Info,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  canInstallPWA,
  promptPWAInstall,
  subscribeInstallPrompt,
  isDesktop,
  isIOS,
  isStandalone,
  getInstallInstructions,
} from '../utils/pwa';
import {
  getPushDiagnostics,
  getPushSubscriptionState,
  isPushNotificationSupported,
  PushDiagnostics,
  requestNotificationPermission,
  sendTestPushNotification,
  subscribeToPushNotifications,
  unsubscribeFromPushNotifications,
} from '../utils/pushSubscription';

export default function PWAStatus() {
  const [isInstalled, setIsInstalled] = useState(isStandalone());
  const [canInstall, setCanInstall] = useState(canInstallPWA());
  const [showInstructions, setShowInstructions] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [isPushSubscribed, setIsPushSubscribed] = useState(false);
  const [togglingPush, setTogglingPush] = useState(false);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [resyncingPush, setResyncingPush] = useState(false);
  const [pushDiagnostics, setPushDiagnostics] = useState<PushDiagnostics | null>(null);
  const [storageEstimate, setStorageEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const [serviceWorkerStatus, setServiceWorkerStatus] = useState<'active' | 'installing' | 'waiting' | 'none'>('none');

  const instructions = getInstallInstructions();
  const desktopPlatform = isDesktop();
  const iosNeedsInstall = isIOS() && !isInstalled;

  useEffect(() => {
    // Check if installed
    setIsInstalled(isStandalone());

    const unsubscribe = subscribeInstallPrompt((available) => {
      setCanInstall(available);
      if (isStandalone()) {
        setIsInstalled(true);
      }
    });

    // Check service worker status
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then((registration) => {
        if (registration.active) {
          setServiceWorkerStatus('active');
        } else if (registration.installing) {
          setServiceWorkerStatus('installing');
        } else if (registration.waiting) {
          setServiceWorkerStatus('waiting');
        }
      });
    }

    // Get storage estimate
    if ('storage' in navigator && 'estimate' in navigator.storage) {
      navigator.storage.estimate().then((estimate) => {
        setStorageEstimate({
          usage: estimate.usage || 0,
          quota: estimate.quota || 0,
        });
      });
    }

    // Check actual browser + server push diagnostics
    const refreshPushInfo = async () => {
      const [state, diag] = await Promise.all([
        getPushSubscriptionState(),
        getPushDiagnostics(),
      ]);
      setNotificationPermission(state.permission);
      setIsPushSubscribed(state.subscribed);
      setPushDiagnostics(diag);
    };
    void refreshPushInfo();

    // Online/offline listeners
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      unsubscribe();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleNotificationToggle = async (checked: boolean) => {
    if (togglingPush) return;

    if (!isPushNotificationSupported()) {
      toast.info(
        iosNeedsInstall
          ? 'Install BMDC to your Home Screen first to enable iOS push notifications.'
          : 'Push notifications are not supported in this browser.'
      );
      return;
    }

    setTogglingPush(true);
    try {
      if (!checked) {
        const unsubscribed = await unsubscribeFromPushNotifications();
        setIsPushSubscribed(false);
        toast.info(
          unsubscribed
            ? 'Push notifications disabled on this device'
            : 'Notifications are already disabled on this device'
        );
        return;
      }

      if (Notification.permission === 'denied') {
        setNotificationPermission('denied');
        toast.error('Notifications are blocked. Enable them in your browser/app settings.');
        return;
      }

      const granted = await requestNotificationPermission();
      setNotificationPermission(Notification.permission);
      if (!granted) {
        setIsPushSubscribed(false);
        toast.error('Notifications blocked. Please enable in browser settings.');
        return;
      }

      const subId = await subscribeToPushNotifications();
      const active = Boolean(subId);
      setIsPushSubscribed(active);
      const diag = await getPushDiagnostics();
      setPushDiagnostics(diag);
      if (active) {
        toast.success('Push notifications enabled for this device!');
      } else {
        toast.warning('Permission granted, but device registration will retry automatically.');
      }
    } finally {
      setTogglingPush(false);
    }
  };

  const handleResyncPush = async () => {
    if (resyncingPush) return;
    setResyncingPush(true);
    try {
      const subId = await subscribeToPushNotifications();
      const diag = await getPushDiagnostics();
      setPushDiagnostics(diag);
      setIsPushSubscribed(diag.browserSubscribed);
      if (subId) {
        toast.success('Device push subscription synced with server');
      } else {
        toast.error('Could not register device. Verify Service Worker is active and online.');
      }
    } finally {
      setResyncingPush(false);
    }
  };

  const handleSendTestPush = async () => {
    if (sendingTestPush) return;
    setSendingTestPush(true);
    try {
      const result = await sendTestPushNotification();
      const diag = await getPushDiagnostics();
      setPushDiagnostics(diag);
      if (result.sent > 0) {
        toast.success(`Test notification sent to ${result.sent} device(s)`);
      } else if (!result.vapidConfigured) {
        toast.error('Server VAPID keys are not configured');
      } else if (result.activeSubscriptions === 0) {
        toast.warning('This device is not registered yet — tap Re-sync Device first');
      } else {
        toast.error(result.errors?.[0] || 'Push delivery failed');
      }
    } catch (error: any) {
      toast.error(error?.message || 'Failed to send test notification');
    } finally {
      setSendingTestPush(false);
    }
  };

  const handleClearCache = async () => {
    if (!('caches' in window)) {
      toast.error('Cache API not supported');
      return;
    }

    try {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map(name => caches.delete(name)));
      toast.success('Cache cleared successfully');
      
      // Update storage estimate
      if ('storage' in navigator && 'estimate' in navigator.storage) {
        const estimate = await navigator.storage.estimate();
        setStorageEstimate({
          usage: estimate.usage || 0,
          quota: estimate.quota || 0,
        });
      }
    } catch (error) {
      toast.error('Failed to clear cache');
    }
  };

  const handleUpdateServiceWorker = async () => {
    if (!('serviceWorker' in navigator)) {
      toast.error('Service Worker not supported');
      return;
    }

    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) {
        await registration.update();
        toast.success('Checking for updates...');
      }
    } catch (error) {
      toast.error('Failed to update');
    }
  };

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  };

  const getStoragePercentage = (): number => {
    if (!storageEstimate || storageEstimate.quota === 0) return 0;
    return Math.round((storageEstimate.usage / storageEstimate.quota) * 100);
  };

  return (
    <div className="space-y-4">
      {/* Installation Status */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandLogo size="sm" />
              <div>
                <CardTitle className="flex items-center gap-2">
                  {desktopPlatform ? <Monitor className="size-5 text-primary" /> : <Smartphone className="size-5 text-primary" />}
                  Installation Status
                </CardTitle>
                <CardDescription>
                  Progressive Web App (PWA) for {instructions.label}
                </CardDescription>
              </div>
            </div>
            {isInstalled ? (
              <Badge variant="default" className="bg-green-500">
                <CheckCircle2 className="mr-1 size-3" />
                Installed
              </Badge>
            ) : canInstall ? (
              <Badge variant="default" className="bg-blue-600">
                <Download className="mr-1 size-3" />
                Ready to Install
              </Badge>
            ) : (
              <Badge variant="secondary">
                <Info className="mr-1 size-3" />
                Browser Mode
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isInstalled && (
            <div className="rounded-lg bg-muted p-4">
              <p className="text-sm font-medium text-foreground">
                Install BMDC on your {desktopPlatform ? 'Desktop computer' : 'Mobile device'} for:
              </p>
              <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-600" />
                  Instant loading and offline access
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-600" />
                  Home screen or desktop app shortcut
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-600" />
                  Full-screen experience without browser tabs
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-4 text-green-600" />
                  Background updates & notification alerts
                </li>
              </ul>

              <div className="mt-4 flex flex-col gap-2">
                {canInstall ? (
                  <Button
                    className="w-full gap-2"
                    onClick={async () => {
                      const res = await promptPWAInstall();
                      if (res.outcome === 'accepted') {
                        setIsInstalled(true);
                        toast.success('App installation started!');
                      }
                    }}
                  >
                    <Download className="size-4" />
                    Download & Install App
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="w-full gap-2"
                    onClick={() => setShowInstructions(!showInstructions)}
                  >
                    <Info className="size-4" />
                    {showInstructions ? 'Hide Instructions' : 'How to Download & Install'}
                  </Button>
                )}

                {(!canInstall || showInstructions) && (
                  <div className="mt-3 rounded-md border border-border bg-card p-3 text-sm">
                    <p className="font-semibold text-foreground mb-1">
                      Installation Steps ({instructions.label}):
                    </p>
                    <ol className="list-decimal ml-4 space-y-1 text-muted-foreground">
                      {instructions.steps.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            </div>
          )}

          {isInstalled && (
            <div className="rounded-lg bg-green-500/10 p-4 border border-green-500/20">
              <p className="text-sm text-green-700 dark:text-green-300 flex items-center gap-2">
                <CheckCircle2 className="size-4" />
                You are currently running BMDC in installed standalone app mode!
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Connection Status */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {isOnline ? (
              <>
                <Wifi className="size-5 text-green-600" />
                Online
              </>
            ) : (
              <>
                <WifiOff className="size-5 text-red-600" />
                Offline
              </>
            )}
          </CardTitle>
          <CardDescription>Network connection status</CardDescription>
        </CardHeader>
        <CardContent>
          {isOnline ? (
            <div className="flex items-center gap-2 text-sm text-green-700 dark:text-green-300">
              <CheckCircle2 className="size-4" />
              Connected to the internet
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
                <XCircle className="size-4" />
                No internet connection
              </div>
              <p className="text-xs text-muted-foreground">
                You can still view cached data while offline
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Notifications */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {isPushSubscribed ? (
              <Bell className="size-5" />
            ) : (
              <BellOff className="size-5" />
            )}
            Notifications
          </CardTitle>
          <CardDescription>Receive real-time updates and background alerts</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <Label htmlFor="notifications">Enable Push Notifications</Label>
              <p className="text-xs text-muted-foreground">
                Get alerts for messages, attendance reminders, announcements, and reviews
              </p>
            </div>
            <Switch
              id="notifications"
              checked={isPushSubscribed}
              disabled={togglingPush || notificationPermission === 'denied' || iosNeedsInstall}
              onCheckedChange={handleNotificationToggle}
            />
          </div>

          {iosNeedsInstall && (
            <div className="rounded-lg bg-blue-500/10 p-3 border border-blue-500/20">
              <p className="text-xs text-blue-700 dark:text-blue-300">
                On iPhone/iPad, tap Share → Add to Home Screen and open the installed app to enable push notifications.
              </p>
            </div>
          )}

          {notificationPermission === 'denied' && (
            <div className="rounded-lg bg-red-500/10 p-3 border border-red-500/20">
              <p className="text-xs text-red-700 dark:text-red-300">
                Notifications are blocked. Please enable them in your browser settings.
              </p>
            </div>
          )}

          {isPushSubscribed && (
            <div className="rounded-lg bg-green-500/10 p-3 border border-green-500/20">
              <p className="text-xs text-green-700 dark:text-green-300 flex items-center gap-2">
                <CheckCircle2 className="size-3" />
                Push notifications active on this device
              </p>
            </div>
          )}

          {pushDiagnostics && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Permission</span>
                <span className="font-medium capitalize">{pushDiagnostics.permission}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Service Worker</span>
                <span className="font-medium">
                  {pushDiagnostics.swActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">This Device Registered</span>
                <span className="font-medium">
                  {pushDiagnostics.currentEndpointRegistered
                    ? `Yes (${pushDiagnostics.serverSubscriptionCount} total)`
                    : `No (${pushDiagnostics.serverSubscriptionCount} on server)`}
                </span>
              </div>
            </div>
          )}

          {notificationPermission === 'granted' && (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={handleSendTestPush}
                disabled={sendingTestPush || !isOnline}
                className="py-2 px-3.5 text-xs"
              >
                <Bell className="mr-1.5 size-3.5" />
                {sendingTestPush ? 'Sending...' : 'Send Test Notification'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleResyncPush}
                disabled={resyncingPush || !isOnline}
                className="py-2 px-3.5 text-xs"
              >
                <RefreshCw className={`mr-1.5 size-3.5 ${resyncingPush ? 'animate-spin' : ''}`} />
                {resyncingPush ? 'Syncing...' : 'Re-sync Device'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Storage */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="size-5" />
            Storage
          </CardTitle>
          <CardDescription>App data and cache usage</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {storageEstimate && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Used</span>
                <span className="font-medium">
                  {formatBytes(storageEstimate.usage)} of {formatBytes(storageEstimate.quota)}
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${getStoragePercentage()}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {getStoragePercentage()}% of available storage used
              </p>
            </div>
          )}

          <Button
            variant="outline"
            className="w-full"
            onClick={handleClearCache}
          >
            <Trash2 className="mr-2 size-4" />
            Clear Cache
          </Button>
        </CardContent>
      </Card>

      {/* Service Worker */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <RefreshCw className="size-5" />
                Service Worker
              </CardTitle>
              <CardDescription>Background sync and offline support</CardDescription>
            </div>
            <Badge
              variant={serviceWorkerStatus === 'active' ? 'default' : 'secondary'}
              className={serviceWorkerStatus === 'active' ? 'bg-green-500' : ''}
            >
              {serviceWorkerStatus}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {serviceWorkerStatus === 'active' && (
            <div className="rounded-lg bg-green-500/10 p-3 border border-green-500/20">
              <p className="text-xs text-green-700 dark:text-green-300 flex items-center gap-2">
                <CheckCircle2 className="size-3" />
                Service worker is running properly
              </p>
            </div>
          )}

          {serviceWorkerStatus === 'none' && (
            <div className="rounded-lg bg-muted p-3">
              <p className="text-xs text-muted-foreground">
                Service worker not registered. Some offline features may not be available.
              </p>
            </div>
          )}

          <Button
            variant="outline"
            className="w-full"
            onClick={handleUpdateServiceWorker}
          >
            <RefreshCw className="mr-2 size-4" />
            Check for Updates
          </Button>
        </CardContent>
      </Card>

      {/* PWA Features */}
      <Card>
        <CardHeader>
          <CardTitle>PWA Features</CardTitle>
          <CardDescription>Available progressive web app capabilities</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <div className="flex items-center justify-between py-2">
              <span className="text-sm">Offline Mode</span>
              {'serviceWorker' in navigator ? (
                <Badge variant="default" className="bg-green-500">
                  <CheckCircle2 className="mr-1 size-3" />
                  Supported
                </Badge>
              ) : (
                <Badge variant="secondary">
                  <XCircle className="mr-1 size-3" />
                  Not Supported
                </Badge>
              )}
            </div>
            
            <div className="flex items-center justify-between py-2">
              <span className="text-sm">Push Notifications</span>
              {'Notification' in window ? (
                <Badge variant="default" className="bg-green-500">
                  <CheckCircle2 className="mr-1 size-3" />
                  Supported
                </Badge>
              ) : (
                <Badge variant="secondary">
                  <XCircle className="mr-1 size-3" />
                  Not Supported
                </Badge>
              )}
            </div>
            
            <div className="flex items-center justify-between py-2">
              <span className="text-sm">Background Sync</span>
              {'serviceWorker' in navigator && 'sync' in ServiceWorkerRegistration.prototype ? (
                <Badge variant="default" className="bg-green-500">
                  <CheckCircle2 className="mr-1 size-3" />
                  Supported
                </Badge>
              ) : (
                <Badge variant="secondary">
                  <XCircle className="mr-1 size-3" />
                  Not Supported
                </Badge>
              )}
            </div>
            
            <div className="flex items-center justify-between py-2">
              <span className="text-sm">Camera Access</span>
              {'mediaDevices' in navigator && 'getUserMedia' in navigator.mediaDevices ? (
                <Badge variant="default" className="bg-green-500">
                  <CheckCircle2 className="mr-1 size-3" />
                  Supported
                </Badge>
              ) : (
                <Badge variant="secondary">
                  <XCircle className="mr-1 size-3" />
                  Not Supported
                </Badge>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
