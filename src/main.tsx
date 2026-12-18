import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const AdminCenterRoute = lazy(() => import('./components/admin/AdminCenterRoute'));
const isAdminCenter = /^\/admin\/?$/.test(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {isAdminCenter ? (
        <Suspense fallback={<p role="status">Chargement de l’espace administrateur…</p>}>
          <AdminCenterRoute />
        </Suspense>
      ) : <App />}
    </ErrorBoundary>
  </StrictMode>
);
