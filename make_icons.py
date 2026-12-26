# make_icons.py
"""
Tek kurumsal EWatt logosundan (public/ewatt-logo.png) tüm PWA, favicon,
Apple Touch ve masaüstü ikonlarını üretir.

Kullanım: python make_icons.py   (Pillow gerekir)
Eski/kopya logo dosyaları kaynak olarak kullanılmaz.
"""
import base64
import io
import os
import struct

from PIL import Image

SRC = "public/ewatt-symbol.png"
OUT = "public"

if not os.path.isfile(SRC):
    raise SystemExit(f"Kurumsal logo bulunamadi: {SRC}")

logo = Image.open(SRC).convert("RGBA")
WIDTH, HEIGHT = logo.size


def kare(boyut, oran=0.82):
    """Beyaz zemin üzerine logoyu oranını koruyarak ortala."""
    zemin = Image.new("RGBA", (boyut, boyut), (255, 255, 255, 255))
    hedef = int(boyut * oran)
    kopya = logo.copy()
    kopya.thumbnail((hedef, hedef), Image.LANCZOS)
    x = (boyut - kopya.width) // 2
    y = (boyut - kopya.height) // 2
    zemin.alpha_composite(kopya, (x, y))
    return zemin.convert("RGB")


# Tek ikon klasörü: kök dizindeki dosyalar manifest/index/html tarafından kullanılır.
for ad, boyut in (
    ("icon-192.png", 192),
    ("icon-512.png", 512),
    ("icon-maskable-512.png", 512),
    ("apple-touch-icon.png", 180),
    ("favicon.png", 32),
):
    oran = 0.72 if ad == "icon-maskable-512.png" else 0.82
    kare(boyut, oran).save(os.path.join(OUT, ad), optimize=True)

# Çok boyutlu favicon.ico (PNG sıkıştırmalı girdiler).
ico_boyutlari = (16, 32, 48, 64)
png_verileri = []
for boyut in ico_boyutlari:
    tampon = io.BytesIO()
    kare(boyut).save(tampon, format="PNG", optimize=True)
    png_verileri.append(tampon.getvalue())

baslik = struct.pack("<HHH", 0, 1, len(ico_boyutlari))
ofset = 6 + 16 * len(ico_boyutlari)
girdiler = b""
for boyut, veri in zip(ico_boyutlari, png_verileri):
    girdiler += struct.pack(
        "<BBBBHHII", boyut % 256, boyut % 256, 0, 0, 1, 32, len(veri), ofset
    )
    ofset += len(veri)
with open(os.path.join(OUT, "favicon.ico"), "wb") as dosya:
    dosya.write(baslik + girdiler + b"".join(png_verileri))

# Logo SVG'si aynı PNG kaynağını gömülü olarak taşır (tek kaynak, tek görsel).
with open(SRC, "rb") as dosya:
    b64 = base64.b64encode(dosya.read()).decode("ascii")
svg = (
    f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
    f'viewBox="0 0 {WIDTH} {HEIGHT}">'
    f'<image width="{WIDTH}" height="{HEIGHT}" href="data:image/png;base64,{b64}"/>'
    f"</svg>"
)
with open(os.path.join(OUT, "ewatt-logo.svg"), "w", encoding="utf-8") as dosya:
    dosya.write(svg)

print("IKONLAR GUNCELLENDI:", OUT)
