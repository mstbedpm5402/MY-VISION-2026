import './index.css';
import { installClaudeRuntime, mountRoleSwitcher } from './runtime/claudeRuntime';

// Install runtime bridge before Academy core initializes
installClaudeRuntime();
mountRoleSwitcher();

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
