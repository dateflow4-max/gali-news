import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Ignore Vite dev HMR socket rejections when preview proxies block or close WebSockets
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  if (
    reason instanceof Error &&
    reason.message === 'WebSocket closed without opened.'
  ) {
    event.preventDefault();
  }
});

createRoot(document.getElementById('root')!).render(<App />);
