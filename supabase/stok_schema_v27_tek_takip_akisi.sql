-- supabase/stok_schema_v27_tek_takip_akisi.sql
-- EWatt Kart Dizgi & Üretim: TEK TAKİP NO / TEK KAYIT akışı.
--
-- Amaç:
--   * Bir üretim talebi SMD Dizgi → DIP Ara Stok → DIP Dizgi → Kalite Kontrol
--     → Hazır Kart Stoğu aşamalarından geçerken AYNI `takip_kodu` ve AYNI
--     `public_token` (dolayısıyla aynı `?dizgi=...` linki) kullanılır.
--   * DIP ara stoktan kısmi karşılama olsa bile ikinci bir DZ-xxxxx kaydı
--     açılmaz; kalan üretim aynı kayıt altında ilerler.
--   * `smd_ara_stokta` artık terminal değildir; aynı kayıt "DIP Dizgiyi
--     Başlat" adımıyla `dip_devredildi` aşamasına geçer.
--
-- Yeni kolon:
--   stok_kart_dizgi.ara_stok_karsilanan_adet
--     Üretim talebi oluşturulurken mevcut DIP ara stoktan karşılanan adet.
--     Bu kısım SMD'ye tekrar girmez; SMD tamamlandığında yalnızca kalan adet
--     ara stoğa eklenir ve DIP başlarken yalnızca o kısım bakiyeden düşülür.
--
-- Ön koşul: v16, v17, v18/v19, v20, v21, v23 ve v26 uygulanmış olmalı.
-- Supabase SQL Editor'da bir kez çalıştırın. Canlıya otomatik uygulanmaz.

-- ------------------------------------------------------------- 1) YENİ KOLON

alter table public.stok_kart_dizgi
  add column if not exists ara_stok_karsilanan_adet integer not null default 0;

comment on column public.stok_kart_dizgi.ara_stok_karsilanan_adet is
  'Üretim talebi oluşturulurken mevcut DIP ara stoktan karşılanan adet; SMD ve DIP başlangıcında bu kısım tekrar işlenmez.';

-- ------------------------------------------- 2) TEK AKIŞ AŞAMA SIRASI

-- `smd_ara_stokta` terminal (7) değil; SMD ile DIP arasında (3) yer alır.
create or replace function public.stok_dizgi_asama_sirasi(p_durum text)
returns integer
language plpgsql
immutable
set search_path = public
as $$
begin
  return case p_durum
    when 'gonderildi'        then 0
    when 'smd_teslim_alindi' then 1
    when 'smd_diziliyor'     then 2
    when 'smd_ara_stokta'    then 3
    when 'dip_devredildi'    then 4
    when 'dip_diziliyor'     then 5
    when 'ewatt_devredildi'  then 6
    when 'stok_onaylandi'    then 7
    else -1
  end;
end;
$$;

-- --------------------------------- 3) DIŞ LİNK: AYNI KAYIT İLE İLERLETME (KISMİ DIP BAŞLANGIÇ DESTEKLİ)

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

-- Eski grant'i temizle (varsa)
revoke all on function public.stok_dizgi_public_update(text, text, text) from public, anon, authenticated;

-- Doğru imzayla yeniden grant et (p_adet integer eklendi)
grant execute on function public.stok_dizgi_public_update(text, text, text, integer)
  to anon, authenticated, service_role;

-- ------------------------------ 4) SMD TAMAMLAMA: YALNIZCA SMD KISMI ARA STOK

