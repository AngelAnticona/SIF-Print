param(
  [string]$Destino = (Join-Path $PSScriptRoot "sif-print.ico")
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath {
  param([float]$X, [float]$Y, [float]$W, [float]$H, [float]$R)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $R * 2
  $path.AddArc($X, $Y, $d, $d, 180, 90)
  $path.AddArc($X + $W - $d, $Y, $d, $d, 270, 90)
  $path.AddArc($X + $W - $d, $Y + $H - $d, $d, $d, 0, 90)
  $path.AddArc($X, $Y + $H - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Render-IconPngBytes {
  param([int]$Size)
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  $s = $Size / 32.0
  $bgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 20, 24, 31))
  $rectPath = New-RoundedRectPath -X (0.5 * $s) -Y (0.5 * $s) -W (31 * $s) -H (31 * $s) -R (7 * $s)
  $g.FillPath($bgBrush, $rectPath)

  $cyan = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 0, 160, 210))
  $magenta = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(230, 209, 0, 108))
  $yellow = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(230, 255, 210, 0))

  $r = 6 * $s
  $g.FillEllipse($cyan, (12 - 6) * $s, (13 - 6) * $s, $r * 2, $r * 2)
  $g.FillEllipse($magenta, (20 - 6) * $s, (13 - 6) * $s, $r * 2, $r * 2)
  $g.FillEllipse($yellow, (16 - 6) * $s, (20 - 6) * $s, $r * 2, $r * 2)

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)

  $cyan.Dispose(); $magenta.Dispose(); $yellow.Dispose(); $bgBrush.Dispose(); $rectPath.Dispose()
  $g.Dispose(); $bmp.Dispose()
  return ,$ms.ToArray()
}

$sizes = @(16, 32, 48, 64, 256)
$frames = @()
foreach ($sz in $sizes) {
  $frames += ,@($sz, (Render-IconPngBytes -Size $sz))
}

$dir = Split-Path -Parent $Destino
if ($dir -and -not (Test-Path $dir)) {
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
}

$fs = [System.IO.File]::Open($Destino, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
$bw = New-Object System.IO.BinaryWriter($fs)

# ICONDIR header
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$frames.Count)

$offset = 6 + (16 * $frames.Count)
foreach ($frame in $frames) {
  $sz = [int]$frame[0]
  $bytes = [byte[]]$frame[1]
  $dim = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
  $bw.Write($dim)
  $bw.Write($dim)
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([uint16]1)
  $bw.Write([uint16]32)
  $bw.Write([uint32]$bytes.Length)
  $bw.Write([uint32]$offset)
  $offset += $bytes.Length
}

foreach ($frame in $frames) {
  $bw.Write([byte[]]$frame[1])
}

$bw.Flush()
$bw.Dispose()
$fs.Dispose()
Write-Output "Icono generado: $Destino"
