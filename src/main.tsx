import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import './styles.css';
import './dashboard-refinement.css';
import './mobile-app.css';
import './design-system.css';
import './project-sections.css';
import './workspace-theme.css';
import './variant-a.css';

// Consume the first activation hint before the router and StrictMode mount.
const offerTraining = window.location.pathname === '/' && window.location.hash === '#welcome-training';
if (offerTraining) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter><App offerTraining={offerTraining} /></BrowserRouter>
  </StrictMode>,
);
