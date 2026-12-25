# generate-icons.ps1
# Tek şeffaf kurumsal EWatt logosundan (public/ewatt-logo.png) tüm PWA,
# favicon, Apple Touch, etiket, Windows (build/icon.ico) ve Android
# (mipmap-*) ikonlarını üretir.
#
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
Add-Type -AssemblyName System.Drawing

$srcPath = "public/ewatt-logo.png"
$outIco = "build/icon.ico"
$bg = [System.Drawing.Color]::FromArgb(255,255,255,255)
$fill = 0.82

function New-CanvasBitmap([int]$size, [System.Drawing.Bitmap]$src, [double]$oran=0.82) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear($bg)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    $maxW = [double]$size * $oran
    $maxH = [double]$size * $oran
    $scale = [Math]::Min($maxW / $src.Width, $maxH / $src.Height)
    $w = [int]([Math]::Round($src.Width * $scale))
    $h = [int]([Math]::Round($src.Height * $scale))
    $x = [int]([Math]::Round(($size - $w) / 2.0))
    $y = [int]([Math]::Round(($size - $h) / 2.0))
    $dest = New-Object System.Drawing.Rectangle($x, $y, $w, $h)
    $g.DrawImage($src, $dest)
    $g.Dispose()
    return $bmp
}

function New-RoundBitmap([int]$size, [System.Drawing.Bitmap]$src, [double]$oran=0.78) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    # beyaz daire zemin
    $brush = New-Object System.Drawing.SolidBrush($bg)
    $g.FillEllipse($brush, 0, 0, $size-1, $size-1)
    $brush.Dispose()

    # daireye kırp
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddEllipse(0, 0, $size-1, $size-1)
    $g.SetClip($path)

    $maxW = [double]$size * $oran
    $maxH = [double]$size * $oran
    $scale = [Math]::Min($maxW / $src.Width, $maxH / $src.Height)
    $w = [int]([Math]::Round($src.Width * $scale))
    $h = [int]([Math]::Round($src.Height * $scale))
    $x = [int]([Math]::Round(($size - $w) / 2.0))
    $y = [int]([Math]::Round(($size - $h) / 2.0))
    $dest = New-Object System.Drawing.Rectangle($x, $y, $w, $h)
    $g.DrawImage($src, $dest)
    $g.ResetClip()
    $path.Dispose()
    $g.Dispose()
    return $bmp
}

