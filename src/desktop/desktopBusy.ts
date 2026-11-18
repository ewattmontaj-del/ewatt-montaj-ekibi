import { getDesktopApi } from './desktopBridge';

// Masaüstü uygulamasında otomatik güncelleme yeniden başlatmasının aktif bir
// stok/satış/fiş işlemini bölmemesi için "meşgul" durumunu izler.
//
// Meşgul sayılan durumlar:
//  - Açık bir modal/pencere (stok formu, satış formu, fiş önizlemesi vb.)
//  - Devam eden yazma isteği (POST/PUT/PATCH/DELETE; kayıt sürüyor)
//  - Açık fiş/yazdırma penceresi
//
// İş mantığına dokunmadan yalnızca gözlem yapar.

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let installed = false;
let openModal = false;
let openWindows = 0;
let inFlightMutations = 0;
let lastBusy: boolean | null = null;
let pushScheduled = false;

function computeBusy(): boolean {
  return openModal || openWindows > 0 || inFlightMutations > 0;
}

function pushBusy(): void {
  const busy = computeBusy();
  if (busy === lastBusy) return;
  lastBusy = busy;
  getDesktopApi()?.setBusy(busy);
}

function schedulePush(): void {
  if (pushScheduled) return;
  pushScheduled = true;
  window.setTimeout(() => {
    pushScheduled = false;
    pushBusy();
  }, 50);
}

function isVisible(element: Element): boolean {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  const style = window.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function detectOpenModal(): boolean {
  const dialogs = document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
  for (const element of Array.from(dialogs)) {
    if (isVisible(element)) return true;
  }
  // Projedeki bazı modallar role="dialog" kullanmıyor; tam ekran kaplama
  // sınıfından da yakalanır.
  const overlays = document.querySelectorAll('[class*="fixed inset-0"]');
  for (const element of Array.from(overlays)) {
    if (isVisible(element)) return true;
  }
  return false;
}

function refreshModalState(): void {
  const next = detectOpenModal();
  if (next === openModal) return;
  openModal = next;
  schedulePush();
}

function wrapFetch(): void {
  const originalFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    let method = init?.method;
    if (!method) {
      if (typeof Request !== 'undefined' && input instanceof Request) {
        method = input.method;
      } else {
        method = 'GET';
      }
    }

    if (!MUTATING_METHODS.has(String(method).toUpperCase())) {
      return originalFetch(input, init);
    }

    inFlightMutations += 1;
    schedulePush();

    let request: Promise<Response>;
    try {
      request = originalFetch(input, init);
    } catch (error) {
      inFlightMutations = Math.max(0, inFlightMutations - 1);
      schedulePush();
      throw error;
    }

    return request.finally(() => {
      inFlightMutations = Math.max(0, inFlightMutations - 1);
      schedulePush();
    });
  }) as typeof window.fetch;
}

function wrapWindowOpen(): void {
  const originalOpen = window.open.bind(window);
  window.open = ((...args: Parameters<typeof window.open>) => {
    const opened = originalOpen(...args);
    if (opened) {
      openWindows += 1;
      schedulePush();
      const timer = window.setInterval(() => {
        if (opened.closed) {
          window.clearInterval(timer);
          openWindows = Math.max(0, openWindows - 1);
          schedulePush();
        }
      }, 750);
    }
    return opened;
  }) as typeof window.open;
}

/**
 * Masaüstü meşguliyet izleyicisini başlatır. Tarayıcıda çalışırken hiçbir şey
 * yapmaz. Uygulama açılışında bir kez çağrılmalıdır.
 */
export function installDesktopBusyWatcher(): void {
  if (installed) return;
  if (typeof window === 'undefined' || !getDesktopApi()) return;
  installed = true;

  wrapFetch();
  wrapWindowOpen();

  const observer = new MutationObserver(() => refreshModalState());
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['role', 'aria-modal'],
  });

  window.addEventListener('beforeunload', () => {
    getDesktopApi()?.setBusy(false);
  });

  refreshModalState();
  pushBusy();
}
