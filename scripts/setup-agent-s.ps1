$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$RuntimePath = Join-Path $env:USERPROFILE "Terra\agent-s\.venv"
$RuntimeParent = Split-Path -Parent $RuntimePath
$null = New-Item -ItemType Directory -Force -Path $RuntimeParent
$PythonPath = Join-Path $RuntimePath "Scripts\python.exe"

try {
    py -3.12 --version | Out-Null
} catch {
    throw "Agent S3 için Python 3.12 gerekli. python.org veya winget ile Python.Python.3.12 kur."
}

if (-not (Test-Path -LiteralPath $PythonPath)) {
    py -3.12 -m venv $RuntimePath
}

& $PythonPath -m pip install --upgrade pip
& $PythonPath -m pip install "gui-agents @ git+https://github.com/simular-ai/Agent-S.git@20a80fc5f3988750668ab8689e30086eef879a7e"

$TesseractPath = Join-Path $env:ProgramFiles "Tesseract-OCR\tesseract.exe"
if (-not (Test-Path -LiteralPath $TesseractPath)) {
    winget install --id UB-Mannheim.TesseractOCR --exact --silent --accept-source-agreements --accept-package-agreements
}

Write-Host "Agent S3 ve Python bağımlılıkları Terra için kuruldu."
