param(
 [string]$Projeto = 'D:\KIDY_SAFETECH_INTEGRACAO_20261208_130539',
 [string]$Base = 'I:\Meu Drive\DADOS_SALES_INT',
 [string]$Saida = '',
 [string]$Referencia = '',
 [switch]$Inicial
)
$ErrorActionPreference = 'Stop'
$UTF8 = New-Object System.Text.UTF8Encoding($false)
$Projeto = [IO.Path]::GetFullPath($Projeto)
Set-Location -LiteralPath $Projeto
if (!$Saida) { $Saida = Join-Path $env:LOCALAPPDATA ('KIDY_CARTEIRA_MATERIALIZADA_V5\' + (Get-Date -Format 'yyyyMMdd_HHmmss')) }
New-Item -ItemType Directory -Path $Saida -Force | Out-Null
$Log = Join-Path $Saida 'next.log'
$ErrLog = Join-Path $Saida 'next.err.log'
$Porta = 3018
$Mutex = New-Object System.Threading.Mutex($false, 'Local\KIDY_CARTEIRA_MATERIALIZADA_V5')
$TemMutex = $false
$Processo = $null
$PastaAPI = $null
$Ambiente = @{}
$Encerrar = $false
try {
 try { $TemMutex = $Mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $TemMutex = $true }
 if (!$TemMutex) { if ($Inicial) { throw 'Materializador em execucao.' }; Write-Host 'Materializador em execucao; ciclo ignorado.'; return }
 if (!(Test-Path -LiteralPath (Join-Path $Projeto 'node_modules\next\dist\bin\next'))) { throw 'Dependencias Next ausentes.' }
 if ((Test-Path -LiteralPath '.next/dev/lock') -or (Test-Path -LiteralPath '.next/lock')) { throw 'Projeto ocupado por outro Next. Carteira anterior preservada.' }
 if (Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue) { throw 'Porta local 3018 ocupada; nenhum processo externo sera encerrado.' }
 $Indice = Join-Path $Base 'KIDY_CARTEIRA02_INDICE_V5_PRIVADO.json'
 $Lista = Join-Path $Base 'SAFETECH_CODIGOS_PRIVADOS.json'
 $Atual = Join-Path $Base 'CARTEIRA CLIENTES ATUAL.xlsx'
 foreach ($p in @($Indice,$Lista,$Atual)) { if (!(Test-Path -LiteralPath $p -PathType Leaf)) { throw "Fonte local ausente: $p" } }
 $Node = (Get-Command node.exe -ErrorAction Stop).Source
 if ($Inicial -and (!(Test-Path -LiteralPath $Referencia -PathType Leaf))) { throw 'Referencia V5 inicial ausente.' }
 if (!$Inicial) {
    $T = Get-ScheduledTask -TaskName 'KIDY - INDICE CARTEIRA 02 V5' -ErrorAction SilentlyContinue
    if ($T -and $T.State -eq 'Running') { Write-Host 'Indice em atualizacao; ciclo ignorado para preservar consistencia.'; return }
 }
 $Token = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
 $Variaveis = @{
   KIDY_MATERIALIZAR_V5_LOCAL='1'; KIDY_MATERIALIZAR_V5_TOKEN=$Token; KIDY_MATERIALIZAR_V5_BASE=$Base;
   KIDY_MATERIALIZAR_V5_REFERENCIA=$(if($Inicial){$Referencia}else{''}); KIDY_CARTEIRA02_INDEX_REMOTE='0'; KIDY_CARTEIRA02_INDEX_FILE=$Indice;
   KIDY_SAFETECH_FILE=$Lista
 }
 foreach ($nome in $Variaveis.Keys) { $Ambiente[$nome]=[Environment]::GetEnvironmentVariable($nome,'Process'); [Environment]::SetEnvironmentVariable($nome,[string]$Variaveis[$nome],'Process') }
 $Rota = 'materializacao-v5-local-' + [guid]::NewGuid().ToString('N')
 $PastaAPI = Join-Path $Projeto ('src\app\api\' + $Rota)
 New-Item -ItemType Directory -Path $PastaAPI | Out-Null
 $Modelo = Join-Path $PSScriptRoot 'carteira-materializacao-rota.ts.txt'
 Copy-Item -LiteralPath $Modelo -Destination (Join-Path $PastaAPI 'route.ts')
 $Processo = Start-Process -FilePath $Node -ArgumentList @('node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port',"$Porta") -WorkingDirectory $Projeto -RedirectStandardOutput $Log -RedirectStandardError $ErrLog -PassThru -WindowStyle Hidden
 $Pronto = $false
 for ($i=0; $i -lt 90; $i++) { $Processo.Refresh(); if ($Processo.HasExited) { throw 'Servidor temporario encerrou.' }; if (Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue) { $Pronto=$true; break }; Start-Sleep -Seconds 2 }
 if (!$Pronto) { throw 'Servidor local nao iniciou.' }
 $Uri = "http://127.0.0.1:$Porta/api/$Rota"
 $Headers = @{'x-export-token'=$Token}
 Write-Host '=== MATERIALIZANDO CARTEIRA NO SUPABASE PRIVADO ===' -ForegroundColor Cyan
 $R = Invoke-RestMethod -UseBasicParsing -Uri $Uri -Method Post -Headers $Headers -TimeoutSec 480
 if (!$R.sucesso) { throw 'Materializacao nao confirmada.' }
 $R | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $Saida 'materializacao.json') -Encoding UTF8
 $R | Format-List
 Write-Host '=== CONSULTA FRIA AO SUPABASE ===' -ForegroundColor Cyan
 $A = Invoke-RestMethod -UseBasicParsing -Uri $Uri -Method Get -Headers $Headers -TimeoutSec 90
 $A | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $Saida 'sales-frio.json') -Encoding UTF8
 if (!$A.sucesso -or $A.clientes -ne $R.elegiveis -or $A.gruposRep -ne $R.gruposRep -or $A.rep368 -ne $R.rep368 -or $A.referencia -ne $R.referencia) { throw 'Divergencia na leitura apos materializacao.' }
 Write-Host "CONSULTA FRIA (tempo interno, sem compilacao dev): $($A.consultaMs) ms"
 Write-Host '=== CONSULTA QUENTE ===' -ForegroundColor Cyan
 $B = Invoke-RestMethod -UseBasicParsing -Uri $Uri -Method Get -Headers $Headers -TimeoutSec 90
 $B | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $Saida 'sales-quente.json') -Encoding UTF8
 if (!$B.sucesso -or $B.clientes -ne $A.clientes -or $B.gruposRep -ne $A.gruposRep -or $B.rep368 -ne $A.rep368 -or $B.referencia -ne $A.referencia) { throw 'Divergencia na consulta quente.' }
 Write-Host "CONSULTA QUENTE: $($B.consultaMs) ms"
 if ($Inicial -and ($A.clientes -ne 1998 -or $A.gruposRep -ne 1729 -or $A.rep368 -ne 0)) { throw 'Totais iniciais V5 divergentes.' }
 # Comparacao linha por linha (a rota ja compara com a V5 na primeira carga).
 $LinhasA = @($A.linhas | ForEach-Object { ($_ | ConvertTo-Json -Compress -Depth 5) } | Sort-Object)
 $LinhasB = @($B.linhas | ForEach-Object { ($_ | ConvertTo-Json -Compress -Depth 5) } | Sort-Object)
 if (Compare-Object $LinhasA $LinhasB) { throw 'Linhas frias e quentes divergentes.' }
 Write-Host "CLIENTES: $($A.clientes) | GRUPOS/REP: $($A.gruposRep) | REP 368: $($A.rep368) | DIFERENCA: ZERO"
 if ($A.consultaMs -gt 5000) { Write-Warning 'Consulta fria acima da meta de 5s. Conferir latencia em producao antes de declarar desempenho aprovado.' }
 Write-Host 'MATERIALIZACAO VALIDADA - SEM PUSH/DEPLOY' -ForegroundColor Green
} catch {
 Write-Warning "Falha na materializacao/auditoria. Nenhuma alteracao no codigo de producao. Logs: $Saida"
 if ($_.ErrorDetails.Message) { Write-Host $_.ErrorDetails.Message }
 if (Test-Path -LiteralPath $ErrLog) { Get-Content -LiteralPath $ErrLog -Tail 50 }
 throw
} finally {
 if ($Processo) {
   $Processo.Refresh()
   if (!$Processo.HasExited) { & taskkill.exe /PID $Processo.Id /T /F 2>&1 | Out-Null }
   try { $Processo.WaitForExit(10000) | Out-Null } catch {}
 }
 if ($PastaAPI -and (Test-Path -LiteralPath $PastaAPI)) { Remove-Item -LiteralPath $PastaAPI -Recurse -Force }
 # Eliminar apenas os tipos/cache dev do servidor temporario que nos iniciamos.
 if ($Processo -and !(Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue) -and (Test-Path -LiteralPath '.next/dev')) { Remove-Item -LiteralPath '.next/dev' -Recurse -Force -ErrorAction SilentlyContinue }
 foreach ($nome in $Ambiente.Keys) { [Environment]::SetEnvironmentVariable($nome,$Ambiente[$nome],'Process') }
 if ($TemMutex) { $Mutex.ReleaseMutex() }
 $Mutex.Dispose()
 Write-Host "RELATORIOS: $Saida"
}