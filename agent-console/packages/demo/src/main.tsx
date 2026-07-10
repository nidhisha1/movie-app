import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@agent-console/ui/styles.css';
import './app.css';
import App from './App';

document.documentElement.dataset.theme ??= 'dark';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
