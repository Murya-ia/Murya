import '@murya/commun/vieux-navigateurs'; // en premier : complète le navigateur avant tout le reste
import { createRoot } from 'react-dom/client';
import '@murya/commun/theme.css';
import './styles.css';
import './doux.css';
import { App } from './App';
import { supabase } from './supabase';

// Mode démo (développement seulement, `?demo`) : données d'exemple, sans compte ni base.
// `?demo=bachir` ou `?demo=mariama` montre l'écran d'un membre qui n'est pas admin.
// La condition vaut toujours « faux » dans la version en ligne : ce code n'y est pas inclus.
async function start() {
  let client = supabase;
  if (import.meta.env.DEV) {
    const asked = new URLSearchParams(location.search).get('demo');
    if (asked !== null) sessionStorage.setItem('murya-demo', asked || 'awa');
    const name = sessionStorage.getItem('murya-demo');
    if (name) client = (await import('./demo/client')).createDemoClient(name);
  }
  createRoot(document.getElementById('app')!).render(<App client={client} />);
}

void start();
