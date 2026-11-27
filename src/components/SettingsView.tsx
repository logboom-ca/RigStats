import React, { useState } from 'react';
import {
  Car,
  Cloud,
  Database,
  History,
  MapPin,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AuthPanel } from './AuthPanel';
import { CsvImportWizard } from './CsvImportWizard';
import { IsoDateInput } from './IsoDateInput';
import { PWAInstallButton } from './PWAInstallButton';
import { APP_VERSION, LATEST_RELEASE } from '../data/changelog';
import { FUEL_GRADES, type FuelGrade, type Vehicle } from '../types';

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
    vehicles,
    expenses,
    garage,
    user,
    syncError,
    addVehicle,
    editVehicle,
    removeVehicle,
    clearDemoHistory,
    resetDemoHistory,
    syncHouseholdNow,
    inviteHouseholdEmail,
    removeInvitedEmail,
    revokeHouseholdMember,
  } = useApp();

  const [inviteEmailInput, setInviteEmailInput] = useState('');
  const [updatingAccess, setUpdatingAccess] = useState(false);

  const isGarageOwner = Boolean(
    mode === 'demo' || (garage && user && garage.ownerId === user.uid)
  );

  const resolveDriverLabel = (uid: string): string => {
    if (user && uid === user.uid) {
      return `${user.displayName || user.email || 'You'} (You)`;
    }
    const matchedExpense = expenses.find((e) => e.submittedByUid === uid && e.submittedBy);
    if (matchedExpense) return matchedExpense.submittedBy;
    return `Household Driver (${uid.slice(0, 6)}…)`;
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmailInput.trim()) return;
    setUpdatingAccess(true);
    try {
      await inviteHouseholdEmail(inviteEmailInput);
      setInviteEmailInput('');
    } finally {
      setUpdatingAccess(false);
    }
  };

  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [vName, setVName] = useState('');
  const [vYear, setVYear] = useState(String(new Date().getFullYear()));
  const [vMake, setVMake] = useState('Toyota');
  const [vModel, setVModel] = useState('');
  const [vFuel, setVFuel] = useState<FuelGrade>('Regular');
  const [vOdo, setVOdo] = useState('0');
  const [vOdoDate, setVOdoDate] = useState('');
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
    setVOdo(String(veh.initialOdometer));
    setVOdoDate(veh.initialOdometerDate || '');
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
    setVOdo('0');
    setVOdoDate('');
    setVColor(VEHICLE_SWATCHES[2]);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    const yearNum = parseInt(vYear, 10) || new Date().getFullYear();
    const displayName = vName.trim() || `${yearNum} ${vMake.trim()} ${vModel.trim()}`.trim();
    if (!displayName) return;

    setSavingVeh(true);
    try {
      const payload = {
        name: displayName,
        year: yearNum,
        make: vMake.trim() || 'Toyota',
        model: vModel.trim() || displayName,
        fuelType: vFuel,
        color: vColor,
        initialOdometer: parseInt(vOdo, 10) || 0,
        initialOdometerDate: vOdoDate.trim() || undefined,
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
          Manage vehicles, Firebase multi-user syncing, historical CSV migration, and PWA
          installation.
        </p>
      </div>

      {/* Section 1: Sync Mode & Firebase Account */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Data Storage &amp; Multi-User Sync
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Switch between local Demo Mode and live offline-first Firebase Firestore household
              sync.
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
              onClick={() => setMode('cloud')}
              className={`min-h-[38px] sm:min-h-[32px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'cloud'
                  ? 'bg-[#C96F43] text-white'
                  : 'text-[#555B55] dark:text-[#9FA6A0]'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              Cloud Sync
            </button>
          </div>
        </div>

        {syncError && (
          <div className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 p-3 text-xs text-[#C96F43]">
            Sync notice: {syncError}
          </div>
        )}

        {mode === 'demo' ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs space-y-1">
                <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                  Demo / Local-Only Mode Active
                </p>
                <p className="text-[#555B55] dark:text-[#9FA6A0]">
                  Changes are saved to this browser&apos;s local storage with 12 months of sample
                  Tundra &amp; 4Runner history.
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

            <div className="pt-2 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70">
              <p className="text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-3">
                Ready for real-time household sync across phones &amp; desktops? Sign in below:
              </p>
              <AuthPanel />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <AuthPanel />

            {user?.emailVerified && garage && (
              <div className="rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/55 dark:bg-[#181A18]/60 p-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-[#87968D] mt-0.5 shrink-0" />
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
                        {garage.name} · Invite-Only Household Access · {garage.memberUids.length}{' '}
                        driver{garage.memberUids.length === 1 ? '' : 's'}
                      </p>
                      <p className="text-[#555B55] dark:text-[#9FA6A0]">
                        {isGarageOwner
                          ? 'Only verified emails listed below can join this household garage. Revoking a driver blocks writes immediately.'
                          : 'You are connected as an invited household driver. Contact the garage owner to manage invitations or remove vehicles.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void syncHouseholdNow()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:border-[#87968D] whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Sync Member Access
                  </button>
                </div>

                {/* Connected Drivers */}
                <div className="pt-3 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                    <Users className="w-3.5 h-3.5" />
                    Connected Drivers ({garage.memberUids.length}/10)
                  </div>
                  <div className="space-y-1.5">
                    {garage.memberUids.map((uid) => {
                      const isRowOwner = uid === garage.ownerId;
                      return (
                        <div
                          key={uid}
                          className="flex items-center justify-between gap-2 rounded-md border border-[#D4CEC2]/80 dark:border-[#343A35]/80 bg-[#F7F5F0] dark:bg-[#242825] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
                              {resolveDriverLabel(uid)}
                            </span>
                            <span className="ml-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
                              {isRowOwner ? 'Owner' : 'Driver'}
                            </span>
                          </div>
                          {isGarageOwner && !isRowOwner && (
                            <button
                              type="button"
                              disabled={updatingAccess}
                              onClick={async () => {
                                setUpdatingAccess(true);
                                try {
                                  await revokeHouseholdMember(uid);
                                } finally {
                                  setUpdatingAccess(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-[#C96F43] hover:bg-[#C96F43]/10 shrink-0"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Owner-Only Invited Email Allowlist */}
                {isGarageOwner && (
                  <div className="pt-3 border-t border-[#D4CEC2]/70 dark:border-[#343A35]/70 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#555B55] dark:text-[#9FA6A0]">
                      <UserPlus className="w-3.5 h-3.5" />
                      Invited Household Emails ({(garage.allowedEmails || []).length}/10)
                    </div>

                    <form onSubmit={handleInviteSubmit} className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        required
                        maxLength={160}
                        placeholder="family.driver@gmail.com"
                        value={inviteEmailInput}
                        onChange={(e) => setInviteEmailInput(e.target.value)}
                        className={`${inputClass} flex-1`}
                      />
                      <button
                        type="submit"
                        disabled={updatingAccess || (garage.allowedEmails || []).length >= 10}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Invite Email
                      </button>
                    </form>

                    {(garage.allowedEmails || []).length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {(garage.allowedEmails || []).map((email) => {
                          const isOwnerEmail = Boolean(
                            user.email && email.toLowerCase() === user.email.toLowerCase()
                          );
                          return (
                            <div
                              key={email}
                              className="inline-flex items-center gap-1.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] bg-[#F7F5F0] dark:bg-[#242825] px-2.5 py-1 text-xs font-mono text-[#1A1D1A] dark:text-[#F2EFE9]"
                            >
                              <span>{email}</span>
                              {!isOwnerEmail && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${email}`}
                                  disabled={updatingAccess}
                                  onClick={async () => {
                                    setUpdatingAccess(true);
                                    try {
                                      await removeInvitedEmail(email);
                                    } finally {
                                      setUpdatingAccess(false);
                                    }
                                  }}
                                  className="text-[#555B55] hover:text-[#C96F43]"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Garage Vehicles */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
              Vehicles
            </h2>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
              Edit pre-populated vehicles or add additional trucks, SUVs, or trailers to your fleet.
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
                  </p>
                  <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] font-mono tabular-nums">
                    {veh.year} {veh.make} {veh.model} · {veh.fuelType} · Start{' '}
                    {veh.initialOdometer.toLocaleString()} km
                    {veh.initialOdometerDate ? ` (${veh.initialOdometerDate})` : ''}
                  </p>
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
                {vehicles.length > 1 && isGarageOwner && (
                  <button
                    type="button"
                    onClick={() => void removeVehicle(veh.id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#C96F43] hover:bg-[#C96F43]/10"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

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
                  placeholder="Tacoma, RAV4…"
                  value={vModel}
                  onChange={(e) => setVModel(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs text-[#555B55] dark:text-[#9FA6A0] mb-1">
                  Starting Odometer (km)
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

      {/* Section 3: Historical CSV Import Wizard */}
      <section className="rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] p-4 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#1A1D1A] dark:text-[#F2EFE9]">
            Import Historical CSV
          </h2>
          <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] mt-0.5">
            Migrate existing Google Sheets or Excel fuel &amp; maintenance logs in one guided pass.
          </p>
        </div>
        <CsvImportWizard />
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
                  ? `Auto — matching device (${theme === 'light' ? 'Warm Sandstone Light' : 'Basalt Charcoal Dark'})`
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
