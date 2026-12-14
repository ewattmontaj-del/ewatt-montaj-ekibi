-- supabase/test_v33_kismi_dip_aktarim.sql
-- v33 — Kısmi DIP aktarımı / aktarım bazlı KK için TEST dosyası.
--
-- ÖNEMLİ:
--   * Bu dosya CANLIDA ÇALIŞTIRILMAZ. Yalnızca güvenli bir test / staging
--     veritabanında, işlem (transaction) içinde çalıştırılıp ROLLBACK edilir.
--   * Tüm test verisi sentetiktir ve işlem sonunda geri alınır.
--   * Çalıştırmadan önce v17, v20, v23, v26, v27, v28 ve v33 uygulanmış olmalı.
--   * Supabase SQL Editor'da auth.role() genelde 'service_role' dönmez; admin
--     kontrollü RPC'ler için aşağıdaki set_config satırı açılır. Testi service_role
--     ile çalıştırıyorsanız bu satır gerekmez.
--
-- Beklenen sonuç: hata olmadan "TÜM v33 TESTLERİ GEÇTİ" NOTICE'i ve ROLLBACK.

begin;

-- Admin kontrollü RPC'ler için test bağlamı (gerekirse açın):
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

-- ---------------------------------------------------------------------------
-- Yardımcı: tek parça + ara stok + paket oluşturur ve id'lerini döndürür.
-- ---------------------------------------------------------------------------
create temporary table _v33_test_ids (
  ad text primary key,
  part_id uuid,
  dizgi_id uuid,
  token text
) on commit drop;

do $$
declare
  v_part uuid;
  v_dizgi public.stok_kart_dizgi%rowtype;
begin
  -- A) Tamamı SMD'den gelen, ara stoğa alınmış paket
  insert into public.stok_parts (ad, tur, stok)
  values ('TEST-V33-A-PCB', 'devre', 0)
  returning id into v_part;

  insert into public.stok_dizgi_ara_stok (part_id, adet, olusturan)
  values (v_part, 100, 'test');

  insert into public.stok_kart_dizgi
    (part_id, adet, firma_sorumlu, durum, ara_stok_karsilanan_adet, aciklama)
  values (v_part, 100, 'Test Dizgi', 'smd_ara_stokta', 0, 'test A')
  returning * into v_dizgi;

  insert into _v33_test_ids values ('A', v_part, v_dizgi.id, v_dizgi.public_token);

  -- B) Bir kısmı ara stoktan peşin karşılanmış paket (C = 20)
  insert into public.stok_parts (ad, tur, stok)
  values ('TEST-V33-B-PCB', 'devre', 0)
  returning id into v_part;

  insert into public.stok_dizgi_ara_stok (part_id, adet, olusturan)
  values (v_part, 80, 'test');  -- SMD kısmı: 80

  insert into public.stok_kart_dizgi
    (part_id, adet, firma_sorumlu, durum, ara_stok_karsilanan_adet, aciklama)
  values (v_part, 100, 'Test Dizgi', 'smd_ara_stokta', 20, 'test B')
  returning * into v_dizgi;

  insert into _v33_test_ids values ('B', v_part, v_dizgi.id, v_dizgi.public_token);
end $$;

-- ---------------------------------------------------------------------------
-- 1) İlk kısmi DIP aktarımı ana `adet` değerini DEĞİŞTİRMEMELİ.
-- ---------------------------------------------------------------------------
do $$
declare
  v_token text;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_sonuc jsonb;
  v_ara integer;
