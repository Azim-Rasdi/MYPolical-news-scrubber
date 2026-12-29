import { createRoot } from 'react-dom/client';
import { listenForBackButton } from './lib/backButton';
import { isAndroidApp } from './lib/onDevice';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// The packaged app already holds its files; caching them again could show an old version after an update.
if (!isAndroidApp()) registerSW({ immediate: true });
listenForBackButton();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
