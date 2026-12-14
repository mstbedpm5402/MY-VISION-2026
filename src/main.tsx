import './index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { testConnection } from './firebase';
import { installClaudeRuntime, mountRoleSwitcher } from './runtime/claudeRuntime';

// Validate Cloud Firestore connectivity on startup
void testConnection();

// Install runtime bridge before Academy core initializes
installClaudeRuntime();
mountRoleSwitcher();

// Mount React ErrorBoundary portal if host element is present
const portalEl = document.getElementById('llva-react-root');
if (portalEl) {
  createRoot(portalEl).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

// Keep stacked responsive table data-labels synchronized
new MutationObserver(() => {
  for (const c of document.querySelectorAll<HTMLTableCellElement>('.stack td:not([data-l])')) {
    let i = 0;
    let p = c.previousElementSibling as HTMLTableCellElement | null;
    while (p) {
      i += p.colSpan || 1;
      p = p.previousElementSibling as HTMLTableCellElement | null;
    }
    const table = c.closest('table');
    c.dataset.l = table?.rows[0]?.cells[i]?.textContent || '';
  }
}).observe(document, { childList: true, subtree: true });

// Load and execute the Long Life Vision Academy application core
const script = document.createElement('script');
script.src = '/academy-core.js';
script.async = false;
document.body.appendChild(script);
