import { createRoot } from 'react-dom/client';
import { listenForBackButton } from './lib/backButton';
import { isPackagedApp } from './lib/onDevice';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// The packaged apps already hold their files; caching them again could show an old version after an update.
if (!isPackagedApp()) registerSW({ immediate: true });
listenForBackButton();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
