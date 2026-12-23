import { createRoot } from 'react-dom/client'
import { HelmetProvider } from 'react-helmet-async'
import App from './App.tsx'
import './index.css'
import './i18n'
import './lib/install'   // vangt het 'installeer als app'-aanbod van de browser op
import { loadTheme } from './lib/wegi/theme'

loadTheme()   // kleuren van het gekozen thema (Beheer → Instellingen)

createRoot(document.getElementById("root")!).render(
  <HelmetProvider>
    <App />
  </HelmetProvider>
);
