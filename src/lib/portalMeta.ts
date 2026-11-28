/**
 * EWATT | DIZGI bağımsız portalı için adres ve HTML başlık uyarlaması.
 *
 * Tek bir index.html kullanıldığı için portal adresinde manifest, başlık,
 * tema rengi ve PWA etiketleri render edilmeden önce burada değiştirilir.
 * Ana uygulamanın meta değerleri portal dışındaki adreslerde korunur.
 */

const PORTAL_PATH = '/dizgi-portal';
const PORTAL_TITLE = 'EWATT | DIZGI';
const PORTAL_DESCRIPTION = 'EWATT | DIZGI — Fason dizgi atölyesi iş paketleri ve DIP ara stok takibi.';

export function isDizgiPortalLocation(location: { pathname: string; search: string } = window.location): boolean {
  const path = location.pathname.replace(/\/+$/, '');
  if (path === PORTAL_PATH || path.startsWith(`${PORTAL_PATH}/`)) return true;
  try {
    return new URLSearchParams(location.search).get('portal')?.trim().toLowerCase() === 'dizgi';
  } catch {
    return false;
  }
}

function setContent(selector: string, content: string): void {
  const element = document.head.querySelector<HTMLMetaElement>(selector);
  if (element) element.setAttribute('content', content);
}

/** Portal adresinde çağrılır; ana uygulama adreslerinde hiçbir şey değiştirmez. */
export function applyDizgiPortalMeta(): void {
  if (!isDizgiPortalLocation()) return;

  document.title = PORTAL_TITLE;
  document.documentElement.setAttribute('data-ewatt-portal', 'dizgi');
  // Ana uygulamanın koyu gövde stili portalda devre dışı kalır.
  document.documentElement.setAttribute('data-theme', 'light');

  setContent('meta[name="description"]', PORTAL_DESCRIPTION);
  setContent('meta[property="og:title"]', `${PORTAL_TITLE} — Fason Dizgi Atölyesi`);
  setContent('meta[property="og:description"]', PORTAL_DESCRIPTION);

  const manifest = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifest) manifest.setAttribute('href', '/manifest-dizgi.json');

  const themeColor = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.setAttribute('content', '#F6F8F6');

  setContent('meta[name="apple-mobile-web-app-title"]', PORTAL_TITLE);
  setContent('meta[name="apple-mobile-web-app-status-bar-style"]', 'default');

  const appleIcon = document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (appleIcon) appleIcon.setAttribute('href', '/dizgi-icon-180.png');

  document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]').forEach((icon) => {
    if (icon.getAttribute('sizes') === '32x32') {
      icon.setAttribute('href', '/dizgi-icon-32.png');
      icon.setAttribute('type', 'image/png');
    } else {
      icon.setAttribute('href', '/dizgi-icon.svg');
      icon.setAttribute('type', 'image/svg+xml');
    }
  });

  document.body.classList.remove('bg-[#0B132B]', 'text-slate-100');
  document.body.classList.add('bg-[#F6F8F6]', 'text-[#3A3A3A]');
}
