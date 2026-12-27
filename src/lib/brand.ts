/**
 * Tek kurumsal EWatt logosu.
 *
 * Header, giriş ekranı, fişler, PDF'ler, etiketler ve bildirimler dahil
 * uygulamanın tamamı yalnızca bu kaynağı kullanır. Yeni/eski logo kopyası
 * eklenmemelidir; ikonlar da bu dosyadan üretilir.
 */

/** Vite base (GitHub Pages alt yolu dahil) ile uyumlu public asset yolu. */
const withBase = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

export const EWATT_LOGO_SRC = withBase('ewatt-clean-logo.png');

/** PWA / tarayıcı bildirimleri için aynı logodan üretilen uygulama ikonu. */
export const EWATT_APP_ICON_SRC = withBase('icon-192.png');

/**
 * Etiket şablonlarında kullanılan temiz EWatt logosu.
 * Etiketler bu dosyanın Base64 halini gömülü olarak kullanır.
 */
export const EWATT_SMALL_LABEL_LOGO_SRC = withBase('ewatt-clean-logo.png');
