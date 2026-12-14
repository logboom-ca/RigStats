import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  Car,
  Cloud,
  Database,
  Download,
  Eye,
  EyeOff,
  FileJson,
  History,
  KeyRound,
  Loader2,
  LogOut,
  MapPin,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { IsoDateInput } from './IsoDateInput';
import { PWAInstallButton } from './PWAInstallButton';
import { ViewLoadingSkeleton } from './ViewLoadingSkeleton';

const CsvImportWizard = React.lazy(() =>
  import('./CsvImportWizard').then((m) => ({ default: m.CsvImportWizard }))
);
import {
  calculateUpcomingMaintenanceAlerts,
  exportExpensesToCsv,
  formatCurrency,
  triggerFileDownload,
} from '../utils/calculations';
import {
  clearSentNotificationHistory,
  getNotificationPermission,
  isNotificationSupported,
  loadNotificationPrefs,
  NOTIF_PREFS_EVENT,
  requestNotificationPermission,
  saveNotificationPrefs,
  sendTestMaintenanceNotification,
  type MaintenanceNotificationPrefs,
  type NotificationPermissionState,
} from '../services/maintenanceNotifications';
import { APP_VERSION, LATEST_RELEASE } from '../data/changelog';
import {
  CURRENCY_CODES,
  FUEL_GRADES,
  type CurrencyCode,
  type FuelGrade,
  type Vehicle,
} from '../types';

const VEHICLE_SWATCHES = ['#C96F43', '#87968D', '#5C6B63', '#A89F91', '#946B54', '#4B5A53'];

