import '@murya/commun/vieux-navigateurs'; // en premier : complète le navigateur avant tout le reste
import { createRoot } from 'react-dom/client';
import '@murya/commun/theme.css';
import './styles.css';
import { App } from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Ouverture } from './ui/Ouverture';
import { startPressFeedback } from './ui/press';

startPressFeedback();

createRoot(document.getElementById('app')!).render(
  <>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
    <Ouverture />
  </>,
);

// Service worker : garde l'interface en cache pour ouvrir l'app sans réseau (seulement en ligne,
// pas en développement local où il gênerait les rechargements).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