begin
  select token into v_token from _v33_test_ids where ad = 'A';

  v_sonuc := public.stok_dizgi_public_update(v_token, 'dip_devredildi', 'ilk kısmi aktarım', 30);

  select * into v_dizgi from public.stok_kart_dizgi
   where public_token = v_token;
  select adet into v_ara from public.stok_dizgi_ara_stok
   where part_id = v_dizgi.part_id;

  if v_dizgi.adet <> 100 then
    raise exception 'TEST 1 BAŞARISIZ: ana adet değişti (%).', v_dizgi.adet;
  end if;
  if v_dizgi.dip_aktarilan_adet <> 30 then
    raise exception 'TEST 1 BAŞARISIZ: dip_aktarilan_adet = % (beklenen 30).', v_dizgi.dip_aktarilan_adet;
  end if;
  if jsonb_array_length(v_dizgi.dip_aktarimlari) <> 1 then
    raise exception 'TEST 1 BAŞARISIZ: aktarım sayısı = %.', jsonb_array_length(v_dizgi.dip_aktarimlari);
  end if;
  if (v_dizgi.dip_aktarimlari->0->>'adet')::int <> 30 then
    raise exception 'TEST 1 BAŞARISIZ: aktarım adedi = %.', v_dizgi.dip_aktarimlari->0->>'adet';
  end if;
  if v_ara <> 70 then
    raise exception 'TEST 1 BAŞARISIZ: ara stok = % (beklenen 70).', v_ara;
  end if;
  if v_dizgi.durum <> 'dip_devredildi' then
    raise exception 'TEST 1 BAŞARISIZ: paket durumu = %.', v_dizgi.durum;
  end if;
  if (v_sonuc->>'dip_aktarilan_adet')::int <> 30 then
    raise exception 'TEST 1 BAŞARISIZ: dönen dip_aktarilan_adet = %.', v_sonuc->>'dip_aktarilan_adet';
  end if;
  raise notice 'TEST 1 GEÇTİ: kısmi aktarım adedi değiştirmedi, ara stok 70.';
end $$;

-- ---------------------------------------------------------------------------
-- 2) Aynı aktarım başlatma iki kez çağrılırsa ikinci çağrı işlemi tekrarlamaz.
-- ---------------------------------------------------------------------------
do $$
declare
  v_token text;
  v_dizgi public.stok_kart_dizgi%rowtype;
begin
  select token into v_token from _v33_test_ids where ad = 'A';

  perform public.stok_dizgi_public_update(v_token, 'dip_diziliyor', 'dizgi başladı', null, 1);
  -- Çift tık: aynı aktarım tekrar başlatılır
  perform public.stok_dizgi_public_update(v_token, 'dip_diziliyor', null, null, 1);

  select * into v_dizgi from public.stok_kart_dizgi
   where public_token = v_token;

  if (v_dizgi.dip_aktarimlari->0->>'durum') <> 'dip_diziliyor' then
    raise exception 'TEST 2 BAŞARISIZ: aktarım durumu = %.', v_dizgi.dip_aktarimlari->0->>'durum';
  end if;
  if v_dizgi.durum <> 'dip_diziliyor' then
    raise exception 'TEST 2 BAŞARISIZ: paket durumu = %.', v_dizgi.durum;
  end if;
  if v_dizgi.completed_at is not null then
    raise exception 'TEST 2 BAŞARISIZ: kısmi iş için completed_at dolu.';
  end if;
  raise notice 'TEST 2 GEÇTİ: aynı aktarım başlatma idempotent.';
end $$;

-- ---------------------------------------------------------------------------
-- 3) İlk aktarım DIP bitince paket, kalan adet varken kapanmamalı.
-- ---------------------------------------------------------------------------
do $$
declare
  v_token text;
  v_dizgi public.stok_kart_dizgi%rowtype;
begin
  select token into v_token from _v33_test_ids where ad = 'A';

  perform public.stok_dizgi_public_update(v_token, 'ewatt_devredildi', 'DIP bitti', null, 1);
  -- Çift tık / tekrar
  perform public.stok_dizgi_public_update(v_token, 'ewatt_devredildi', null, null, 1);

  select * into v_dizgi from public.stok_kart_dizgi
   where public_token = v_token;

  if (v_dizgi.dip_aktarimlari->0->>'durum') <> 'ewatt_devredildi' then
    raise exception 'TEST 3 BAŞARISIZ: aktarım durumu = %.', v_dizgi.dip_aktarimlari->0->>'durum';
  end if;
  if v_dizgi.durum <> 'dip_diziliyor' then
    raise exception 'TEST 3 BAŞARISIZ: kalan adet varken paket kapandı (%).', v_dizgi.durum;
  end if;
  if v_dizgi.completed_at is not null then
    raise exception 'TEST 3 BAŞARISIZ: kalan adet varken completed_at dolu.';
  end if;
  raise notice 'TEST 3 GEÇTİ: kalan adet varken paket dip_diziliyor kaldı.';
