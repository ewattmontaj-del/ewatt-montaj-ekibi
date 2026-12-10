import React from 'react';
import { ImagePlus, Trash2, X } from 'lucide-react';

export async function compressProductImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Lütfen geçerli bir resim dosyası seçin.');
  const dataUrl = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result || ''));
    r.onerror = () => rej(new Error('Dosya okunamadı.'));
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const el = new Image();
    el.onload = () => res(el);
    el.onerror = () => rej(new Error('Görsel yüklenemedi.'));
    el.src = dataUrl;
  });
  const m = 480;
  let w = img.width || m, h = img.height || m;
  if (w > m || h > m) {
    if (w >= h) { h = Math.round((h * m) / w); w = m; }
    else { w = Math.round((w * m) / h); h = m; }
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const wp = c.toDataURL('image/webp', 0.82);
  return wp.startsWith('data:image/webp') ? wp : c.toDataURL('image/jpeg', 0.82);
}

export const ImageFieldControl: React.FC<{
  label: string; value: string | null; onChange: (v: string | null) => void; onError: (m: string) => void;
}> => ({ label, value, onChange, onError }) => {
  const ref = React.useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = React.useState(false);
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    setBusy(true);
    try { onChange(await compressProductImage(f)); } catch (err: any) { onError(err?.message || 'Fotoğraf hşlenemedi.'); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-xl border border-[#2D9CDB]/30 bg-[#0e1b33]/70 p-3">
      <div className="text-xs font-bold text-gray-200 mb-2">{label}</div>
      <div className="flex items-center gap-3">
        <div className="w-16 h-16 rounded-xl border border-[#2D9CDB]/30 bg-white flex items-center justify-center overflow-hidden shrink-0">
          {value ? <img src={value} alt={label} className="w-full h-full object-contain p-1" /> : <ImagePlus className="w-6 h-6 text-gray-400" />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={ref} type="file" accept="image/*" onChange={onFile} className="hidden" />
          <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#2D9CDB]/20 text-[#7dd3fc] border border-[#2D9CDB]/40 hover:bg-[#2D9CDB]/30 inline-flex items-center gap-1.5">
            <ImagePlus className="w-3.5 h-3.5" />{busy ? 'Hazırlanıyor...' : value ? 'Fotoğrafı Değiştir' : 'Fotoğraf Yükle'}
          </button>
          {value && (
            <button type="button" onClick={() => onChange(null)} className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-red-300 border border-red-500/30 hover:bg-red-950/40 inline-flex items-center gap-1">
              <Trash2 className="w-3.5 h-3.5" /> Kaldır
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const ImagePreviewLightbox: React.FC<{ src: string | null; title: string; onClose: () => void }> = ({ src, title, onClose }) => {
  if (!src) return null;
  return (
    <div onClick={onClose} className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div onClick={(e) => e.stopPropagation()} className="relative max-w-md w-full rounded-2xl border border-['#2D9CDB']/40 bg-['#0b1528'] p-4 shadow-2xl">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="font-bold text-white text-sm truncate">{title}</div>
          <button type="button" onClose={onClose} onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10"><X className="w-4 h-4" /></button>
        </div>
        <div className="rounded-xl bg-white p-3 flex items-center justify-center max-h-[70vh] overflow-hidden">
          <img src={src} alt={title} className="max-h-[62vh] w-auto object-contain" />
        </div>
      </div>
    </div>
  );
};
