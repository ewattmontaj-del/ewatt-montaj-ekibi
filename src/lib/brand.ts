/**
 * Tek kurumsal EWatt logosu.
 *
 * Header, giriş ekranı, fişler, PDF'ler, etiketler ve bildirimler dahil
 * uygulamanın tamamı yalnızca bu kaynağı kullanır. Yeni/eski logo kopyası
 * eklenmemelidir; ikonlar da bu dosyadan üretilir.
 */

/** Vite base (GitHub Pages alt yolu dahil) ile uyumlu public asset yolu. */
const withBase = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

export const EWATT_LOGO_SRC = withBase('ewatt-logo.png');

/** Yazısız, kutusuz/şeffaf araba + şarj fişi simgesi (header ve favicon için). */
export const EWATT_SYMBOL_SRC = withBase('ewatt-symbol.png');

/** PWA / tarayıcı bildirimleri için aynı logodan üretilen uygulama ikonu. */
export const EWATT_APP_ICON_SRC = withBase('icon-192.png');

/**
 * Orijinal arabalı EWatt amblemi (yeşil araba + şarj fişi).
 * Etiket şablonlarında bu dosyanın Base64 hali gömülü olarak kullanılır.
 */
export const EWATT_SMALL_LABEL_LOGO_SRC = withBase('ewatt-small-label-logo.png');
