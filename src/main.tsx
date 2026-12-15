import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';
import './styles/palettes.css';
import './styles/theme-identities.css';
import './styles/immersive-workspace.css';
import './styles/immersive-industrial.css';
import './styles/frosted.css';
import './styles/signature-themes.css';
import './styles/chart-tuning.css';
import '@fontsource/doto/latin-900.css';
import './styles/motion.css';
import './styles/materials.css';
import './styles/materials-components.css';
import './styles/typography.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element missing');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
