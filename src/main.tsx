import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {UpdateNotification} from './components/UpdateNotification';
import {DesktopUpdateStatus} from './components/DesktopUpdateStatus';
import {installDesktopBusyWatcher} from './desktop/desktopBusy';
import './index.css';

// Masaüstü uygulamasında açık form / süren kayıt varken otomatik güncelleme
// yeniden başlatmasının ertelenmesi için meşguliyet izleyicisi.
installDesktopBusyWatcher();

createRoot(document.getElementById('root')!).render(
  <>
    {/* Masaüstü otomatik güncelleme çubuğu (tarayıcıda görünmez). */}
    <DesktopUpdateStatus />
    {/* Sürüm kontrolü her ekranda (müşteri takip + admin panel) çalışsın diye App dışında. */}
    <UpdateNotification />
    <App />
  </>
);