create or replace function public.stok_dizgi_smd_tamamla(
  p_token text,
  p_secenek text,
  p_not text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kayit public.stok_kart_dizgi%rowtype;
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_secenek text := lower(btrim(coalesce(p_secenek, '')));
  v_yapan text;
  v_durum text;
  v_aciklama text;
  v_smd_adet integer;
begin
  if p_token is null or btrim(p_token) = '' then
    raise exception 'Takip linki geçersiz.';
  end if;

  -- Dış link (anon), stok admini veya onaylı dizgi atölyesi ilerletebilir.
  -- QC onayı ve ara stoktan çekme yalnızca admin'de kalır.
  if auth.uid() is not null
     and not public.ewatt_is_stok_admin_user()
     and not public.ewatt_is_dizgi_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  if v_secenek not in ('direkt', 'ara_stok') then
    raise exception 'Geçersiz SMD tamamlama seçeneği.';
  end if;

  select * into v_kayit
    from public.stok_kart_dizgi
   where public_token = btrim(p_token)
   for update;

  if not found then
    raise exception 'Takip linki geçersiz.';
  end if;

  if v_kayit.durum <> 'smd_diziliyor' then
    raise exception 'Bu iş paketi SMD tamamlama için uygun durumda değil.';
  end if;

  v_yapan := coalesce(nullif(btrim(v_kayit.firma_sorumlu), ''), 'Dizgi Süreci');

  -- Talebin ara stoktan karşılanan kısmı daha önce düşüldü; SMD hattından
  -- yalnızca kalan adet çıkar. Böylece aynı miktar iki kez ara stoğa girmez.
  v_smd_adet := greatest(0, v_kayit.adet - coalesce(v_kayit.ara_stok_karsilanan_adet, 0));

  if v_secenek = 'direkt' then
    v_durum := 'dip_devredildi';
    v_aciklama := coalesce(v_not, 'SMD tamamlandı; tüm adet doğrudan DIP dizgiye devredildi.');
  else
    v_durum := 'smd_ara_stokta';
    v_aciklama := coalesce(
      v_not,
      format('SMD tamamlandı; %s adet DIP ara stoğa alındı.', v_smd_adet)
    );

    if v_smd_adet > 0 then
      insert into public.stok_dizgi_ara_stok (
        part_id, adet, son_takip_kodu, son_dizgi_id, aciklama, olusturan, created_at, updated_at
      ) values (
        v_kayit.part_id, v_smd_adet, v_kayit.takip_kodu, v_kayit.id,
        v_aciklama, v_yapan, now(), now()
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
        v_kayit.part_id, v_smd_adet, 'smd_tamamlandi',
        v_kayit.takip_kodu, v_kayit.id, v_yapan
      );
    end if;
  end if;

  update public.stok_kart_dizgi
     set durum = v_durum,
         firma_notu = coalesce(v_not, firma_notu),
         durum_gecmisi = coalesce(durum_gecmisi, '[]'::jsonb) || jsonb_build_array(
           jsonb_build_object(
             'zaman', now(),
             'asama', v_durum,
             'not', v_aciklama,
             'yapan', v_yapan
           )
         ),
         updated_at = now()
   where id = v_kayit.id;

  return public.stok_dizgi_public_get(btrim(p_token));
end;
$$;

revoke all on function public.stok_dizgi_smd_tamamla(text, text, text) from public;
grant execute on function public.stok_dizgi_smd_tamamla(text, text, text)
  to anon, authenticated, service_role;

-- ------------------------- 5) ÜRETİM TALEBİ: TEK KAYIT / TEK TAKİP NUMARASI

