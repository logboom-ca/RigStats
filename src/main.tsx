import { createRoot } from 'react-dom/client';
import { initPWAInstallListeners } from './hooks/usePWAInstall';
import App from './App.tsx';
import { AppProvider } from './context/AppContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Capture `beforeinstallprompt` as early as possible before React mounts
initPWAInstallListeners();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AppProvider>
      <App />
    </AppProvider>
  </ErrorBoundary>
);