function Save-Png([System.Drawing.Bitmap]$bmp, [string]$path) {
    $dir = Split-Path $path -Parent
    if ($dir -and !(Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $bmp.Save((Join-Path (Get-Location) $path), [System.Drawing.Imaging.ImageFormat]::Png)
}

function Write-Ico([int[]]$sizes, [System.Drawing.Bitmap]$src, [string]$path, [double]$oran=0.82) {
    $pngStreams = @()
    foreach ($s in $sizes) {
        $bmp = New-CanvasBitmap $s $src $oran
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        $pngStreams += ,$ms
    }
    $count = $pngStreams.Count
    $dir = Split-Path $path -Parent
    if ($dir -and !(Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $fs = [System.IO.File]::Open((Join-Path (Get-Location) $path), [System.IO.FileMode]::Create)
    $bw = New-Object System.IO.BinaryWriter($fs)
    # ICONDIR
    $bw.Write([UInt16]0) # reserved
    $bw.Write([UInt16]1) # type icon
    $bw.Write([UInt16]$count)
    $offset = 6 + (16 * $count)
    for ($i=0; $i -lt $count; $i++) {
        $s = $sizes[$i]
        $data = $pngStreams[$i].ToArray()
        $wByte = if ($s -ge 256) { [byte]0 } else { [byte]$s }
        $hByte = if ($s -ge 256) { [byte]0 } else { [byte]$s }
        $bw.Write($wByte) # width
        $bw.Write($hByte) # height
        $bw.Write([byte]0) # color count
        $bw.Write([byte]0) # reserved
        $bw.Write([UInt16]1) # planes
        $bw.Write([UInt16]32) # bitcount
        $bw.Write([UInt32]$data.Length)
        $bw.Write([UInt32]$offset)
        $offset += $data.Length
    }
    for ($i=0; $i -lt $count; $i++) {
        $data = $pngStreams[$i].ToArray()
        $bw.Write($data)
        $pngStreams[$i].Dispose()
    }
    $bw.Close()
    $fs.Close()
}

$src = [System.Drawing.Bitmap]::FromFile((Resolve-Path $srcPath))
Write-Host "Source: $($src.Width)x$($src.Height) (seffaf ana logo)"

# 1) public/ PWA, favicon, Apple Touch ve etiket logolari
foreach ($item in @(
    @{ Ad = "icon-192.png"; Boyut = 192; Oran = $fill },
    @{ Ad = "icon-512.png"; Boyut = 512; Oran = $fill },
    @{ Ad = "icon-maskable-512.png"; Boyut = 512; Oran = 0.72 },
    @{ Ad = "apple-touch-icon.png"; Boyut = 180; Oran = $fill },
    @{ Ad = "favicon.png"; Boyut = 32; Oran = $fill }
)) {
    $bmp = New-CanvasBitmap $item.Boyut $src $item.Oran
    Save-Png $bmp (Join-Path "public" $item.Ad)
    $bmp.Dispose()
}
Write-Ico @(16,32,48,64) $src "public/favicon.ico" $fill
Write-Host "public/ ikonlari guncellendi"

# Etiket sablonlari icin seffaf, orantili kucuk logo (beyaz zemin yok)
$etiketH = 140
$etiketW = [int]([Math]::Round($src.Width * ($etiketH / $src.Height)))
$etiket = New-Object System.Drawing.Bitmap($etiketW, $etiketH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$eg = [System.Drawing.Graphics]::FromImage($etiket)
$eg.Clear([System.Drawing.Color]::Transparent)
$eg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$eg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$eg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$eg.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$eg.DrawImage($src, (New-Object System.Drawing.Rectangle(0, 0, $etiketW, $etiketH)))
$eg.Dispose()
Save-Png $etiket "public/ewatt-small-label-logo.png"
$etiket.Dispose()

# Logo SVG'si ayni PNG kaynagini gomulu olarak tasir (tek kaynak, tek gorsel)
$logoBytes = [System.IO.File]::ReadAllBytes((Resolve-Path $srcPath))
$b64 = [System.Convert]::ToBase64String($logoBytes)
$svg = "<svg xmlns=`"http://www.w3.org/2000/svg`" width=`"$($src.Width)`" height=`"$($src.Height)`" viewBox=`"0 0 $($src.Width) $($src.Height)`"><image width=`"$($src.Width)`" height=`"$($src.Height)`" href=`"data:image/png;base64,$b64`"/></svg>"
[System.IO.File]::WriteAllText((Join-Path (Get-Location) "public/ewatt-logo.svg"), $svg, (New-Object System.Text.UTF8Encoding($false)))

# 2) Windows masaustu ikonu (256/64/48/32/16)
Write-Ico @(256,64,48,32,16) $src $outIco $fill
Write-Host "Wrote $outIco"

# 3) Android mipmap ikonlari
$mipmapSizes = @{
  'mipmap-mdpi' = 48
  'mipmap-hdpi' = 72
  'mipmap-xhdpi' = 96
  'mipmap-xxhdpi' = 144
  'mipmap-xxxhdpi' = 192
}
foreach ($kv in $mipmapSizes.GetEnumerator()) {
    $dir = Join-Path "android/app/src/main/res" $kv.Key
    $sz = $kv.Value
    $sq = New-CanvasBitmap $sz $src $fill
    Save-Png $sq (Join-Path $dir "ic_launcher.png")
    $sq.Dispose()

    $fg = New-CanvasBitmap $sz $src $fill
    Save-Png $fg (Join-Path $dir "ic_launcher_foreground.png")
    $fg.Dispose()

    $rnd = New-RoundBitmap $sz $src 0.78
    Save-Png $rnd (Join-Path $dir "ic_launcher_round.png")
    $rnd.Dispose()

    Write-Host "Wrote $dir ($sz)"
}

$src.Dispose()
Write-Host "DONE"
