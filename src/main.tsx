import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './style.css';

// The original build wrapped <App /> in FileRouter from '@instinct/files' (a platform-specific
// package). App reads window.location.hash directly, so a plain render works the same.
createRoot(document.getElementById('root')!).render(<App />);
