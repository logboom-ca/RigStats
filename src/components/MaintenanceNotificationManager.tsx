import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { calculateUpcomingMaintenanceAlerts } from '../utils/calculations';
import {
  dispatchMaintenanceAlertsIfNeeded,
  loadNotificationPrefs,
  NOTIF_PREFS_EVENT,
  type MaintenanceNotificationPrefs,
} from '../services/maintenanceNotifications';
import type { VehicleReportTab } from '../types';

interface MaintenanceNotificationManagerProps {
  onOpenReport: (vehicleId?: string, tab?: VehicleReportTab) => void;
}

export const MaintenanceNotificationManager: React.FC<MaintenanceNotificationManagerProps> = ({
  onOpenReport,
}) => {
  const { vehicles, expenses, tireSets, tireEvents, maintenancePlans, wearItems, trips, dataLoading } = useApp();
  const [prefs, setPrefs] = useState<MaintenanceNotificationPrefs>(() => loadNotificationPrefs());

  useEffect(() => {
    const onPrefsChanged = () => {
      setPrefs(loadNotificationPrefs());
    };
    window.addEventListener(NOTIF_PREFS_EVENT, onPrefsChanged);
    window.addEventListener('storage', onPrefsChanged);
    return () => {
      window.removeEventListener(NOTIF_PREFS_EVENT, onPrefsChanged);
      window.removeEventListener('storage', onPrefsChanged);
    };
  }, []);

  const alerts = useMemo(() => {
    if (dataLoading || vehicles.length === 0) return [];
    return calculateUpcomingMaintenanceAlerts(
      vehicles,
      expenses,
      tireSets,
      tireEvents,
      'all',
      undefined,
      maintenancePlans,
      wearItems,
      trips
    );
  }, [vehicles, expenses, tireSets, tireEvents, maintenancePlans, wearItems, trips, dataLoading]);

  // Evaluate and pop up browser notifications whenever alerts change or preferences enable
  useEffect(() => {
    if (dataLoading || !prefs.enabled || alerts.length === 0) return;

    const timer = window.setTimeout(() => {
      void dispatchMaintenanceAlertsIfNeeded(alerts, prefs, onOpenReport);
    }, 1200);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void dispatchMaintenanceAlertsIfNeeded(alerts, prefs, onOpenReport);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [alerts, prefs, dataLoading, onOpenReport]);

  return null;
};
