-- supabase/stok_schema_v28_kismi_dip_baslat.sql
-- EWatt Kart Dizgi & Üretim: KISMİ DIP BAŞLANGIÇ DESTEĞİ.
--
-- Amaç:
--   * Dış linkten (`?dizgi=...`) DIP Ara Stokta (`smd_ara_stokta`) aşamasındaki
--     paket "DIP Dizgiyi Başlat" butonuyla ilerletilirken, kullanıcının
--     **kısmi adet** seçebilmesini sağlar.
--   * Seçilen adet = paket adedi: mevcut kayıt aynen `dip_devredildi` aşamasına geçer.
--   * Seçilen adet < paket adedi (kısmi):
--     - Mevcut kayıt seçilen adetle `dip_devredildi` aşamasına ilerler.
--     - Kalan adet `stok_dizgi_ara_stok` bakiyesine eklenir.
--     - Her iki hareket de `stok_dizgi_ara_stok_hareketler` tablosuna işlenir.
--     - Kullanıcıya "Kısmi DIP başlangıcı: X adet DIP'e alındı, Y adet DIP Ara Stokta bırakıldı" notu gösterilir.
--   * Yeni `p_adet` parametresi (opsiyonel) `stok_dizgi_public_update` RPC'sine eklendi.
--
-- Ön koşul: v27 (`stok_schema_v27_tek_takip_akisi.sql`) uygulanmış olmalı.
-- Supabase SQL Editor'da bir kez çalıştırın. Canlıya otomatik uygulanmaz.

-- ------------------------------------------------------------- 1) GÜNCELLENEN RPC: stok_dizgi_public_update
-- `p_adet integer default null` parametresi eklendi.
-- Kısmi DIP başlangıcı mantığı `smd_ara_stokta` → `dip_devredildi` geçişinde çalışır.