end $$;

-- ---------------------------------------------------------------------------
-- 4) Aktarım bazlı KK: yalnızca o aktarımın adedi doğrulanır, stoğa yalnızca
--    kabul edilen adet girer. Paket hâlâ açık kalır (kalan 70).
-- ---------------------------------------------------------------------------
do $$
declare
  v_token text;
  v_dizgi_id uuid;
  v_part uuid;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_stok integer;
  v_sonuc jsonb;
begin
  select token, dizgi_id, part_id into v_token, v_dizgi_id, v_part
    from _v33_test_ids where ad = 'A';

  v_sonuc := public.stok_dizgi_kk_kabul_red(
    v_dizgi_id, 29, 1, 'test red', 'Test KK', 1
  );

  select * into v_dizgi from public.stok_kart_dizgi where id = v_dizgi_id;
  select stok into v_stok from public.stok_parts where id = v_part;

  if v_stok <> 29 then
    raise exception 'TEST 4 BAŞARISIZ: ana stok = % (beklenen 29).', v_stok;
  end if;
  if v_dizgi.durum <> 'dip_diziliyor' then
    raise exception 'TEST 4 BAŞARISIZ: kısmi KK sonrası paket durumu = %.', v_dizgi.durum;
  end if;
  if v_dizgi.dip_aktarilan_adet <> 30 then
    raise exception 'TEST 4 BAŞARISIZ: dip_aktarilan_adet değişti (%).', v_dizgi.dip_aktarilan_adet;
  end if;
  if (v_dizgi.dip_aktarimlari->0->>'durum') <> 'kk_tamamlandi' then
    raise exception 'TEST 4 BAŞARISIZ: aktarım KK durumu = %.', v_dizgi.dip_aktarimlari->0->>'durum';
  end if;
  if (v_sonuc->>'tum_aktarimlar_tamam')::boolean then
    raise exception 'TEST 4 BAŞARISIZ: kısmi işte tum_aktarimlar_tamam true.';
  end if;
  raise notice 'TEST 4 GEÇTİ: aktarım bazlı KK, stok 29, paket açık.';
end $$;

-- ---------------------------------------------------------------------------
-- 5) Kalan adet için ikinci aktarım açılabilir; tamamı aktarılınca paket
--    ewatt_devredildi olur ve tam KK ile stok_onaylandi'ya geçer.
-- ---------------------------------------------------------------------------
do $$
declare
  v_token text;
  v_dizgi_id uuid;
  v_part uuid;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_stok integer;
