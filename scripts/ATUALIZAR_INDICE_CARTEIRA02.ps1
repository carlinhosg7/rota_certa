param([string]$Base='I:\Meu Drive\DADOS_SALES_INT',[string]$Node='node.exe')
$ErrorActionPreference='Stop'
$LogDir=Join-Path $env:LOCALAPPDATA 'KIDY_CARTEIRA02_INDICE'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
$Log=Join-Path $LogDir ('indice_'+(Get-Date -Format 'yyyyMMdd')+'.log')
Add-Content -LiteralPath $Log -Value ("=== "+(Get-Date -Format 's')+" ===")
& $Node (Join-Path $PSScriptRoot 'atualizar-indice-carteira02.mjs') $Base *>> $Log
exit $LASTEXITCODE