-- Eski v23 versiyonu (iki INSERT'li) varsa temizle
drop function if exists public.stok_dizgi_uretim_talebi(uuid, integer, text, text);

create or replace function public.stok_dizgi_uretim_talebi(
  p_part_id uuid,
  p_adet integer,
  p_firma_sorumlu text default 'DIP Dizgi',
  p_not text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ara_adet integer := 0;
  v_dip_adet integer;
  v_smd_adet integer;
  v_kalan integer;
  v_yapan text := coalesce(nullif(btrim(coalesce(p_firma_sorumlu, '')), ''), 'DIP Dizgi');
  v_not text := nullif(btrim(coalesce(p_not, '')), '');
  v_kayit public.stok_kart_dizgi%rowtype;
  v_ad text;
  v_kod text;
  v_baslangic text;
  v_gecmis jsonb;
begin
  if not public.ewatt_is_stok_admin_user() then
    raise exception 'Bu işlem için yalnızca admin yetkisi gereklidir.';
  end if;

  if p_adet is null or p_adet <= 0 then
    raise exception 'Talep adedi 0''dan büyük olmalıdır.';
  end if;

  -- Bakiye satırı kilitlenir: aynı karta gelen eşzamanlı talepler çakışmaz.
  select adet into v_ara_adet
    from public.stok_dizgi_ara_stok
   where part_id = p_part_id
   for update;

  if not found then
    v_ara_adet := 0;
  end if;

  v_ara_adet := greatest(0, coalesce(v_ara_adet, 0));
  v_dip_adet := least(p_adet, v_ara_adet);
  v_smd_adet := p_adet - v_dip_adet;
  v_kalan := v_ara_adet - v_dip_adet;

  -- Tamamı ara stoktan karşılanıyorsa doğrudan DIP aşamasından başlar.
  v_baslangic := case when v_smd_adet > 0 then 'gonderildi' else 'dip_devredildi' end;

  v_gecmis := jsonb_build_array(
    jsonb_build_object(
      'zaman', now(),
      'asama', v_baslangic,
      'not', coalesce(
        v_not,
        case
          when v_smd_adet > 0 and v_dip_adet > 0 then
            format('Üretim talebi: %s adet SMD dizgi; %s adet DIP ara stoktan karşılandı.', v_smd_adet, v_dip_adet)
          when v_smd_adet > 0 then
            format('Üretim talebi: %s adet SMD dizgi başlatıldı.', v_smd_adet)
          else
            format('Üretim talebi: tamamı (%s adet) DIP ara stoktan karşılandı.', v_dip_adet)
        end
      ),
      'yapan', v_yapan
    )
  );

  -- TEK insert: tüm süreç boyunca aynı takip kodu ve aynı public_token.
  insert into public.stok_kart_dizgi (
    part_id, adet, firma_sorumlu, durum, kaynak_ara_stok,
    ara_stok_karsilanan_adet, aciklama, durum_gecmisi
  ) values (
    p_part_id, p_adet, v_yapan, v_baslangic, v_dip_adet > 0,
    v_dip_adet, v_not, v_gecmis
  )
  returning * into v_kayit;

  -- Ara stoktan karşılanan kısım bakiyeden düşülür ve harekete yazılır.
  if v_dip_adet > 0 then
    update public.stok_dizgi_ara_stok
       set adet = v_kalan,
           aciklama = coalesce(v_not, aciklama),
           updated_at = now()
     where part_id = p_part_id;

    insert into public.stok_dizgi_ara_stok_hareketler (
      part_id, miktar, neden, takip_kodu, dizgi_id, olusturan
    ) values (
      p_part_id, -v_dip_adet, 'dipye_gonderildi',
      v_kayit.takip_kodu, v_kayit.id, v_yapan
    );
  end if;

  select p.ad, p.kod into v_ad, v_kod
    from public.stok_parts p where p.id = p_part_id;

  return jsonb_build_object(
    'id', v_kayit.id,
    'takip_kodu', v_kayit.takip_kodu,
    'public_token', v_kayit.public_token,
    'part_id', p_part_id,
    'part_ad', coalesce(v_ad, 'Parça'),
    'part_kod', v_kod,
    'adet', p_adet,
    'istenen_adet', p_adet,
    'dip_adet', v_dip_adet,
    'smd_adet', v_smd_adet,
    'kalan_ara_stok', v_kalan,
    'durum', v_baslangic,
    -- Geriye dönük uyumluluk: iki alan da aynı TEK takip kodunu döner.
    'dip_takip_kodu', case when v_dip_adet > 0 then v_kayit.takip_kodu else null end,
    'smd_takip_kodu', case when v_smd_adet > 0 then v_kayit.takip_kodu else null end
  );
end;
$$;

revoke all on function public.stok_dizgi_uretim_talebi(uuid, integer, text, text) from public, anon;
grant execute on function public.stok_dizgi_uretim_talebi(uuid, integer, text, text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
