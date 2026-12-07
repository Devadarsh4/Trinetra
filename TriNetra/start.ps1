$ErrorActionPreference = "Stop"

if (-not (Test-Path ".\.venv\Scripts\python.exe")) {
    python -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw "Could not create the Python virtual environment." }
}

& .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
if ($LASTEXITCODE -ne 0) { throw "Could not install backend requirements." }

$certificate = $env:TRINETRA_SSL_CERTFILE
$privateKey = $env:TRINETRA_SSL_KEYFILE
if (($certificate -and -not $privateKey) -or (-not $certificate -and $privateKey)) {
    throw "Set both TRINETRA_SSL_CERTFILE and TRINETRA_SSL_KEYFILE, or neither."
}

$scheme = "http"
$uvicornArgs = @("main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8000")
if ($certificate) {
    $scheme = "https"
    $uvicornArgs += @("--ssl-certfile", $certificate, "--ssl-keyfile", $privateKey)
}

Write-Host "TriNetra is starting on ${scheme}://0.0.0.0:8000 (open ${scheme}://localhost:8000 on this machine)."
& .\.venv\Scripts\python.exe -m uvicorn @uvicornArgs
