import React, { useState } from 'react';
import { Database, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, User, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const HouseholdSetupModal: React.FC = () => {
  const {
    showOnboardingModal,
    setShowOnboardingModal,
    profile,
    bootstrapStatus,
    configureHousehold,
    createLocalHousehold,
    continueInDemoMode,
  } = useApp();

  const [tab, setTab] = useState<'connect' | 'create'>(
    bootstrapStatus.supported && !bootstrapStatus.hasHouseholds ? 'create' : 'connect'
  );
  const [driverName, setDriverName] = useState(profile.driverName || '');
  const [pin, setPin] = useState('');
  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!showOnboardingModal) return null;

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!driverName.trim()) {
      setErrorMsg('Enter your driver name (attached to entries you log).');
      return;
    }
    if (!pin.trim()) {
      setErrorMsg('Enter your Household PIN.');
      return;
    }
    setSubmitting(true);
    try {
      await configureHousehold({ driverName: driverName.trim(), householdPin: pin.trim() });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not verify Household PIN.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateLocal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!driverName.trim()) {
      setErrorMsg('Enter your driver name.');
      return;
    }
    if (!newHouseholdName.trim()) {
      setErrorMsg('Enter a name for this household garage.');
      return;
    }
    if (pin.trim().length < 4) {
      setErrorMsg('Choose a Household PIN with at least 4 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await createLocalHousehold({
        driverName: driverName.trim(),
        householdName: newHouseholdName.trim(),
        pin: pin.trim(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create household.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full h-11 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3.5 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] placeholder:text-[#555B55]/60 dark:placeholder:text-[#9FA6A0]/50 focus:outline-none focus:border-[#C96F43] focus:ring-2 focus:ring-[#C96F43]/20';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#181A18]/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="household-setup-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[#F7F5F0] dark:bg-[#242825] border border-[#D4CEC2] dark:border-[#343A35] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#D4CEC2] dark:border-[#343A35] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#C96F43]/15 text-[#C96F43] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="household-setup-title"
                className="text-base font-bold text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                Welcome to RigStats
              </h2>
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                Connect your Household PIN or start in Local Demo Mode
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              continueInDemoMode(driverName);
              setShowOnboardingModal(false);
            }}
            aria-label="Close setup and use local demo mode"
            className="p-1.5 rounded-lg text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Optional mode tabs when running local preview dev server */}
          {bootstrapStatus.supported && (
            <div className="grid grid-cols-2 p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
              <button
                type="button"
                onClick={() => {
                  setTab('connect');
                  setErrorMsg(null);
                }}
                className={`min-h-[36px] rounded-md text-xs font-semibold transition-colors ${
                  tab === 'connect'
                    ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                Connect with PIN
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('create');
                  setErrorMsg(null);
                }}
                className={`min-h-[36px] rounded-md text-xs font-semibold transition-colors ${
                  tab === 'create'
                    ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9] shadow-xs'
                    : 'text-[#555B55] dark:text-[#9FA6A0]'
                }`}
              >
                Create Local Household
              </button>
            </div>
          )}

          {tab === 'connect' ? (
            <form onSubmit={handleConnect} className="space-y-3.5">
              <div>
                <label
                  htmlFor="setup-driver-name"
                  className="flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
                >
                  <User className="w-3.5 h-3.5" />
                  Driver Name
                </label>
                <input
                  id="setup-driver-name"
                  type="text"
                  required
                  maxLength={60}
                  placeholder="e.g. Michael or Sarah"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="setup-household-pin"
                  className="flex items-center gap-1.5 text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Household PIN
                </label>
                <div className="relative">
                  <input
                    id="setup-household-pin"
                    type={showPin ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    placeholder="Enter your shared household PIN"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    className={`${inputClass} pr-10 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((prev) => !prev)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#555B55] dark:text-[#9FA6A0] hover:text-[#1A1D1A] dark:hover:text-[#F2EFE9]"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] mt-1">
                  Your PIN is hashed with SHA-256 on the server to isolate your household&apos;s
                  vehicles, expenses, and receipts.
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3 py-2 text-xs font-medium text-[#C96F43]"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? 'Verifying PIN…' : 'Verify & Connect Household'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleCreateLocal} className="space-y-3.5">
              <p className="text-xs text-[#555B55] dark:text-[#9FA6A0]">
                Create a local preview household to test full IndexedDB offline sync, receipt
                scanning, and archiving right here.
              </p>

              <div>
                <label
                  htmlFor="create-driver-name"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
                >
                  Driver Name
                </label>
                <input
                  id="create-driver-name"
                  type="text"
                  required
                  maxLength={60}
                  placeholder="e.g. Michael"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="create-household-name"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
                >
                  Household Name
                </label>
                <input
                  id="create-household-name"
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
                <label
                  htmlFor="create-household-pin"
                  className="block text-xs font-medium text-[#555B55] dark:text-[#9FA6A0] mb-1.5"
                >
                  Choose Household PIN (min 4 chars)
                </label>
                <div className="relative">
                  <input
                    id="create-household-pin"
                    type={showPin ? 'text' : 'password'}
                    required
                    minLength={4}
                    autoComplete="off"
                    placeholder="Choose a PIN for this household"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    className={`${inputClass} pr-10 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((prev) => !prev)}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#555B55] dark:text-[#9FA6A0]"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 px-3 py-2 text-xs font-medium text-[#C96F43]"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? 'Creating Household…' : 'Create & Connect'}
              </button>
            </form>
          )}

          <div className="pt-3 border-t border-[#D4CEC2] dark:border-[#343A35] flex flex-col gap-2">
            <button
              type="button"
              onClick={() => continueInDemoMode(driverName)}
              className="w-full h-10 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#EBE7DF]/70 dark:bg-[#181A18]/70 hover:border-[#87968D] text-xs font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Database className="w-3.5 h-3.5 text-[#87968D]" />
              Continue in Local / Demo Mode
            </button>
            <p className="text-[11px] text-center text-[#555B55] dark:text-[#9FA6A0]">
              You can configure or switch your Household PIN anytime in Settings.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
