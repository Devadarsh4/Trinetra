param(
    [string]$ApiUrl = "http://127.0.0.1:8000",
    [string]$Train = "12345",
    [string]$Coach = "S1",
    [string]$Source = "config",
    [switch]$Simulated
)

$ErrorActionPreference = "Stop"
$python = ".\.venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    Write-Error "Run .\start.ps1 once to create the project virtual environment and install dependencies."
}

$arguments = @("backend\camera_agent.py", "--api", $ApiUrl, "--train", $Train, "--coach", $Coach, "--source", $Source)
if ($Simulated) { $arguments += "--simulated" }
& $python @arguments