begin
  select token, dizgi_id, part_id into v_token, v_dizgi_id, v_part
    from _v33_test_ids where ad = 'A';

  -- İkinci (kalan) aktarım
  perform public.stok_dizgi_public_update(v_token, 'dip_devredildi', 'ikinci aktarım', 70);

  select * into v_dizgi from public.stok_kart_dizgi where id = v_dizgi_id;
  if v_dizgi.dip_aktarilan_adet <> 100 then
    raise exception 'TEST 5 BAŞARISIZ: toplam aktarılan = %.', v_dizgi.dip_aktarilan_adet;
  end if;
  if jsonb_array_length(v_dizgi.dip_aktarimlari) <> 2 then
    raise exception 'TEST 5 BAŞARISIZ: aktarım sayısı = %.', jsonb_array_length(v_dizgi.dip_aktarimlari);
  end if;

  perform public.stok_dizgi_public_update(v_token, 'dip_diziliyor', null, null, 2);
  perform public.stok_dizgi_public_update(v_token, 'ewatt_devredildi', null, null, 2);

  select * into v_dizgi from public.stok_kart_dizgi where id = v_dizgi_id;
  if v_dizgi.durum <> 'ewatt_devredildi' then
    raise exception 'TEST 5 BAŞARISIZ: tamamı DIP bitince durum = %.', v_dizgi.durum;
  end if;
  if v_dizgi.completed_at is null then
    raise exception 'TEST 5 BAŞARISIZ: tamamı DIP bitince completed_at boş.';
  end if;

  perform public.stok_dizgi_kk_kabul_red(v_dizgi_id, 70, 0, null, 'Test KK', 2);

  select * into v_dizgi from public.stok_kart_dizgi where id = v_dizgi_id;
  select stok into v_stok from public.stok_parts where id = v_part;

  if v_dizgi.durum <> 'stok_onaylandi' then
    raise exception 'TEST 5 BAŞARISIZ: tam KK sonrası durum = %.', v_dizgi.durum;
  end if;
  if v_dizgi.saglam_adet <> 99 then
    raise exception 'TEST 5 BAŞARISIZ: toplam sağlam = % (beklenen 99).', v_dizgi.saglam_adet;
  end if;
  if v_dizgi.hatali_adet <> 1 then
    raise exception 'TEST 5 BAŞARISIZ: toplam hatalı = % (beklenen 1).', v_dizgi.hatali_adet;
  end if;
  if v_stok <> 99 then
    raise exception 'TEST 5 BAŞARISIZ: ana stok = % (beklenen 99).', v_stok;
  end if;
  raise notice 'TEST 5 GEÇTİ: ikinci aktarım + tam KK, stok 99.';
end $$;

-- ---------------------------------------------------------------------------
-- 6) Tamamlanan işe dış linkten yeni aktarım açılamaz (salt okunur).
-- ---------------------------------------------------------------------------
do $$
declare
  v_token text;
  v_hata boolean := false;
begin
  select token into v_token from _v33_test_ids where ad = 'A';
  begin
    perform public.stok_dizgi_public_update(v_token, 'dip_devredildi', null, 1);
  exception when others then
    v_hata := true;
  end;
  if not v_hata then
    raise exception 'TEST 6 BAŞARISIZ: tamamlanan işe yeni aktarım açılabildi.';
  end if;
  raise notice 'TEST 6 GEÇTİ: tamamlanan iş salt okunur.';
end $$;

-- ---------------------------------------------------------------------------
-- 7) Ara stoktan peşin karşılanan kısım (C) çift düşülmemeli.
--    B: adet 100, C 20, SMD kısmı 80 ara stokta.
--    İlk 10 aktarım C'den karşılanır (ara stok 80'de kalır).
-- ---------------------------------------------------------------------------
do $$
declare
  v_token text;
  v_part uuid;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_ara integer;
begin
  select token, part_id into v_token, v_part from _v33_test_ids where ad = 'B';

  perform public.stok_dizgi_public_update(v_token, 'dip_devredildi', null, 10);

  select * into v_dizgi from public.stok_kart_dizgi where public_token = v_token;
  select adet into v_ara from public.stok_dizgi_ara_stok where part_id = v_part;

  if v_ara <> 80 then
    raise exception 'TEST 7 BAŞARISIZ: C kısmı ikinci kez düşüldü (ara stok %).', v_ara;
  end if;
  if v_dizgi.dip_aktarilan_adet <> 10 then
    raise exception 'TEST 7 BAŞARISIZ: aktarılan = %.', v_dizgi.dip_aktarilan_adet;
  end if;
  raise notice 'TEST 7 GEÇTİ: peşin karşılanan C çift düşülmedi.';
end $$;

-- ---------------------------------------------------------------------------
-- 8) C aşıldığında yalnızca fazlası ara stoktan düşer. Kalan 90 aktarılınca
--    toplam gerçek düşüş 80 olmalı (adet - C) ve ara stok 0'a inmeli.
-- ---------------------------------------------------------------------------
do $$
declare
  v_token text;
  v_part uuid;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_ara integer;
