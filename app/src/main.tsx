import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import '@fontsource/jua';
import '@fontsource-variable/noto-sans-kr';
import './mobile.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
