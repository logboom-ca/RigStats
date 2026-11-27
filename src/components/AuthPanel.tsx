import React, { useState } from 'react';
import { CheckCircle2, Cloud, LogOut, Mail, RefreshCw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { GoogleSignInMethod } from '../utils/authEnvironment';

export const AuthPanel: React.FC = () => {
  const {
    user,
    mode,
    setMode,
    isFirebaseReady,
    authEnvironment,
    completingGoogleRedirect,
    authRedirectError,
    clearAuthRedirectError,
    needsEmailVerification,
    signInGoogle,
    signInEmail,
    signUpEmail,
    refreshVerification,
    resendVerification,
    logout,
  } = useApp();

  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const handleGoogle = async (method: 'auto' | GoogleSignInMethod = 'auto') => {
    setGoogleError(null);
    setEmailError(null);
    clearAuthRedirectError();
    setBusy(true);
    try {
      const usedMethod = await signInGoogle({ method });
      if (usedMethod === 'redirect') {
        setRedirecting(true);
        return;
      }
    } catch (err) {
      setGoogleError(err instanceof Error ? err.message : 'Google Sign-In failed.');
      setRedirecting(false);
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGoogleError(null);
    setEmailError(null);
    clearAuthRedirectError();
    setBusy(true);
    try {
      if (authTab === 'signin') {
        await signInEmail(email, password);
      } else {
        await signUpEmail(name, email, password);
      }
      setPassword('');
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Authentication failed.';
      if (raw.includes('operation-not-allowed')) {
        setEmailError(
          'Email/Password sign-in is not yet enabled in your Firebase Console. Enable it under Authentication → Sign-in method, or use Google Sign-In above.'
        );
      } else {
        setEmailError(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'w-full h-11 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] bg-[#FFFFFF] dark:bg-[#1E211F] px-3.5 text-sm text-[#1A1D1A] dark:text-[#F2EFE9] focus:outline-none focus:border-[#C96F43]';

  const activeGoogleError = googleError || authRedirectError;
  const googleBusy = busy || redirecting || completingGoogleRedirect;
  const showAlternativeGoogleMethod =
    authEnvironment.canFallbackToRedirect &&
    (authEnvironment.isStandalonePwa || authEnvironment.isMobile || Boolean(activeGoogleError));
  const alternativeMethod: GoogleSignInMethod =
    authEnvironment.preferredGoogleMethod === 'redirect' ? 'popup' : 'redirect';

  if (user) {
    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg bg-[#EBE7DF]/70 dark:bg-[#181A18] border border-[#D4CEC2] dark:border-[#343A35]">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#1A1D1A] dark:text-[#F2EFE9] truncate">
              {user.displayName || 'Household Driver'}
            </p>
            <p className="text-xs text-[#555B55] dark:text-[#9FA6A0] truncate">
              {user.email} · {user.emailVerified ? 'Verified' : 'Verification pending'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {mode === 'demo' && (
              <button
                type="button"
                onClick={() => setMode('cloud')}
                className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] text-white text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Cloud className="w-3.5 h-3.5" />
                Switch to Cloud Sync
              </button>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[40px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9] hover:bg-[#E3DED4] dark:hover:bg-[#1E211F] transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {needsEmailVerification && (
          <div className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Mail className="w-4 h-4 text-[#C96F43] mt-0.5 shrink-0" />
              <div className="text-xs text-[#1A1D1A] dark:text-[#F2EFE9] space-y-1">
                <p className="font-semibold">Verify your email to activate Cloud Sync</p>
                <p className="text-[#555B55] dark:text-[#9FA6A0]">
                  We sent a verification link to {user.email}. Click it, then refresh below to join
                  the shared household garage.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void refreshVerification()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#C96F43] text-white text-xs font-medium hover:bg-[#B05B32]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                I&apos;ve verified — Refresh
              </button>
              <button
                type="button"
                onClick={() => void resendVerification()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#D4CEC2] dark:border-[#343A35] text-xs font-medium text-[#1A1D1A] dark:text-[#F2EFE9]"
              >
                Resend email
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!isFirebaseReady && (
        <div className="rounded-lg border border-[#C96F43] bg-[#C96F43]/10 p-3 text-xs text-[#C96F43]">
          Firebase credentials are not configured yet. Add VITE_FIREBASE_* values or provision
          Firebase to enable Cloud Sync.
        </div>
      )}

      <div className="space-y-2">
        <button
          type="button"
          disabled={googleBusy || !isFirebaseReady}
          onClick={() => void handleGoogle('auto')}
          className="w-full h-11 inline-flex items-center justify-center gap-2.5 rounded-lg bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
        >
          <CheckCircle2 className="w-4 h-4" />
          {completingGoogleRedirect
            ? 'Completing Google Sign-In…'
            : redirecting
            ? 'Redirecting to Google…'
            : busy
            ? 'Signing in…'
            : 'Continue with Google'}
        </button>

        {showAlternativeGoogleMethod && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555B55] dark:text-[#9FA6A0]">
            <span>
              {authEnvironment.isStandalonePwa
                ? 'Installed app mode'
                : authEnvironment.isMobile
                ? 'Mobile browser'
                : 'Popup blocked?'}
            </span>
            <button
              type="button"
              disabled={googleBusy || !isFirebaseReady}
              onClick={() => void handleGoogle(alternativeMethod)}
              className="font-medium text-[#C96F43] hover:underline disabled:opacity-50"
            >
              {alternativeMethod === 'redirect'
                ? 'Sign in via full-page redirect instead'
                : 'Sign in via popup window instead'}
            </button>
          </div>
        )}

        {activeGoogleError && (
          <div
            role="alert"
            className="rounded-lg border border-[#C96F43]/50 bg-[#C96F43]/10 p-3 space-y-2"
          >
            <p className="text-xs text-[#C96F43] leading-relaxed">{activeGoogleError}</p>
            {authRedirectError && (
              <button
                type="button"
                disabled={googleBusy || !isFirebaseReady}
                onClick={() => void handleGoogle('popup')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#C96F43] hover:bg-[#B05B32] disabled:opacity-60 text-white text-xs font-medium transition-colors"
              >
                Try Popup Sign-In
              </button>
            )}
          </div>
        )}
      </div>

      <div className="relative flex items-center py-1">
        <div className="flex-1 border-t border-[#D4CEC2] dark:border-[#343A35]" />
        <span className="px-3 text-xs text-[#555B55] dark:text-[#9FA6A0]">
          or use Email &amp; Password
        </span>
        <div className="flex-1 border-t border-[#D4CEC2] dark:border-[#343A35]" />
      </div>

      <div className="inline-flex p-1 rounded-lg bg-[#E3DED4] dark:bg-[#1E211F]">
        <button
          type="button"
          onClick={() => setAuthTab('signin')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            authTab === 'signin'
              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
              : 'text-[#555B55] dark:text-[#9FA6A0]'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => setAuthTab('signup')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            authTab === 'signup'
              ? 'bg-[#F7F5F0] dark:bg-[#242825] text-[#1A1D1A] dark:text-[#F2EFE9]'
              : 'text-[#555B55] dark:text-[#9FA6A0]'
          }`}
        >
          Create Account
        </button>
      </div>

      <form onSubmit={handleEmailSubmit} className="space-y-3">
        {authTab === 'signup' && (
          <input
            type="text"
            required
            maxLength={80}
            placeholder="Driver Name (e.g. Michael)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        )}
        <input
          type="email"
          required
          placeholder="Email address"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
        <input
          type="password"
          required
          minLength={6}
          placeholder="Password (min. 6 characters)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />

        {emailError && (
          <p role="alert" className="text-xs text-[#C96F43] leading-relaxed">
            {emailError}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || !isFirebaseReady}
          className="w-full h-11 rounded-lg bg-[#87968D] hover:bg-[#697870] disabled:opacity-60 text-white text-sm font-medium transition-colors"
        >
          {busy
            ? 'Please wait…'
            : authTab === 'signin'
            ? 'Sign In with Email'
            : 'Create Driver Account'}
        </button>
      </form>

      <p className="text-[11px] text-[#555B55] dark:text-[#9FA6A0] leading-relaxed">
        Google Sign-In is ready immediately. To also allow Email &amp; Password logins, enable the
        Email/Password sign-in provider inside your Firebase Console under Authentication → Sign-in
        method.
      </p>
    </div>
  );
};