begin
  select token, part_id into v_token, v_part from _v33_test_ids where ad = 'B';

  perform public.stok_dizgi_public_update(v_token, 'dip_devredildi', null, 90);

  select * into v_dizgi from public.stok_kart_dizgi where public_token = v_token;
  select adet into v_ara from public.stok_dizgi_ara_stok where part_id = v_part;

  if v_ara <> 0 then
    raise exception 'TEST 8 BAŞARISIZ: ara stok = % (beklenen 0).', v_ara;
  end if;
  if v_dizgi.dip_aktarilan_adet <> 100 then
    raise exception 'TEST 8 BAŞARISIZ: toplam aktarılan = %.', v_dizgi.dip_aktarilan_adet;
  end if;
  raise notice 'TEST 8 GEÇTİ: toplam gerçek düşüş adet - C = 80.';
end $$;

-- ---------------------------------------------------------------------------
-- 9) Kalan miktarı aşan aktarım reddedilmeli; stok negatife düşmemeli.
-- ---------------------------------------------------------------------------
do $$
declare
  v_part uuid;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_hata boolean := false;
begin
  insert into public.stok_parts (ad, tur, stok)
  values ('TEST-V33-D-PCB', 'devre', 0)
  returning id into v_part;

  insert into public.stok_kart_dizgi
    (part_id, adet, firma_sorumlu, durum, ara_stok_karsilanan_adet, aciklama)
  values (v_part, 10, 'Test Dizgi', 'dip_devredildi', 0, 'test D')
  returning * into v_dizgi;

  -- Tek aktarım, DIP diziliyor; kalan adet yok.
  update public.stok_kart_dizgi
     set durum = 'dip_diziliyor',
         dip_aktarimlari = jsonb_build_array(
           jsonb_build_object(
             'no', 1, 'adet', 10, 'kaynak', 'legacy', 'durum', 'dip_diziliyor',
             'zaman', now(), 'yapan', 'test', 'not', null
           )
         ),
         dip_aktarilan_adet = 10
   where id = v_dizgi.id;

  begin
    perform public.stok_dizgi_public_update(v_dizgi.public_token, 'dip_devredildi', null, 1);
  exception when others then
    v_hata := true;
  end;

  if not v_hata then
    raise exception 'TEST 9 BAŞARISIZ: kalan yokken aktarım kabul edildi.';
  end if;
  raise notice 'TEST 9 GEÇTİ: kalan aşan aktarım reddedildi.';
end $$;

-- ---------------------------------------------------------------------------
-- 10) Admin: ara stoktan aynı takip numarasına hedef paket aktarımı.
-- ---------------------------------------------------------------------------
do $$
declare
  v_part uuid;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_token text;
  v_ara integer;
  v_sonuc jsonb;
begin
  insert into public.stok_parts (ad, tur, stok)
  values ('TEST-V33-C-PCB', 'devre', 0)
  returning id into v_part;

  insert into public.stok_dizgi_ara_stok (part_id, adet, olusturan)
  values (v_part, 50, 'test');

  insert into public.stok_kart_dizgi
    (part_id, adet, firma_sorumlu, durum, ara_stok_karsilanan_adet, aciklama)
  values (v_part, 40, 'Test Dizgi', 'smd_ara_stokta', 10, 'test C')
  returning * into v_dizgi;

  -- 15 adet çekiliyor; C=10 olduğundan yalnızca 5 gerçek düşüş olmalı.
  v_sonuc := public.stok_dizgi_ara_stok_cek(
    v_part, 15, 'Test Dizgi', 'hedef aktarım', v_dizgi.id
  );

  select * into v_dizgi from public.stok_kart_dizgi where id = v_dizgi.id;
  select adet into v_ara from public.stok_dizgi_ara_stok where part_id = v_part;

  if v_ara <> 45 then
    raise exception 'TEST 10 BAŞARISIZ: ara stok = % (beklenen 45).', v_ara;
  end if;
  if v_dizgi.dip_aktarilan_adet <> 15 then
    raise exception 'TEST 10 BAŞARISIZ: aktarılan = %.', v_dizgi.dip_aktarilan_adet;
  end if;
  if (v_sonuc->>'dizgi_id')::uuid <> v_dizgi.id then
    raise exception 'TEST 10 BAŞARISIZ: aynı takip/paket dönmedi.';
  end if;
  if jsonb_array_length(v_dizgi.dip_aktarimlari) <> 1 then
    raise exception 'TEST 10 BAŞARISIZ: aktarım sayısı = %.', jsonb_array_length(v_dizgi.dip_aktarimlari);
  end if;
  raise notice 'TEST 10 GEÇTİ: hedef paket aktarımı, ara stok 45.';