create or replace function public.stok_dizgi_public_update(
  p_token text,
  p_durum text,
  p_not text default null,
  p_adet integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_ara public.stok_dizgi_ara_stok%rowtype;
  v_mevcut_sira integer;
  v_hedef_sira integer;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_smd_adet integer;
  v_yapan text;
  v_secilen_adet integer;
  v_kalan_adet integer;
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki geçersiz.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where public_token = btrim(p_token)
   for update;

  if not found then
    raise exception 'Takip linki geçersiz.';
  end if;

  -- EWatt'a devredildikten (veya QC onaylandıktan) sonra dış link salt okunur.
  if public.stok_dizgi_asama_sirasi(v_kayit.durum) >=
     public.stok_dizgi_asama_sirasi('ewatt_devredildi') then
    raise exception 'Dizgi tamamlandı ve EWatt Şarj Montaj Ekibine devredildi. Bu link salt okunur.';
  end if;

  if p_durum not in (
    'smd_teslim_alindi', 'smd_diziliyor', 'dip_devredildi',
    'dip_diziliyor', 'ewatt_devredildi'
  ) then
    raise exception 'Bu aşama dış linkten değiştirilemez: %', coalesce(p_durum, 'boş');
  end if;

  v_mevcut_sira := public.stok_dizgi_asama_sirasi(v_kayit.durum);
  v_hedef_sira := public.stok_dizgi_asama_sirasi(p_durum);

  -- Aynı durum tekrar gönderilirse kayıt değişmeden döner (çift tık güvenli).
  if v_hedef_sira = v_mevcut_sira then
    return public.stok_dizgi_public_get(btrim(p_token));
  end if;

  -- SMD tamamlandıktan sonra SMD adımlarına geri dönülemez.
  if v_mevcut_sira >= public.stok_dizgi_asama_sirasi('smd_ara_stokta')
     and v_hedef_sira <= public.stok_dizgi_asama_sirasi('smd_diziliyor') then
    raise exception 'SMD aşaması tamamlandı; SMD adımlarına geri dönülemez.';
  end if;

  -- Tek akışta dış linkten izin verilen kesin geçişler.
  if not (
       (v_kayit.durum = 'gonderildi'       and p_durum = 'smd_teslim_alindi')
    or (v_kayit.durum = 'smd_teslim_alindi' and p_durum = 'smd_diziliyor')
    or (v_kayit.durum = 'smd_ara_stokta'    and p_durum = 'dip_devredildi')
    or (v_kayit.durum = 'dip_devredildi'    and p_durum in ('dip_diziliyor', 'ewatt_devredildi'))
    or (v_kayit.durum = 'dip_diziliyor'     and p_durum = 'ewatt_devredildi')
  ) then
    raise exception 'Aşamalar sırayla ilerletilmelidir. Mevcut: %, istenen: %',
      coalesce(v_kayit.durum, 'boş'), coalesce(p_durum, 'boş');
  end if;

  v_yapan := coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci');

  -- KISMİ DIP BAŞLANGIÇ MANTIĞI:
  -- smd_ara_stokta → dip_devredildi geçişinde p_adet verilirse ve p_adet < mevcut adet ise:
  -- * Mevcut kayıt seçilen adetle dip_devredildi aşamasına gider
  -- * Kalan adet DIP Ara Stoğuna (stok_dizgi_ara_stok) eklenir
  -- * Her iki hareket de hareket geçmişine işlenir
  if v_kayit.durum = 'smd_ara_stokta' and p_durum = 'dip_devredildi' then
    v_smd_adet := greatest(
      0,
      v_kayit.adet - coalesce(v_kayit.ara_stok_karsilanan_adet, 0)
    );

    -- Seçilen adet: parametre verildiyse ve geçerliyse onu, yoksa tam adet kullan
    if p_adet is not null and p_adet > 0 and p_adet <= v_kayit.adet then
      v_secilen_adet := p_adet;
    else
      v_secilen_adet := v_kayit.adet;
    end if;

    v_kalan_adet := v_kayit.adet - v_secilen_adet;

    -- Seçilen adetin SMD'den gelen kısmı bakiyeden düşülür
    if v_secilen_adet > v_kayit.ara_stok_karsilanan_adet then
      v_smd_adet := v_secilen_adet - v_kayit.ara_stok_karsilanan_adet;
    else
      v_smd_adet := 0;
    end if;

    if v_smd_adet > 0 then
      select * into v_ara
        from public.stok_dizgi_ara_stok
       where part_id = v_kayit.part_id
       for update;

      if not found then
        raise exception 'Bu paket için DIP ara stok bakiyesi bulunamadı.';
      end if;

      if v_ara.adet < v_smd_adet then
        raise exception 'DIP ara stok bakiyesi yetersiz. Beklenen: %, mevcut: %',
          v_smd_adet, v_ara.adet;
      end if;

      update public.stok_dizgi_ara_stok
         set adet = adet - v_smd_adet,
             updated_at = now()
       where part_id = v_kayit.part_id;

      insert into public.stok_dizgi_ara_stok_hareketler (
        part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
      ) values (
        v_kayit.part_id, -v_smd_adet, 'dipye_gonderildi',
        v_kayit.takip_kodu, v_kayit.id, v_yapan
      );
    end if;

    -- Kısmi başlangıç ise kalan adet ara stoğa geri döner
    if v_kalan_adet > 0 then
      insert into public.stok_dizgi_ara_stok (
        part_id, adet, son_takip_kodu, son_dizgi_id, aciklama, olusturan, created_at, updated_at
      ) values (
        v_kayit.part_id, v_kalan_adet, v_kayit.takip_kodu, v_kayit.id,
        format('Kısmi DIP başlangıcı: %s adet DIP''e alındı, %s adet DIP Ara Stokta bırakıldı.', v_secilen_adet, v_kalan_adet),
        v_yapan, now(), now()
      )
      on conflict (part_id) do update set
        adet = public.stok_dizgi_ara_stok.adet + excluded.adet,
        son_takip_kodu = excluded.son_takip_kodu,
        son_dizgi_id = excluded.son_dizgi_id,
        aciklama = excluded.aciklama,
        olusturan = excluded.olusturan,
        updated_at = now();

      insert into public.stok_dizgi_ara_stok_hareketler (
        part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
      ) values (
        v_kayit.part_id, v_kalan_adet, 'smd_tamamlandi',
        v_kayit.takip_kodu, v_kayit.id, v_yapan
      );

      -- Mevcut kaydın adedini seçilen adete güncelle
      update public.stok_kart_dizgi
         set adet = v_secilen_adet,
             updated_at = now()
       where id = v_kayit.id;
    end if;
  end if;

  update public.stok_kart_dizgi
     set durum = p_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(v_kayit.durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', p_durum,
             'not', v_not,
             'yapan', v_yapan
           )
         ),
         completed_at = case when p_durum = 'ewatt_devredildi' then now() else v_kayit.completed_at end,
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

revoke all on function public.stok_dizgi_public_update(text, text, text, integer) from public;
grant execute on function public.stok_dizgi_public_update(text, text, text, integer)
  to anon, authenticated, service_role;

notify pgrst, 'reload schema';