# make_icons.py
import os, shutil
from PIL import Image

SRC = "/mnt/user-data/uploads/logo.png"
if not os.path.exists(SRC):
    SRC = "public/logo.png"
if not os.path.exists(SRC):
    SRC = "public/assets/aistudio/IMG-20261108-WA0008_d3eff8d5.jpg"

OUT = "public/icons"

# Eski ikonları sil
if os.path.isdir(OUT):
    shutil.rmtree(OUT)
os.makedirs(OUT, exist_ok=True)

logo = Image.open(SRC).convert("RGBA")

def kare(boyut, oran=1.0):
    """Beyaz zemin üzerine logoyu oranını koruyarak ortala."""
    zemin = Image.new("RGBA", (boyut, boyut), (255, 255, 255, 255))
    hedef = int(boyut * oran)
    l = logo.copy()
    l.thumbnail((hedef, hedef), Image.LANCZOS)
    x = (boyut - l.width) // 2
    y = (boyut - l.height) // 2
    zemin.alpha_composite(l, (x, y))
    return zemin.convert("RGB")

kare(192).save(f"{OUT}/icon-192.png")
kare(512).save(f"{OUT}/icon-512.png")
kare(512, 0.72).save(f"{OUT}/icon-maskable-512.png")   # kenar payı: maskable için
kare(180).save(f"{OUT}/apple-touch-icon-180.png")
kare(32).save(f"{OUT}/favicon-32.png")
kare(512).save(f"{OUT}/logo.png")                      # header/giriş/footer için
print("İkonlar üretildi:", os.listdir(OUT))
