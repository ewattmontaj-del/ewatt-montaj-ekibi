# generate-native-icons.ps1
# Yazısız kurumsal simgeden (public/ewatt-symbol.png) Windows (build/icon.ico)
# ve Android launcher (mipmap-*) ikonlarını üretir.
#
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts/generate-native-icons.ps1
Add-Type -AssemblyName System.Drawing

$srcPath = "public/ewatt-symbol.png"
$outIco = "build/icon.ico"
$bg = [System.Drawing.Color]::FromArgb(255, 255, 255, 255)
$fill = 0.82

function New-CanvasBitmap([int]$size, [System.Drawing.Bitmap]$src, [double]$oran = 0.82) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear($bg)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    $max = [double]$size * $oran
    $scale = [Math]::Min($max / $src.Width, $max / $src.Height)
    $w = [int]([Math]::Round($src.Width * $scale))
    $h = [int]([Math]::Round($src.Height * $scale))
    $x = [int]([Math]::Round(($size - $w) / 2.0))
    $y = [int]([Math]::Round(($size - $h) / 2.0))
    $g.DrawImage($src, (New-Object System.Drawing.Rectangle($x, $y, $w, $h)))
    $g.Dispose()
    return $bmp
}

function New-RoundBitmap([int]$size, [System.Drawing.Bitmap]$src, [double]$oran = 0.78) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    $brush = New-Object System.Drawing.SolidBrush($bg)
    $g.FillEllipse($brush, 0, 0, $size - 1, $size - 1)
    $brush.Dispose()

    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddEllipse(0, 0, $size - 1, $size - 1)
    $g.SetClip($path)

    $max = [double]$size * $oran
    $scale = [Math]::Min($max / $src.Width, $max / $src.Height)
    $w = [int]([Math]::Round($src.Width * $scale))
    $h = [int]([Math]::Round($src.Height * $scale))
    $x = [int]([Math]::Round(($size - $w) / 2.0))
    $y = [int]([Math]::Round(($size - $h) / 2.0))
    $g.DrawImage($src, (New-Object System.Drawing.Rectangle($x, $y, $w, $h)))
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

function Write-Ico([int[]]$sizes, [System.Drawing.Bitmap]$src, [string]$path, [double]$oran = 0.82) {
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
    $bw.Write([UInt16]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]$count)
    $offset = 6 + (16 * $count)
    for ($i = 0; $i -lt $count; $i++) {
        $s = $sizes[$i]
        $data = $pngStreams[$i].ToArray()
        $wByte = if ($s -ge 256) { [byte]0 } else { [byte]$s }
        $hByte = if ($s -ge 256) { [byte]0 } else { [byte]$s }
        $bw.Write($wByte)
        $bw.Write($hByte)
        $bw.Write([byte]0)
        $bw.Write([byte]0)
        $bw.Write([UInt16]1)
        $bw.Write([UInt16]32)
        $bw.Write([UInt32]$data.Length)
        $bw.Write([UInt32]$offset)
        $offset += $data.Length
    }
    for ($i = 0; $i -lt $count; $i++) {
        $data = $pngStreams[$i].ToArray()
        $bw.Write($data)
        $pngStreams[$i].Dispose()
    }
    $bw.Close()
    $fs.Close()
}

$src = [System.Drawing.Bitmap]::FromFile((Resolve-Path $srcPath))
Write-Host "Source: $($src.Width)x$($src.Height) (yazisiz simge)"

# Windows masaüstü / installer ikonu
Write-Ico @(256, 64, 48, 32, 16) $src $outIco $fill
Write-Host "Wrote $outIco"

# Android launcher ikonları
$mipmapSizes = @{
    'mipmap-mdpi'    = 48
    'mipmap-hdpi'    = 72
    'mipmap-xhdpi'   = 96
    'mipmap-xxhdpi'  = 144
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
