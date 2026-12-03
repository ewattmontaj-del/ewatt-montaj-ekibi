import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CheckCheck, Zap } from 'lucide-react';
import {
  AppNotificationType,
  getAppNotifications,
  getUnreadCount,
  markAllRead,
  onAppNotificationsChange,
  startNotificationSync,
} from '../lib/appNotifications';
import { formatDateTimeTR } from '../utils/dateFormat';
import { testBildirimGonder } from '../../utils/bildirim';

const TYPE_META: Record<AppNotificationType, { label: string; dot: string }> = {
  record: { label: 'Kayıt', dot: 'bg-[#2ED9A0]' },
  status: { label: 'Durum', dot: 'bg-[#2D9CDB]' },
  stock: { label: 'Stok', dot: 'bg-amber-400' },
  correction: { label: 'Düzeltme', dot: 'bg-fuchsia-400' },
  order: { label: 'Sipariş', dot: 'bg-[#5EBE2F]' },
};

function formatTime(value: string): string {
  return formatDateTimeTR(value, value);
}

interface NotificationBellProps {
  /** Dizgi hesabında üst zil gizlidir; yine de filtreyi tek noktada tutar. */
  dizgiOnly?: boolean;
}

/** Üst bardaki zil ikonu, okunmamış sayacı ve son bildirimler paneli. */
export const NotificationBell: React.FC<NotificationBellProps> = ({ dizgiOnly = false }) => {
  const scope = dizgiOnly ? ('dizgi' as const) : undefined;
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  const [testDurum, setTestDurum] = useState('');
  const [testGonderiliyor, setTestGonderiliyor] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const off = onAppNotificationsChange(() => setVersion((v) => v + 1));
    const stopSync = startNotificationSync();
    return () => {
      off();
      stopSync();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const notifications = useMemo(() => {
    void version;
    return getAppNotifications(scope).slice(0, 20);
  }, [version, scope]);

  const unread = useMemo(() => {
    void version;
    return getUnreadCount(scope);
  }, [version, scope]);

  /** Sunucuya gerçek test isteği atar; yanıtı popup içinde gösterir. */
  const handleTest = async () => {
    if (testGonderiliyor) return;
    setTestGonderiliyor(true);
    setTestDurum('Gönderiliyor…');
    const result = await testBildirimGonder();
    setTestDurum(
      result.ok
        ? `Gönderildi${typeof result.recipients === 'number' ? ` · ${result.recipients} alıcı` : ''}${result.notice ? ` · ${result.notice}` : ''}. Cihazınıza düşmelidir.`
        : `Hata: ${result.error || 'bilinmeyen hata'}`
    );
    setTestGonderiliyor(false);
  };

  return (
    <div ref={containerRef} className="shrink-0 relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Bildirimler"
        aria-label={`Bildirimler${unread > 0 ? `, ${unread} okunmamış` : ''}`}
        className="relative p-1.5 sm:px-2.5 sm:py-2 rounded-xl border border-[#2D9CDB]/40 bg-[#0e1b33] hover:bg-[#152a4e] text-[#2ED9A0] transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
        {unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center border-2 border-[#13233F]">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-[4.5rem] w-auto max-w-[calc(100vw-1.5rem)] max-h-[min(70vh,calc(100dvh-6rem))] overflow-y-auto neon-glow-card rounded-2xl z-50 shadow-2xl border border-slate-700 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:left-auto sm:mt-2 sm:w-[min(22rem,calc(100vw-2rem))] sm:max-w-none sm:max-h-[min(70vh,calc(100dvh-5rem))]">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-700 bg-[#0e1b33]">
            <div className="flex min-w-0 items-center gap-2">
              <Bell className="w-4 h-4 shrink-0 text-[#2D9CDB]" />
              <span className="text-sm font-black text-white">Bildirimler</span>
              {unread > 0 && (
                <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-300 text-[10px] font-black">
                  {unread} yeni
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => void handleTest()}
                disabled={testGonderiliyor}
                title="Sunucuya test bildirimi gönder"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-[#2D9CDB] hover:bg-[#2D9CDB]/10 disabled:opacity-50 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                {testGonderiliyor ? 'Gönderiliyor…' : 'Test Bildirimi Gönder'}
              </button>
              {unread > 0 && (
                <button
                  onClick={() => markAllRead(scope)}
                  title="Tümünü okundu işaretle"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-[#2ED9A0] hover:bg-[#2ED9A0]/10"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Tümünü okundu yap
                </button>
              )}
            </div>
          </div>

          {testDurum && (
            <div className="px-3.5 py-1.5 text-[11px] text-[#2ED9A0] bg-[#2ED9A0]/5 border-b border-slate-800">
              {testDurum}
            </div>
          )}

          {notifications.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-gray-400">
              Henüz bildirim yok. Yeni kayıt, durum değişikliği ve stok işlemleri burada görünür.
            </div>
          ) : (
            <div className="max-h-none overflow-visible divide-y divide-slate-800 sm:max-h-80 sm:overflow-y-auto">
              {notifications.map((n) => {
                const meta = TYPE_META[n.type] || TYPE_META.record;
                return (
                  <div
                    key={n.id}
                    className={`px-3.5 py-2.5 ${n.read ? 'opacity-70' : 'bg-[#2D9CDB]/5'}`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${meta.dot}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-white truncate">{n.title}</span>
                          <span className="text-[10px] text-gray-500 shrink-0">{formatTime(n.createdAt)}</span>
                        </div>
                        <div className="text-[11px] text-gray-300 mt-0.5 break-words">{n.body}</div>
                        <div className="text-[10px] text-gray-500 mt-1 flex items-center gap-2">
                          <span className="font-bold uppercase tracking-wide">{meta.label}</span>
                          {n.actor && <span>• {n.actor}</span>}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
