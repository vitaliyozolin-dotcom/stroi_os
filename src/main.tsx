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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </StrictMode>,
);