interface SettingsViewProps {
  onOpenChangelog: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ onOpenChangelog }) => {
  const {
    theme,
    themePreference,
    setThemePreference,
    autoCaptureGps,
    setAutoCaptureGps,
    mode,
    setMode,
    profile,
    bootstrapStatus,
    isOnline,
    isSyncing,
    pendingCount,
    lastSyncedAt,
    syncError,
    syncAuthRequired,
    vehicles,
    expenses,
    trips,
    tireSets,
    tireEvents,
    maintenancePlans,
    wearItems,
    updateDriverName,
    configureHousehold,
    createLocalHousehold,
    disconnectHousehold,
    syncNow,
    addVehicle,
    editVehicle,
    removeVehicle,
    exportHouseholdBackupJson,
    importHouseholdBackupJson,
    clearDemoHistory,
    resetDemoHistory,
    pushToast,
  } = useApp();

  // Browser Maintenance Reminder Notifications state
  const [notifPrefs, setNotifPrefs] = useState<MaintenanceNotificationPrefs>(() =>
    loadNotificationPrefs()
  );
  const [notifPerm, setNotifPerm] = useState<NotificationPermissionState>(() =>
    getNotificationPermission()
  );

  useEffect(() => {
    const sync = () => {
      setNotifPrefs(loadNotificationPrefs());
      setNotifPerm(getNotificationPermission());
    };
    window.addEventListener(NOTIF_PREFS_EVENT, sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener(NOTIF_PREFS_EVENT, sync);
      window.removeEventListener('focus', sync);
    };
  }, []);

  const updateNotifPrefs = (patch: Partial<MaintenanceNotificationPrefs>) => {
    const next = { ...notifPrefs, ...patch };
    saveNotificationPrefs(next);
    setNotifPrefs(next);
  };

  const handleToggleBrowserNotifications = async () => {
    if (!isNotificationSupported()) {
      pushToast(
        'This browser does not support notifications. On iPhone/iPad, install RigStats to your Home Screen first.',
        'error'
      );
      return;
    }
    if (notifPrefs.enabled && notifPerm === 'granted') {
      updateNotifPrefs({ enabled: false });
      pushToast('Browser maintenance reminder popups paused.');
      return;
    }
    const perm = await requestNotificationPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      clearSentNotificationHistory();
      updateNotifPrefs({ enabled: true });
      pushToast('Browser maintenance reminder popups enabled.');
    } else if (perm === 'denied') {
      pushToast(
        'Notifications are blocked for this site. Re-enable them in your browser site settings.',
        'error'
      );
    }
  };

  const handleSendTestPopup = async () => {
    const perm = notifPerm === 'granted' ? 'granted' : await requestNotificationPermission();
    setNotifPerm(perm);
    if (perm !== 'granted') {
      pushToast('Allow browser notifications first to preview a reminder popup.', 'error');
      return;
    }
    const currentAlerts = calculateUpcomingMaintenanceAlerts(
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
    const sent = await sendTestMaintenanceNotification(currentAlerts);
    if (sent) {
      pushToast('Test maintenance notification sent.');
    } else {
      pushToast('Could not display browser notification — check OS Do Not Disturb settings.', 'error');
    }
  };

  // Household Profile Form state
  const [driverInput, setDriverInput] = useState(profile.driverName || '');
  const [pinInput, setPinInput] = useState(profile.householdPin || '');
  const [showPin, setShowPin] = useState(false);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Local preview household creation helper (only shown when local server supports /api/auth/bootstrap)
  const [showCreateLocal, setShowCreateLocal] = useState(false);
  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [newHouseholdPin, setNewHouseholdPin] = useState('');
  const [creatingLocal, setCreatingLocal] = useState(false);

  useEffect(() => {
    setDriverInput(profile.driverName || '');
    setPinInput(profile.householdPin || '');
  }, [profile.driverName, profile.householdPin]);

  const handleConnectHousehold = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (!driverInput.trim()) {
      setProfileError('Enter your Driver Name.');
      return;
    }
    if (!pinInput.trim()) {
      setProfileError('Enter a Household PIN to verify.');
      return;
    }
    setVerifyingPin(true);
    try {
      await configureHousehold({
        driverName: driverInput.trim(),
        householdPin: pinInput.trim(),
      });
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Invalid Household PIN.');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleSaveDriverOnly = () => {
    if (!driverInput.trim()) return;
    updateDriverName(driverInput.trim());
  };

  const handleCreateLocalHousehold = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (!newHouseholdName.trim()) {
      setProfileError('Enter a Household Name.');
      return;
    }
    if (newHouseholdPin.trim().length < 4) {
      setProfileError('PIN must be at least 4 characters.');
      return;
    }
    setCreatingLocal(true);
    try {
      await createLocalHousehold({
        driverName: driverInput.trim() || 'Driver',
        householdName: newHouseholdName.trim(),
        pin: newHouseholdPin.trim(),
      });
      setNewHouseholdName('');
      setNewHouseholdPin('');
      setShowCreateLocal(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not create household.');
    } finally {
      setCreatingLocal(false);
    }
  };

  // Export & Restore Backups
  const [restoringBackup, setRestoringBackup] = useState(false);

  const handleExportBackupJson = () => {
    const payload = exportHouseholdBackupJson();
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(payload, `rigstats-backup-${stamp}.json`, 'application/json');
  };

  const handleRestoreBackupJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoringBackup(true);
    try {
      const text = await file.text();
      await importHouseholdBackupJson(text);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Could not restore JSON backup.',
        'error'
      );
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleExportBackupCsv = () => {
    const csv = exportExpensesToCsv(expenses, vehicles, trips);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(csv, `rigstats-backup-${stamp}.csv`, 'text/csv;charset=utf-8;');
  };

  // Vehicles Manager state
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [vName, setVName] = useState('');
  const [vYear, setVYear] = useState(String(new Date().getFullYear()));
  const [vMake, setVMake] = useState('Toyota');
  const [vModel, setVModel] = useState('');
  const [vFuel, setVFuel] = useState<FuelGrade>('Regular');
  const [vFuelTankCapacity, setVFuelTankCapacity] = useState('');
  const [vOdo, setVOdo] = useState('0');
  const [vOdoDate, setVOdoDate] = useState('');
  const [vPurchaseDate, setVPurchaseDate] = useState('');
  const [vPurchasePrice, setVPurchasePrice] = useState('');
  const [vPurchaseCurrency, setVPurchaseCurrency] = useState<CurrencyCode>('CAD');
  const [vPurchaseDealer, setVPurchaseDealer] = useState('');
  const [vVin, setVVin] = useState('');
  const [vLicensePlate, setVLicensePlate] = useState('');
  const [vColor, setVColor] = useState(VEHICLE_SWATCHES[2]);
  const [savingVeh, setSavingVeh] = useState(false);

  const startEditVehicle = (veh: Vehicle) => {
    setEditingVehicleId(veh.id);
    setShowAddVehicle(true);
    setVName(veh.name);
    setVYear(String(veh.year));
    setVMake(veh.make);
    setVModel(veh.model);
    setVFuel(veh.fuelType);
    setVFuelTankCapacity(
      typeof veh.fuelTankCapacityLitres === 'number' ? String(veh.fuelTankCapacityLitres) : ''
    );
    setVOdo(String(veh.initialOdometer));
    setVOdoDate(veh.initialOdometerDate || '');
    setVPurchaseDate(veh.purchaseDate || '');
    setVPurchasePrice(
      typeof veh.purchasePrice === 'number' ? String(veh.purchasePrice) : ''
    );
    setVPurchaseCurrency(veh.purchaseCurrency || 'CAD');
    setVPurchaseDealer(veh.purchaseDealer || '');
    setVVin(veh.vin || '');
    setVLicensePlate(veh.licensePlate || '');
    setVColor(veh.color);
  };

  const resetVehicleForm = () => {
    setShowAddVehicle(false);
    setEditingVehicleId(null);
    setVName('');
    setVYear(String(new Date().getFullYear()));
    setVMake('Toyota');
    setVModel('');
    setVFuel('Regular');
    setVFuelTankCapacity('');
    setVOdo('0');
    setVOdoDate('');
    setVPurchaseDate('');
    setVPurchasePrice('');
    setVPurchaseCurrency('CAD');
    setVPurchaseDealer('');
    setVVin('');
    setVLicensePlate('');
    setVColor(VEHICLE_SWATCHES[2]);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    const yearNum = parseInt(vYear, 10) || new Date().getFullYear();
    const displayName = vName.trim() || `${yearNum} ${vMake.trim()} ${vModel.trim()}`.trim();
    if (!displayName) return;

    const parsedPurchasePrice =
      vPurchasePrice.trim() !== '' && Number.isFinite(Number(vPurchasePrice))
        ? Math.max(0, Number(Number(vPurchasePrice).toFixed(2)))
        : undefined;
    const trimmedPurchaseDate = vPurchaseDate.trim() || undefined;
    const trimmedOdoDate = vOdoDate.trim() || trimmedPurchaseDate || undefined;

    const parsedTankCapacity =
      vFuelTankCapacity.trim() !== '' && Number.isFinite(Number(vFuelTankCapacity))
        ? Math.max(1, Number(Number(vFuelTankCapacity).toFixed(1)))
        : undefined;

    setSavingVeh(true);
    try {
      const payload = {
        name: displayName,
        year: yearNum,
        make: vMake.trim() || 'Toyota',
        model: vModel.trim() || displayName,
        fuelType: vFuel,
        fuelTankCapacityLitres: parsedTankCapacity,
        color: vColor,
        initialOdometer: Math.max(0, parseInt(vOdo, 10) || 0),
        initialOdometerDate: trimmedOdoDate,
        purchaseDate: trimmedPurchaseDate,
        purchasePrice: parsedPurchasePrice,
        purchaseCurrency: parsedPurchasePrice !== undefined ? vPurchaseCurrency : undefined,
        purchaseDealer: vPurchaseDealer.trim() || undefined,
        vin: vVin.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24) || undefined,
        licensePlate: vLicensePlate.trim().toUpperCase().slice(0, 20) || undefined,
        isActive: true,
      };
      if (editingVehicleId) {
        await editVehicle(editingVehicleId, payload);
      } else {
        await addVehicle(payload);
      }
      resetVehicleForm();
    } finally {
      setSavingVeh(false);
    }
  };

  const inputClass =
    'w-full h-10 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:border-[#C96F43]';

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1D1A] dark:text-[#F2EFE9]">
          Settings &amp; Garage
        </h1>
        <p className="text-xs sm:text-sm text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
          Configure your Household PIN &amp; Driver Profile, manage vehicles, export backups, or
          import historical CSVs.
        </p>
      </div>

      {/* Section 1: Sync & Household Profile */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Sync &amp; Household Profile
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Offline-first IndexedDB storage synced to Cloudflare D1 &amp; R2 using your shared
              Household PIN.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:inline-flex p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setMode('demo')}
              className={`min-h-[38px] sm:min-h-[32px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'demo'
                  ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                  : 'text-[#555B55] dark:text-[#9FA6A0]'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Demo / Local
            </button>
            <button
              type="button"
              onClick={() => setMode('synced')}
              className={`min-h-[38px] sm:min-h-[32px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'synced'
                  ? 'bg-[#C96F43] text-white'
                  : 'text-[#555B55] dark:text-[#9FA6A0]'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              Household Sync
            </button>
          </div>
        </div>

        {/* Active Household Banner */}
        {mode === 'synced' && (profile.householdId || profile.householdPin) && (
          <div className="rounded-lg border border-[#87968D]/50 bg-[#87968D]/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldCheck className="w-4 h-4 text-[#87968D] mt-0.5 shrink-0" />
              <div className="text-xs space-y-0.5 min-w-0">
                <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                  Active Household: {profile.householdName || 'Verified Household'}
                </p>
                <p className="text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums">
                  {isOnline ? 'Online' : 'Offline'} ·{' '}
                  {pendingCount > 0 ? `${pendingCount} pending change${pendingCount === 1 ? '' : 's'}` : 'All synced'}
                  {lastSyncedAt
                    ? ` · Last sync ${new Date(lastSyncedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!isOnline || isSyncing}
                onClick={() => void syncNow()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? 'Syncing…' : 'Sync Now'}
              </button>
              <button
                type="button"
                disabled={!isOnline || isSyncing}
                onClick={() => void syncNow({ forceFull: true })}
                title="Re-fetch complete household snapshot from Cloudflare D1 and refresh sync watermark"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] disabled:opacity-50 text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#87968D]" />
                Force Full Sync
              </button>
              <button
                type="button"
                onClick={() => void disconnectHousehold()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] hover:text-[#C96F43]"
              >
                <LogOut className="w-3.5 h-3.5" />
                Disconnect
              </button>
            </div>
          </div>
        )}

        {syncError && (
          <div
            role="alert"
            className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 p-3 text-xs leading-relaxed break-words text-[#C96F43]"
          >
            <span className="font-semibold">
              {syncAuthRequired ? 'Session expired:' : 'Sync notice:'}
            </span>{' '}
            {syncError}
            {syncAuthRequired &&
              ' Re-enter your Household PIN below to resume cloud sync — any offline edits remain safely queued.'}
          </div>
        )}

        {/* Driver Name & Household PIN Form */}
        <form onSubmit={handleConnectHousehold} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="settings-driver-name"
                className="flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
              >
                <User className="w-3.5 h-3.5" />
                Driver Name (attached to new entries)
              </label>
              <div className="flex gap-2">
                <input
                  id="settings-driver-name"
                  type="text"
                  maxLength={60}
                  placeholder="e.g. Michael or Sarah"
                  value={driverInput}
                  onChange={(e) => setDriverInput(e.target.value)}
                  className={inputClass}
                />
                {driverInput.trim() !== (profile.driverName || '') && (
                  <button
                    type="button"
                    onClick={handleSaveDriverOnly}
                    className="px-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] shrink-0"
                  >
                    Save
                  </button>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="settings-household-pin"
                className="flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Household PIN
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    id="settings-household-pin"
                    type={showPin ? 'text' : 'password'}
                    autoComplete="off"
                    placeholder="Enter Household PIN"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    className={`${inputClass} pr-9 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((p) => !p)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#555B55] dark:text-[#9FA6A0]"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={verifyingPin || !pinInput.trim()}
                  className="px-3.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {verifyingPin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {verifyingPin
                    ? 'Verifying…'
                    : profile.householdId || (profile.householdPin && pinInput.trim() !== profile.householdPin)
                    ? 'Switch PIN'
                    : 'Verify & Sync'}
                </button>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            Changing the Household PIN automatically clears local IndexedDB vehicles, expenses,
            trips, and cached receipts before pulling the new household&apos;s data so records never
            leak between households.
          </p>

          {profileError && (
            <div
              role="alert"
              className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 p-3 text-xs font-medium text-[#C96F43]"
            >
              {profileError}
            </div>
          )}
        </form>

        {/* Local Preview Household Creation Helper */}
        {bootstrapStatus.supported && (
          <div className="pt-3 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0]">
                Local Preview Server: Create a household PIN to test multi-household isolation &amp;
                AI scanning.
              </span>
              <button
                type="button"
                onClick={() => setShowCreateLocal((p) => !p)}
                className="text-xs font-semibold text-[#C96F43] hover:underline"
              >
                {showCreateLocal ? 'Hide Creator' : '+ Create Local Household'}
              </button>
            </div>

            {showCreateLocal && (
              <form
                onSubmit={handleCreateLocalHousehold}
                className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end"
              >
                <div>
                  <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Household Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    placeholder="e.g. Sweet Family Garage"
                    value={newHouseholdName}
                    onChange={(e) => setNewHouseholdName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    New PIN (min 4 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    autoComplete="off"
                    placeholder="Choose a PIN"
                    value={newHouseholdPin}
                    onChange={(e) => setNewHouseholdPin(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingLocal}
                  className="h-10 px-4 rounded-lg bg-[#87968D] hover:bg-[#697870] disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {creatingLocal ? 'Creating…' : 'Create & Switch'}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Demo Mode Sample Controls */}
        {mode === 'demo' && (
          <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs space-y-1">
              <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Demo / Local-Only Mode Active
              </p>
              <p className="text-[#555B55] dark:text-[#9FA6A0]">
                Pre-loaded with 12 months of sample Tundra &amp; 4Runner history stored locally in
                this browser.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={clearDemoHistory}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#C96F43]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Sample Data
              </button>
              <button
                type="button"
                onClick={resetDemoHistory}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#87968D] hover:bg-[#697870] text-white text-xs font-medium"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore 12M Demo
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Per-Household Vehicles Manager */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Vehicles
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Per-household fleet synced to IndexedDB &amp; Cloudflare D1. Add, edit, or remove
              vehicles anytime.
            </p>
          </div>
          {!showAddVehicle && (
            <button
              type="button"
              onClick={() => setShowAddVehicle(true)}
              className="min-h-[40px] sm:min-h-[36px] self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Vehicle
            </button>
          )}
        </div>

        {vehicles.length === 0 && !showAddVehicle ? (
          <div className="rounded-lg border border-dashed border-[#D4CEC2] dark:border-[#343A35] p-6 text-center space-y-2">
            <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
              No vehicles in this household yet
            </p>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
              Add your first truck, SUV, or commuter car to start logging fuel &amp; expenses.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#D4CEC2]/70 dark:divide-[#343A35]/70">
            {vehicles.map((veh) => (
              <div
                key={veh.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: veh.color }}
                  >
                    <Car className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                      {veh.name}
                      {veh.vehicleType === 'trailer' && (
                        <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-[#87968D]">
                          Trailer
                        </span>
                      )}
                      {veh.syncStatus === 'pending' && (
                        <span className="ml-2 text-[10px] font-mono text-[#C96F43]">
                          · Pending sync
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums">
                      {veh.year} {veh.make} {veh.model}
                      {veh.vehicleType !== 'trailer' ? ` · ${veh.fuelType}` : ''}
                      {veh.fuelTankCapacityLitres ? ` (${veh.fuelTankCapacityLitres}L)` : ''} · Start{' '}
                      {veh.initialOdometer.toLocaleString()} km
                      {veh.licensePlate ? ` · Plate ${veh.licensePlate}` : ''}
                    </p>
                    {(veh.purchaseDate || typeof veh.purchasePrice === 'number' || veh.purchaseDealer) && (
                      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums mt-0.5 truncate">
                        {[
                          veh.purchaseDate ? `Purchased ${veh.purchaseDate}` : null,
                          typeof veh.purchasePrice === 'number'
                            ? formatCurrency(veh.purchasePrice, veh.purchaseCurrency || 'CAD')
                            : null,
                          veh.purchaseDealer || null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditVehicle(veh)}
                    className="px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeVehicle(veh.id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#C96F43] hover:bg-[#C96F43]/10"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {showAddVehicle && (
          <form
            onSubmit={handleSaveVehicle}
            className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/50 dark:bg-[#181A18]/60 p-4 space-y-3"
          >
            <h3 className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              {editingVehicleId ? 'Edit Vehicle' : 'Add New Vehicle'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  placeholder="e.g. 2026 Toyota Tundra"
                  value={vName}
                  onChange={(e) => setVName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Year
                </label>
                <input
                  type="number"
                  min="1950"
                  max="2035"
                  value={vYear}
                  onChange={(e) => setVYear(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Default Fuel Grade
                </label>
                <select
                  value={vFuel}
                  onChange={(e) => setVFuel(e.target.value as FuelGrade)}
                  className={inputClass}
                >
                  {FUEL_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Make
                </label>
                <input
                  type="text"
                  maxLength={50}
                  value={vMake}
                  onChange={(e) => setVMake(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Model
                </label>
                <input
                  type="text"
                  maxLength={60}
                  placeholder="Tundra, 4Runner, RAV4…"
                  value={vModel}
                  onChange={(e) => setVModel(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Purchase / Starting Odometer (km)
                </label>
                <input
                  type="number"
                  min="0"
                  value={vOdo}
                  onChange={(e) => setVOdo(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Fuel Tank Capacity (L, Optional)
                </label>
                <input
                  type="number"
                  min="1"
                  max="1000"
                  step="0.5"
                  placeholder="e.g. 122"
                  value={vFuelTankCapacity}
                  onChange={(e) => setVFuelTankCapacity(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Starting Odometer Date (yyyy-mm-dd)
                </label>
                <IsoDateInput
                  ariaLabel="Starting Odometer Baseline Date (yyyy-mm-dd)"
                  value={vOdoDate}
                  onChange={setVOdoDate}
                  className={inputClass}
                />
              </div>
            </div>

            {/* Purchase & Ownership Metadata */}
            <div className="pt-3 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 space-y-2.5">
              <p className="text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Purchase &amp; Ownership Details (Optional)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Purchase Date (yyyy-mm-dd)
                  </label>
                  <IsoDateInput
                    ariaLabel="Vehicle Purchase Date (yyyy-mm-dd)"
                    value={vPurchaseDate}
                    onChange={(val) => {
                      setVPurchaseDate(val);
                      if (!vOdoDate && val) setVOdoDate(val);
                    }}
                    className={inputClass}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                      Purchase Price
                    </label>
                    <div className="inline-flex rounded bg-[#E3DED4] dark:bg-[#1E211F] p-0.5">
                      {CURRENCY_CODES.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setVPurchaseCurrency(code)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                            vPurchaseCurrency === code
                              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
                              : 'text-[#555B55] dark:text-[#9FA6A0]'
                          }`}
                        >
                          {code}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g. 68950"
                    value={vPurchasePrice}
                    onChange={(e) => setVPurchasePrice(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    Dealer / Seller
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    placeholder="e.g. OpenRoad Toyota or Private Sale"
                    value={vPurchaseDealer}
                    onChange={(e) => setVPurchaseDealer(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    VIN
                  </label>
                  <input
                    type="text"
                    maxLength={24}
                    placeholder="17-character VIN"
                    value={vVin}
                    onChange={(e) => setVVin(e.target.value.toUpperCase())}
                    className={`${inputClass} font-mono uppercase`}
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                    License Plate
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    placeholder="e.g. TRD-26T"
                    value={vLicensePlate}
                    onChange={(e) => setVLicensePlate(e.target.value.toUpperCase())}
                    className={`${inputClass} font-mono uppercase`}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs text-[#555B55] dark:text-[#9FA6A0]">Chart Color:</span>
                {VEHICLE_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Select color ${hex}`}
                    onClick={() => setVColor(hex)}
                    className={`w-7 h-7 sm:w-6 sm:h-6 rounded-full transition-transform ${
                      vColor === hex ? 'ring-2 ring-offset-2 ring-[#C96F43] scale-110' : ''
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetVehicleForm}
                  className="px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingVeh}
                  className="px-4 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-semibold"
                >
                  {savingVeh ? 'Saving…' : editingVehicleId ? 'Update Vehicle' : 'Save Vehicle'}
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Section 3: Backup & Export + Historical CSV Import Wizard */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#D4CEC2]/70 dark:border-[#343A35]/70">
          <div>
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Data Backup &amp; Export
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Download a full snapshot of your active household&apos;s vehicles, trips,{' '}
              {maintenancePlans.length} maintenance intervals, {tireSets.length} tire sets, and{' '}
              {expenses.length} expenses anytime.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportBackupJson}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18]/70 hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap"
            >
              <FileJson className="w-3.5 h-3.5 text-[#C96F43]" />
              Export Backup (JSON)
            </button>
            <button
              type="button"
              onClick={handleExportBackupCsv}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18]/70 hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#87968D]" />
              Export Backup (CSV)
            </button>
            <label className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 hover:bg-[#C96F43]/15 text-xs font-semibold text-[#C96F43] whitespace-nowrap cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {restoringBackup ? 'Restoring…' : 'Restore Backup (JSON)'}
              <input
                type="file"
                accept="application/json,.json"
                disabled={restoringBackup}
                onChange={(e) => void handleRestoreBackupJson(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Import Historical CSV
            </h3>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Migrate existing Google Sheets or Excel fuel &amp; maintenance logs in one guided
              pass.
            </p>
          </div>
          <React.Suspense fallback={<ViewLoadingSkeleton variant="section" />}>
            <CsvImportWizard />
          </React.Suspense>
        </div>
      </section>

      {/* Section 4: Appearance, Units & PWA Install */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-4">
        <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
          Appearance, Units &amp; Offline App
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-4">
          <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] p-4">
            <div>
              <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">Appearance</p>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                {themePreference === 'system'
                  ? `Auto — matching device (${
                      theme === 'light' ? 'Warm Sandstone Light' : 'Basalt Charcoal Dark'
                    })`
                  : theme === 'light'
                  ? 'Warm Sandstone (Light)'
                  : 'Basalt Charcoal (Dark)'}
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Theme preference"
              className="grid grid-cols-3 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F] w-full sm:w-auto shrink-0"
            >
              {(
                [
                  { id: 'system', label: 'Auto', Icon: Monitor },
                  { id: 'light', label: 'Light', Icon: Sun },
                  { id: 'dark', label: 'Dark', Icon: Moon },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = themePreference === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setThemePreference(id)}
                    className={`min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                        : 'text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#C96F43]' : ''}`} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] p-4">
            <div>
              <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                Metric Units (CAD / USD)
              </p>
              <p className="text-xs font-mono text-[#555B55] dark:text-[#9FA6A0]">
                km · Litres (L) · L/100km · CAD/USD
              </p>
            </div>
            <PWAInstallButton compact />
          </div>

          <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] p-4">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#87968D] mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Auto-Capture GPS on New Daily Entries
                </p>
                <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                  Automatically prepopulates device coordinates and suggests previously visited
                  stations nearby when logging a fill-up.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoCaptureGps}
              onClick={() => setAutoCaptureGps(!autoCaptureGps)}
              className={`min-h-[40px] sm:min-h-[36px] self-start sm:self-auto px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                autoCaptureGps
                  ? 'bg-[#87968D] text-white hover:bg-[#697870]'
                  : 'border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] text-[#555B55] dark:text-[#9FA6A0]'
              }`}
            >
              {autoCaptureGps ? 'Auto-GPS: On' : 'Auto-GPS: Off'}
            </button>
          </div>

          {/* Browser Popup Notifications for Maintenance Reminders */}
          <div className="sm:col-span-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {notifPrefs.enabled && notifPerm === 'granted' ? (
                  <BellRing className="w-4 h-4 text-[#C96F43] mt-0.5 shrink-0" />
                ) : (
                  <Bell className="w-4 h-4 text-[#87968D] mt-0.5 shrink-0" />
                )}
                <div>
                  <p className="text-sm font-medium text-[#1A1D1A] dark:text-[#F2EFE9]">
                    Browser Popup Maintenance Reminders
                  </p>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                    Show OS/browser popup alerts for overdue &amp; due-soon oil changes,
                    manufacturer intervals, tire rotations, and warranties.
                  </p>
                  <p className="text-[11px] font-mono text-[#555B55] dark:text-[#9FA6A0] mt-1">
                    Status:{' '}
                    {notifPerm === 'unsupported'
                      ? 'Unavailable (on iOS, install RigStats to Home Screen first)'
                      : notifPerm === 'denied'
                      ? 'Blocked in browser site settings'
                      : notifPerm === 'granted' && notifPrefs.enabled
                      ? 'Active & allowed'
                      : notifPerm === 'granted'
                      ? 'Allowed (paused)'
                      : 'Not enabled yet'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {notifPerm === 'granted' && (
                  <button
                    type="button"
                    onClick={() => void handleSendTestPopup()}
                    className="min-h-[38px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18] hover:border-[#87968D] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] whitespace-nowrap"
                  >
                    Test Popup
                  </button>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={notifPrefs.enabled && notifPerm === 'granted'}
                  onClick={() => void handleToggleBrowserNotifications()}
                  className={`min-h-[38px] sm:min-h-[36px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    notifPrefs.enabled && notifPerm === 'granted'
                      ? 'bg-[#C96F43] hover:bg-[#B05B32] text-white'
                      : 'border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D]'
                  }`}
                >
                  {notifPrefs.enabled && notifPerm === 'granted'
                    ? 'Popups: On'
                    : 'Enable Popups'}
                </button>
              </div>
            </div>

            {notifPerm !== 'unsupported' && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifPrefs.notifyOverdue}
                      onChange={(e) => updateNotifPrefs({ notifyOverdue: e.target.checked })}
                      className="w-4 h-4 rounded accent-[#C96F43]"
                    />
                    <span>Overdue &amp; Expired</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-[#1A1D1A] dark:text-[#F2EFE9] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifPrefs.notifyDueSoon}
                      onChange={(e) => updateNotifPrefs({ notifyDueSoon: e.target.checked })}
                      className="w-4 h-4 rounded accent-[#C96F43]"
                    />
                    <span>Due Soon (≤ 1,000 km or 30d)</span>
                  </label>
                </div>

                <label className="inline-flex items-center gap-2 text-[#555B55] dark:text-[#9FA6A0]">
                  <span>Repeat cooldown:</span>
                  <select
                    value={notifPrefs.cooldownHours}
                    onChange={(e) =>
                      updateNotifPrefs({
                        cooldownHours: Number(e.target.value) as 24 | 72 | 168,
                      })
                    }
                    className="h-8 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-2 text-xs text-[#1A1D1A] dark:text-[#F2EFE9]"
                  >
                    <option value={24}>Every 24 hours</option>
                    <option value={72}>Every 3 days</option>
                    <option value={168}>Weekly</option>
                  </select>
                </label>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Section 5: Version History & Changelog */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#C96F43] shrink-0" />
              <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                Version History &amp; Changelog
              </h2>
            </div>
            <p className="text-xs font-mono tabular-nums text-[#555B55] dark:text-[#9FA6A0]">
              RigStats v{APP_VERSION} · Released {LATEST_RELEASE.date}
            </p>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] max-w-xl">
              {LATEST_RELEASE.summary}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenChangelog}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF] dark:bg-[#181A18] hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0"
          >
            <History className="w-3.5 h-3.5 text-[#C96F43]" />
            View Changelog
          </button>
        </div>
      </section>
    </div>
  );
};
