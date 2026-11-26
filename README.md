<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/6a994ef0-538b-4c94-9e91-bc4670614e18

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Kargo / Teslim Akışı

- `supabase/shipping_migration.sql`: yeni kargo kolonlarını ekler.
- `supabase/realtime_devices_setup.sql`: `public.devices` tablosunu Supabase Realtime yayınına ekler. Müşteri "Teslim Aldım" dediğinde admin panelinin sayfa yenilenmeden güncellenmesi için gereklidir.
- `supabase_audit_logs_setup.sql`: durum değişikliklerinin yazıldığı işlem geçmişi (`audit_logs`) tablosu.

### Otomatik teslim (opsiyonel)

`.env` içinde `AUTO_DELIVER_AFTER_DAYS` pozitif bir sayı ise sunucu saatte bir kontrol eder ve `Kargoda` durumundaki cihazları, kargoya veriliş tarihi bu süreden eskiyse `Teslim Edildi` yapar. Boş bırakılırsa özellik kapalıdır. Yalnızca sunucuda çalışır, client'tan tetiklenemez.

> **Not:** Bu işlem bir kargo takip doğrulaması değildir. Kargo firmasından teslim bilgisi sorgulanmaz; yalnızca süreye bağlı operasyonel bir kolaylıktır.

## Windows Masaüstü Uygulaması (Electron)

Uygulama, mevcut web arayüzünü ve Express sunucusunu (`server.ts`) Electron içinde çalıştırır. İş mantığı, Supabase tabloları ve SQL dosyaları değiştirilmemiştir.

**Gereksinim:** Node.js 22.12 veya üzeri.

```bash
npm install
```

### Komutlar

| Komut | Açıklama |
| --- | --- |
| `npm run desktop:dev` | Web paketini ve `server.cjs` dosyasını üretir, Electron uygulamasını açar. |
| `npm run desktop:build` | Windows NSIS kurulum dosyasını `release/` içine üretir. |
| `npm run desktop:publish` | Kurulum dosyasını GitHub Releases'e yükler (güncelleme dosyalarıyla birlikte). |

- `desktop:prepare` yalnızca `server.ts` dosyasını `server.cjs` olarak paketler (esbuild).
- Electron ana süreci (`electron/main.cjs`) boş bir yerel port bulur, üretim modunda sunucuyu başlatır ve pencereyi `http://127.0.0.1:<port>` adresine bağlar. Pencere başlığı **EWATT | STK • MFG • SRV**'dir.
- Paketleme `asar` olmadan yapılır; sunucunun yerel JSON yedekleri (`data/`) kurulum klasöründe yazılabilir kalır. Asıl veri Supabase'dedir.
- `.env` dosyası paket içine **konmaz**. Gerçek anahtarları kullanmak isterseniz `%APPDATA%\ewatt-montaj-ekibi\.env` dosyasına koyabilirsiniz; bu dosya sürüm güncellemelerinden etkilenmez.

### Otomatik güncelleme

- Uygulama açılışında ve ardından **her 2 saatte bir** GitHub Releases üzerinden yeni sürüm kontrol edilir.
- Yeni sürüm bulunursa üstte "Yeni sürüm indiriliyor" bildirimi gösterilir ve indirme arka planda yapılır.
- İndirme bitince **"Güncelleme hazır. Şimdi yeniden başlat / Sonra"** penceresi açılır.
- Açık bir stok/satış/fiş formu veya devam eden bir kayıt varsa yeniden başlatma **ertelenir** ve uyarı gösterilir. İşlem bittiğinde uygulamayı kapatmanız yeterlidir; güncelleme kurulur.
- Güncelleme kontrolü hata verirse uygulama çökmez; hata `%APPDATA%\ewatt-montaj-ekibi\ewatt-update.log` dosyasına yazılır.

### Sürüm yayınlama adımları

Yayın öncesi `package.json` içindeki `build.publish` bölümünde `owner` alanındaki **`OWNER`** yer tutucusunu GitHub kullanıcı adınızla değiştirin (depo adı `ewatt-montaj-ekibi` olarak ayarlıdır).

1. `package.json` içindeki `version` alanını artırın (örnek: `1.0.1`).
2. Değişiklikleri commit edin ve aynı sürümle etiketleyip push edin:
   ```bash
   git add .
   git commit -m "release: v1.0.1"
   git tag v1.0.1
   git push origin main
   git push origin v1.0.1
   ```
3. `GH_TOKEN` ortam değişkenini tanımlayıp yayınlayın:
   ```powershell
   $env:GH_TOKEN = "ghp_xxxxxxxxxxxxxxxxxxxx"
   npm run desktop:publish
   ```
   Token **koda yazılmaz**; yalnızca ortam değişkeninden okunur.

> **Not:** Kod imzalama sertifikası yapılandırılmadığı için Windows SmartScreen ilk kurulumda uyarı gösterebilir.

## Web Yayını (Netlify)

Web sürümü Netlify üzerinde statik olarak yayınlanır. Yapılandırma `netlify.toml` içindedir:

| Ayar | Değer |
| --- | --- |
| Build komutu | `npm run build` |
| Yayın klasörü | `dist` |
| SPA yönlendirmesi | `/*` → `/index.html` (200) |
| Fonksiyonlar | `netlify/functions` (`/api/notify` buraya yönlenir) |

`electron/`, `scripts/build-desktop-server.mjs`, `src/desktop/` ve `DesktopUpdateStatus.tsx` dosyaları silinmez; web build'inde `window.ewattDesktop` bulunmadığı için masaüstü çağrıları sessizce pasif kalır.

### Ortam değişkenleri

Değerler **Netlify panelinde** tanımlanır; repoya ve `.env` dosyasına gerçek anahtar yazılmaz.

İstemci (build sırasında gömülür):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_ONESIGNAL_APP_ID`

Sunucu tarafı (Netlify Function):

- `ONESIGNAL_APP_ID`
- `ONESIGNAL_REST_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

İsteğe bağlı:

- `URL` / `APP_URL`

### Netlify'da çalışmayan özellikler

- Express sunucusu (`server.ts`) Netlify'da çalışmaz. `/api/shipping/*`, `/api/orders`, `/api/users`, `/api/auth/user/:id` ve `/api/device_prices` uçları yoktur.
- Kargo akışı (`mark-shipped` / `mark-received`) için `src/lib/shippingApi.ts` içinde yalnızca Netlify üretiminde (`import.meta.env.PROD` ve hostname `netlify.app`) devreye giren doğrudan Supabase yedek yolu vardır. API 404, ağ hatası veya geçersiz (SPA HTML) yanıt döndürürse aynı doğrulamalar client tarafında yapılıp Supabase'e yazılır.
- `AUTO_DELIVER_AFTER_DAYS` yalnızca `server.ts` içinde çalışır; **Netlify'da kapalıdır** (otomatik teslim yapılmaz).
- Push bildirimi `/api/notify` üzerinden Netlify Function ile çalışır.

### Yayınlama

Manuel yayın (Netlify CLI):

```bash
npx netlify-cli login
npx netlify-cli deploy --prod --dir=dist
```

Otomatik yayın (kod değişikliğinde): Netlify panelinde siteyi bir GitHub deposuna bağlayın. Bağlantı kurulduktan sonra `main` dalına yapılan her push otomatik olarak build alıp yayınlar.

> **Not:** SQL dosyaları (`supabase/*.sql`) bu akışın parçası değildir; veritabanı şeması otomatik değiştirilmez.

