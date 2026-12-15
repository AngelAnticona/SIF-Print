param(
  [switch]$IncluirEnv,
  [switch]$IncluirBaseDatos,
  [switch]$ConservarBuild,
  [switch]$OmitirBuild
)

$ErrorActionPreference = "Stop"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$InstaladorDir = Join-Path $Root "instalador"
$BuildDir = Join-Path $InstaladorDir "build"
$PayloadDir = Join-Path $BuildDir "payload"
$EntregableDir = Join-Path $Root "entregable"

$CscPath = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $CscPath)) {
  throw "No se encontró el compilador C# de .NET Framework en $CscPath"
}

$NodeCmd = Get-Command node -ErrorAction Stop
$NodeExe = $NodeCmd.Source

Push-Location $Root
try {
  if (-not $OmitirBuild) {
    Write-Host "[1/6] Compilando aplicación Astro (npm run build)..." -ForegroundColor Cyan
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Falló npm run build" }
  }

  Write-Host "[2/6] Generando icono SIF-Print..." -ForegroundColor Cyan
  $IcoPath = Join-Path $InstaladorDir "sif-print.ico"
  & (Join-Path $InstaladorDir "generar-icono.ps1") -Destino $IcoPath

  if (Test-Path $BuildDir) {
    Remove-Item -Path $BuildDir -Recurse -Force
  }
  New-Item -ItemType Directory -Path $PayloadDir -Force | Out-Null
  New-Item -ItemType Directory -Path $EntregableDir -Force | Out-Null

  Write-Host "[3/6] Compilando lanzador SIF-Print.exe..." -ForegroundColor Cyan
  $LauncherExe = Join-Path $PayloadDir "SIF-Print.exe"
  & $CscPath /nologo /target:winexe /optimize+ /platform:anycpu `
    "/win32icon:$IcoPath" `
    "/out:$LauncherExe" `
    /r:System.dll `
    /r:System.Drawing.dll `
    /r:System.Windows.Forms.dll `
    (Join-Path $InstaladorDir "Lanzador.cs")
  if ($LASTEXITCODE -ne 0) { throw "Falló la compilación de Lanzador.cs" }

  Write-Host "[4/6] Preparando archivos y dependencias de producción..." -ForegroundColor Cyan
  Copy-Item $IcoPath (Join-Path $PayloadDir "sif-print.ico") -Force
  Copy-Item $NodeExe (Join-Path $PayloadDir "node.exe") -Force
  Copy-Item (Join-Path $Root "package.json") (Join-Path $PayloadDir "package.json") -Force
  Copy-Item (Join-Path $Root "package-lock.json") (Join-Path $PayloadDir "package-lock.json") -Force
  Copy-Item (Join-Path $Root "dist") (Join-Path $PayloadDir "dist") -Recurse -Force
  Copy-Item (Join-Path $Root "scripts") (Join-Path $PayloadDir "scripts") -Recurse -Force

  $PayloadSrcLib = Join-Path $PayloadDir "src\lib"
  New-Item -ItemType Directory -Path (Split-Path -Parent $PayloadSrcLib) -Force | Out-Null
  Copy-Item (Join-Path $Root "src\lib") $PayloadSrcLib -Recurse -Force

  Copy-Item (Join-Path $InstaladorDir ".env.ejemplo") (Join-Path $PayloadDir ".env.ejemplo") -Force

  $EnvLocal = Join-Path $Root ".env"
  if ($IncluirEnv -and (Test-Path $EnvLocal)) {
    Write-Host "    Incluyendo archivo .env local en el instalador (-IncluirEnv)." -ForegroundColor Yellow
    Copy-Item $EnvLocal (Join-Path $PayloadDir ".env") -Force
  }

  $DbLocal = Join-Path $Root "data\sif-print.db"
  if ($IncluirBaseDatos -and (Test-Path $DbLocal)) {
    Write-Host "    Exportando base de datos consolidada con datos de prueba (-IncluirBaseDatos)..." -ForegroundColor Yellow
    $SeedDir = Join-Path $PayloadDir "seed-data"
    New-Item -ItemType Directory -Path $SeedDir -Force | Out-Null
    $SeedDb = Join-Path $SeedDir "sif-print.db"
    $ExportJs = @"
import Database from 'better-sqlite3';
const origen = new Database(process.argv[1], { fileMustExist: true });
await origen.backup(process.argv[2]);
origen.close();
const copia = new Database(process.argv[2], { fileMustExist: true });
copia.prepare('DELETE FROM sesiones').run();
copia.close();
"@
    & $NodeExe --input-type=module -e $ExportJs $DbLocal $SeedDb
    if ($LASTEXITCODE -ne 0) { throw "No se pudo exportar la base de datos inicial." }
  }

  # Eliminar cualquier copia recursiva de crear-instalador si no hace falta en runtime
  $UnusedPackScript = Join-Path $PayloadDir "scripts\crear-instalador.ps1"
  if (Test-Path $UnusedPackScript) { Remove-Item $UnusedPackScript -Force }

  Write-Host "    Copiando dependencias de producción desde node_modules..." -ForegroundColor Gray
  $ProdPaths = (npm ls --omit=dev --parseable --all 2>$null) |
    Where-Object { $_ -and $_.StartsWith("$Root\node_modules\", [System.StringComparison]::OrdinalIgnoreCase) } |
    Sort-Object -Unique

  if (-not $ProdPaths -or $ProdPaths.Count -eq 0) {
    throw "No se pudieron listar las dependencias de producción con npm ls."
  }

  foreach ($PkgPath in $ProdPaths) {
    if (-not (Test-Path $PkgPath)) { continue }
    $Rel = $PkgPath.Substring($Root.Length + 1)
    $DestPkg = Join-Path $PayloadDir $Rel
    New-Item -ItemType Directory -Path $DestPkg -Force | Out-Null
    Get-ChildItem -Path $PkgPath -Force | Where-Object { $_.Name -ne "node_modules" } | ForEach-Object {
      Copy-Item -Path $_.FullName -Destination (Join-Path $DestPkg $_.Name) -Recurse -Force
    }
  }

  # Conservar solo el binario nativo de Windows x64 en el payload
  $PrebuildsDir = Join-Path $PayloadDir "node_modules\better-sqlite3\prebuilds"
  if (Test-Path $PrebuildsDir) {
    Get-ChildItem -Path $PrebuildsDir -File | Where-Object { $_.Name -ne "win32-x64.node" } | Remove-Item -Force
  }

  # Limpiar archivos innecesarios para reducir peso
  Remove-Item (Join-Path $PayloadDir "package-lock.json") -Force -ErrorAction SilentlyContinue

  Write-Host "[5/6] Empaquetando payload comprimido..." -ForegroundColor Cyan
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $PayloadZip = Join-Path $BuildDir "SIFPrintPayload.zip"
  [System.IO.Compression.ZipFile]::CreateFromDirectory($PayloadDir, $PayloadZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

  Write-Host "[6/6] Compilando instalador SIF-Print-Instalador.exe..." -ForegroundColor Cyan
  $InstallerExe = Join-Path $EntregableDir "SIF-Print-Instalador.exe"
  $NetDir = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319"
  & $CscPath /nologo /target:winexe /optimize+ /platform:anycpu `
    "/win32icon:$IcoPath" `
    "/out:$InstallerExe" `
    "/resource:$PayloadZip,SIFPrintPayload.zip" `
    /r:System.dll `
    /r:System.Drawing.dll `
    /r:System.Windows.Forms.dll `
    "/r:$NetDir\System.IO.Compression.dll" `
    "/r:$NetDir\System.IO.Compression.FileSystem.dll" `
    (Join-Path $InstaladorDir "Instalador.cs")
  if ($LASTEXITCODE -ne 0) { throw "Falló la compilación de Instalador.cs" }

  $Leeme = @"
SIF-Print - Paquete de instalación para Windows
================================================

Cómo instalar en la computadora del cliente:
1. Copia el archivo "SIF-Print-Instalador.exe" a la computadora.
2. Haz doble clic sobre él y pulsa "Instalar".
   (Si Windows muestra "Windows protegió su PC", pulsa "Más información" -> "Ejecutar de todas formas").
3. Al finalizar, aparecerá el ícono "SIF-Print" en el Escritorio.

Uso diario:
- Solo haz doble clic en el ícono "SIF-Print" del Escritorio.
- Se abrirá el sistema en una ventana limpia sin barras de navegador.
- Al cerrar la ventana con la X, el sistema se cierra de forma segura.
- Se guarda una copia de seguridad diaria automática en:
  %LOCALAPPDATA%\SIF-Print\respaldos

Cuentas iniciales (si es instalación nueva):
- Administrador: admin@sifprint.test / Admin123!
- Vendedor:      vendedor@sifprint.test / Vendedor123!

Configuración de facturación electrónica (APISUNAT pruebas):
- Haz clic derecho en el ícono de SIF-Print junto al reloj -> "Configurar comprobantes (.env)"
  o edita %LOCALAPPDATA%\SIF-Print\.env
"@
  Set-Content -Path (Join-Path $EntregableDir "LEEME.txt") -Value $Leeme -Encoding UTF8

  $SizeMb = [Math]::Round((Get-Item $InstallerExe).Length / 1MB, 2)
  Write-Host ""
  Write-Host "Instalador creado correctamente ($SizeMb MB):" -ForegroundColor Green
  Write-Host "  $InstallerExe"
}
finally {
  if (-not $ConservarBuild -and (Test-Path $BuildDir)) {
    Remove-Item -Path $BuildDir -Recurse -Force -ErrorAction SilentlyContinue
  }
  Pop-Location
}
