import { createRoot } from 'react-dom/client';
import './estilos.css';
import { App } from './App';
import { iniciar } from './tienda';

createRoot(document.getElementById('raiz')!).render(<App />);
// El celular que hace de lector no guarda nada ni abre la tienda.
if (!location.hash.startsWith('#escaner=')) { void iniciar(); void navigator.serviceWorker?.register('/sw.js'); }
void navigator.storage?.persist?.();
