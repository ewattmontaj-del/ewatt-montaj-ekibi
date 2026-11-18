// Avatar yardımcıları.
// Kural: yalnızca kullanıcının kendi yüklediği fotoğraf (data URL) gösterilir.
// Eski kayıtlardaki hazır avatar adresleri (Unsplash URL'leri, /avatars/... yolları)
// fotoğraf sayılmaz; bu durumda baş harf dairesi gösterilir.

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
export const AVATAR_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Yalnızca yükleme ile oluşan jpeg/png/webp data URL'leri gerçek fotoğraf kabul edilir. */
export function isUploadedAvatar(avatar?: string | null): boolean {
  if (typeof avatar !== 'string') return false;
  return /^data:image\/(?:jpeg|png|webp);base64,/i.test(avatar.trim());
}

/** "Bedirhan Mahmoud" -> "BM"; ad yoksa e-postanın ilk harfi. */
export function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || '').trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    const letters =
      parts.length === 1
        ? parts[0].slice(0, 2)
        : parts[0].charAt(0) + parts[parts.length - 1].charAt(0);
    return letters.toLocaleUpperCase('tr-TR');
  }
  const mail = (email || '').trim();
  return mail ? mail.charAt(0).toLocaleUpperCase('tr-TR') : '?';
}

/** Geçersizse Türkçe hata mesajı, geçerliyse null döner. */
export function validateAvatarFile(file: File): string | null {
  if (file.size > MAX_AVATAR_BYTES) {
    return 'Fotoğraf en fazla 2 MB olabilir.';
  }
  if (!AVATAR_ACCEPTED_TYPES.includes(file.type)) {
    return 'Yalnızca JPG, PNG veya WEBP formatında fotoğraf yükleyebilirsiniz.';
  }
  return null;
}