end $$;

-- ---------------------------------------------------------------------------
-- 11) Aynı pakette bekleyen aktarım varken yeni aktarım açılamaz.
-- ---------------------------------------------------------------------------
do $$
declare
  v_part uuid;
  v_dizgi public.stok_kart_dizgi%rowtype;
  v_hata boolean := false;
begin
  insert into public.stok_parts (ad, tur, stok)
  values ('TEST-V33-E-PCB', 'devre', 0)
  returning id into v_part;

  insert into public.stok_kart_dizgi
    (part_id, adet, firma_sorumlu, durum, ara_stok_karsilanan_adet, aciklama)
  values (v_part, 40, 'Test Dizgi', 'dip_devredildi', 0, 'test E')
  returning * into v_dizgi;

  -- t1 DIP diziliyor (başladı), t2 dip_devredildi (bekliyor).
  update public.stok_kart_dizgi
     set durum = 'dip_diziliyor',
         dip_aktarimlari = jsonb_build_array(
           jsonb_build_object(
             'no', 1, 'adet', 10, 'kaynak', 'legacy', 'durum', 'dip_diziliyor',
             'zaman', now(), 'yapan', 'test', 'not', null
           ),
           jsonb_build_object(
             'no', 2, 'adet', 10, 'kaynak', 'legacy', 'durum', 'dip_devredildi',
             'zaman', now(), 'yapan', 'test', 'not', null
           )
         )
   where id = v_dizgi.id;

  begin
    perform public.stok_dizgi_public_update(v_dizgi.public_token, 'dip_devredildi', null, 5);
  exception when others then
    v_hata := true;
  end;

  if not v_hata then
    raise exception 'TEST 11 BAŞARISIZ: bekleyen aktarım varken yeni aktarım açıldı.';
  end if;
  raise notice 'TEST 11 GEÇTİ: bekleyen aktarım varken yeni aktarım engellendi.';
end $$;

-- ---------------------------------------------------------------------------
-- 12) Eski 3 ve 4 argümanlı çağrılar yeni varsayılanlara düşmeli (imza testi).
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.stok_dizgi_public_update(text,text,text)') is not null then
    raise exception 'TEST 12 BAŞARISIZ: eski 3 argümanlı public_update hâlâ mevcut.';
  end if;
  if to_regprocedure('public.stok_dizgi_public_update(text,text,text,integer)') is not null then
    raise exception 'TEST 12 BAŞARISIZ: eski 4 argümanlı public_update hâlâ mevcut.';
  end if;
  if to_regprocedure('public.stok_dizgi_public_update(text,text,text,integer,integer)') is null then
    raise exception 'TEST 12 BAŞARISIZ: yeni public_update imzası yok.';
  end if;
  if to_regprocedure('public.stok_dizgi_ara_stok_cek(uuid,integer,text,text)') is not null then
    raise exception 'TEST 12 BAŞARISIZ: eski ara_stok_cek imzası hâlâ mevcut.';
  end if;
  if to_regprocedure('public.stok_dizgi_kk_kabul_red(uuid,integer,integer,text,text)') is not null then
    raise exception 'TEST 12 BAŞARISIZ: eski KK imzası hâlâ mevcut.';
  end if;
  raise notice 'TEST 12 GEÇTİ: eski imzalar kaldırıldı, yeni imzalar mevcut.';
end $$;

do $$ begin raise notice 'TÜM v33 TESTLERİ GEÇTİ'; end $$;

rollback;
