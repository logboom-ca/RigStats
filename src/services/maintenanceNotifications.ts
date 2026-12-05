import type { MaintenanceAlertItem, VehicleReportTab } from '../types';
import { formatNumber } from '../utils/calculations';

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface MaintenanceNotificationPrefs {
  enabled: boolean;
  notifyOverdue: boolean;
  notifyDueSoon: boolean;
  cooldownHours: 24 | 72 | 168;
}

const PREFS_STORAGE_KEY = 'rigstats_maint_notif_prefs_v1';
const SENT_STORAGE_KEY = 'rigstats_maint_notif_sent_v1';
export const NOTIF_PREFS_EVENT = 'rigstats:notif-prefs-changed';

export const DEFAULT_NOTIFICATION_PREFS: MaintenanceNotificationPrefs = {
  enabled: false,
  notifyOverdue: true,
  notifyDueSoon: true,
  cooldownHours: 24,
};

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermissionState {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function loadNotificationPrefs(): MaintenanceNotificationPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const parsed = JSON.parse(raw) as Partial<MaintenanceNotificationPrefs>;
    const cooldown =
      parsed.cooldownHours === 72 || parsed.cooldownHours === 168 ? parsed.cooldownHours : 24;
    return {
      enabled: Boolean(parsed.enabled),
      notifyOverdue: parsed.notifyOverdue !== false,
      notifyDueSoon: parsed.notifyDueSoon !== false,
      cooldownHours: cooldown,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function saveNotificationPrefs(prefs: MaintenanceNotificationPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent(NOTIF_PREFS_EVENT, { detail: prefs }));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function readSentMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SENT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, number> = {};
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > cutoff) {
        clean[key] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeSentMap(map: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SENT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function clearSentNotificationHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SENT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function formatAlertSummaryLine(alert: MaintenanceAlertItem): string {
  const parts: string[] = [];
  if (alert.nextDueOdometer !== undefined) {
    const rem = alert.kmRemaining ?? 0;
    parts.push(
      rem <= 0
        ? `${formatNumber(Math.abs(rem))} km overdue`
        : `${formatNumber(rem)} km left (due at ${formatNumber(alert.nextDueOdometer)} km)`
    );
  }
  if (alert.nextDueDate) {
    const d = alert.daysUntilDue ?? 0;
    const isRenewal = alert.source === 'insurance' || alert.source === 'registration';
    if (isRenewal) {
      parts.push(
        d < 0
          ? `Expired ${Math.abs(d)}d ago (${alert.nextDueDate})`
          : d === 0
          ? `Expires today (${alert.nextDueDate})`
          : `Expires ${alert.nextDueDate} (${d}d left)`
      );
    } else {
      parts.push(
        d < 0
          ? `${Math.abs(d)}d past due (${alert.nextDueDate})`
          : d === 0
          ? `Due today (${alert.nextDueDate})`
          : `Due ${alert.nextDueDate} (${d}d)`
      );
    }
  }
  if (alert.warrantyExpires) {
    const d = alert.daysUntilWarrantyExpires ?? 0;
    parts.push(
      d < 0
        ? `Warranty expired ${Math.abs(d)}d ago`
        : `Warranty ends ${alert.warrantyExpires} (${d}d)`
    );
  }
  return parts.length > 0 ? parts.join(' · ') : 'Attention needed';
}

async function showSystemNotification(
  title: string,
  options: NotificationOptions,
  onClick?: () => void
): Promise<boolean> {
  if (!isNotificationSupported()) return false;
  if (Notification.permission !== 'granted') return false;

  // Try direct browser Notification first (desktop Chrome/Edge/Firefox/Safari)
  // so clicking the popup immediately focuses the tab and navigates to the vehicle report.
  try {
    const notif = new Notification(title, options);
    notif.onclick = () => {
      window.focus();
      onClick?.();
      notif.close();
    };
    return true;
  } catch {
    // Android Chrome and installed mobile PWAs require ServiceWorkerRegistration.showNotification
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(title, options);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

export async function dispatchMaintenanceAlertsIfNeeded(
  alerts: MaintenanceAlertItem[],
  prefs: MaintenanceNotificationPrefs,
  onNavigate?: (vehicleId?: string, tab?: VehicleReportTab) => void
): Promise<number> {
  if (!prefs.enabled || getNotificationPermission() !== 'granted') {
    return 0;
  }

  const eligible = alerts.filter((a) => {
    if (a.status === 'overdue') return prefs.notifyOverdue;
    if (a.status === 'due_soon') return prefs.notifyDueSoon;
    return false;
  });

  if (eligible.length === 0) return 0;

  const sentMap = readSentMap();
  const now = Date.now();
  const cooldownMs = prefs.cooldownHours * 60 * 60 * 1000;

  const dueToSend = eligible.filter((alert) => {
    // Include status in key so upgrading from due_soon -> overdue notifies immediately
    const key = `${alert.id}:${alert.status}`;
    const lastSent = sentMap[key];
    return !lastSent || now - lastSent >= cooldownMs;
  });

  if (dueToSend.length === 0) return 0;

  let dispatched = 0;

  if (dueToSend.length <= 2) {
    for (const alert of dueToSend) {
      const prefix =
        alert.status === 'overdue'
          ? alert.source === 'insurance'
            ? 'Insurance Expired'
            : alert.source === 'registration'
            ? 'Registration Expired'
            : alert.source === 'warranty'
            ? 'Warranty Expired'
            : 'Maintenance Overdue'
          : alert.source === 'insurance'
          ? 'Insurance Expiring Soon'
          : alert.source === 'registration'
          ? 'Registration Expiring Soon'
          : alert.source === 'warranty'
          ? 'Warranty Expiring Soon'
          : 'Maintenance Due Soon';

      const title = `${prefix}: ${alert.title}`;
      const body = `${alert.vehicleName} · ${formatAlertSummaryLine(alert)}`;
      const targetTab: VehicleReportTab = alert.source === 'tire_rotation' ? 'tires' : 'overview';

      const ok = await showSystemNotification(
        title,
        {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `rigstats-maint-${alert.id}`,
        },
        () => onNavigate?.(alert.vehicleId, targetTab)
      );

      if (ok) {
        sentMap[`${alert.id}:${alert.status}`] = now;
        dispatched += 1;
      }
    }
  } else {
    // Bundle 3+ alerts into a single clean OS notification so we never spam
    const overdueCount = dueToSend.filter((a) => a.status === 'overdue').length;
    const dueSoonCount = dueToSend.length - overdueCount;
    const countLabel =
      overdueCount > 0 && dueSoonCount > 0
        ? `${overdueCount} overdue, ${dueSoonCount} due soon`
        : overdueCount > 0
        ? `${overdueCount} overdue`
        : `${dueSoonCount} due soon`;

    const topLines = dueToSend
      .slice(0, 3)
      .map((a) => `${a.vehicleName}: ${a.title}`)
      .join(' · ');
    const moreSuffix = dueToSend.length > 3 ? ` (+${dueToSend.length - 3} more)` : '';

    const first = dueToSend[0];
    const targetTab: VehicleReportTab = first.source === 'tire_rotation' ? 'tires' : 'overview';

    const ok = await showSystemNotification(
      `RigStats Maintenance (${countLabel})`,
      {
        body: `${topLines}${moreSuffix}`,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: 'rigstats-maint-summary',
      },
      () => onNavigate?.(first.vehicleId, targetTab)
    );

    if (ok) {
      for (const alert of dueToSend) {
        sentMap[`${alert.id}:${alert.status}`] = now;
      }
      dispatched = dueToSend.length;
    }
  }

  if (dispatched > 0) {
    writeSentMap(sentMap);
  }
  return dispatched;
}

export async function sendTestMaintenanceNotification(
  alerts: MaintenanceAlertItem[],
  onNavigate?: (vehicleId?: string, tab?: VehicleReportTab) => void
): Promise<boolean> {
  const sample = alerts.find((a) => a.status === 'overdue' || a.status === 'due_soon') || alerts[0];
  if (sample) {
    const targetTab: VehicleReportTab = sample.source === 'tire_rotation' ? 'tires' : 'overview';
    return showSystemNotification(
      `RigStats Reminder: ${sample.title}`,
      {
        body: `${sample.vehicleName} · ${formatAlertSummaryLine(sample)}`,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: 'rigstats-maint-test',
      },
      () => onNavigate?.(sample.vehicleId, targetTab)
    );
  }

  return showSystemNotification(
    'RigStats Maintenance Reminders Active',
    {
      body: 'Browser popup alerts are enabled for overdue and upcoming maintenance, insurance & registration renewals, tire rotations, and warranties.',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: 'rigstats-maint-test',
    },
    () => onNavigate?.(undefined, 'overview')
  );
}
