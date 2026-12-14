import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { startCloudSync } from './services/cloudSync';

// Se prende antes de mostrar la app, para enterarse de cada dato que se guarde (copia en la nube).
startCloudSync();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Cuando se publica una versión nueva, el service worker la instala en segundo plano.
// Al tomar el control, recargamos una vez para que se vea de inmediato (sin abrir la app dos veces).
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  });
}
