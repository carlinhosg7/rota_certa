$ErrorActionPreference = 'Stop'

$Projeto = 'D:\KIDY_SAFETECH_INTEGRACAO_20261208_130539'

$Logs = 'D:\KIDY_DIAG360_MATERIALIZADO\LOGS'

New-Item -ItemType Directory `
    -Path $Logs -Force | Out-Null

$Log = Join-Path $Logs (
    'DIAG360_' + (Get-Date -Format 'yyyyMMdd_HHmmss') + '.log'
)

$Trava = $null
$Transcricao = $false
$CodigoFinal = 1

$Variaveis = @(
    'NODE_OPTIONS',
    'KIDY_DIAG360_MATERIALIZADO',
    'KIDY_CARTEIRA_ESPELHO',
    'KIDY_FINANCEIRO_ESPELHO'
)

$AmbienteAnterior = @{}

foreach ($Nome in $Variaveis) {
    $AmbienteAnterior[$Nome] =
        [Environment]::GetEnvironmentVariable($Nome, 'Process')
}

try {

    $Trava = [System.IO.File]::Open(
        (Join-Path $Logs 'diag360.lock'),
        [System.IO.FileMode]::OpenOrCreate,
        [System.IO.FileAccess]::ReadWrite,
        [System.IO.FileShare]::None
    )

    Start-Transcript -Path $Log -Force | Out-Null

    $Transcricao = $true

    Set-Location $Projeto

    $env:NODE_OPTIONS = '--conditions=react-server --max-old-space-size=3072'

    # Obriga o gerador a consultar a origem oficial.
    # Nao permite gerar snapshot a partir de outro snapshot.

    $env:KIDY_DIAG360_MATERIALIZADO = '0'
    $env:KIDY_CARTEIRA_ESPELHO = '0'
    $env:KIDY_FINANCEIRO_ESPELHO = '0'

    Write-Host '=== GERANDO DIAG360 OFICIAL ==='

    & node --env-file=.env.local `
        '.\node_modules\tsx\dist\cli.mjs' `
        'scripts/materializar-diag360-oficial.ts'

    if ($LASTEXITCODE -ne 0) {
        throw 'Falha na materializacao.'
    }

    Write-Host '=== PUBLICANDO SNAPSHOT ==='

    & node --env-file=.env.local `
        '.\node_modules\tsx\dist\cli.mjs' `
        'scripts/publicar-diag360-privado.ts'

    if ($LASTEXITCODE -ne 0) {
        throw 'Falha na publicacao privada.'
    }

    Write-Host '=== APLICANDO RETENCAO ==='

    & node --env-file=.env.local `
        '.\node_modules\tsx\dist\cli.mjs' `
        'scripts/retencao-diag360.ts'

    if ($LASTEXITCODE -ne 0) {
        throw 'Falha na retencao.'
    }

    $CodigoFinal = 0

    Write-Host '=== DIAG360 ATUALIZADO COM SUCESSO ===' `
        -ForegroundColor Green

} catch {

    Write-Host $_.Exception.Message -ForegroundColor Red

} finally {

    foreach ($Nome in $Variaveis) {
        [Environment]::SetEnvironmentVariable(
            $Nome,
            $AmbienteAnterior[$Nome],
            'Process'
        )
    }

    if ($Transcricao) {
        Stop-Transcript | Out-Null
    }

    if ($null -ne $Trava) {
        $Trava.Dispose()
    }
}

exit $CodigoFinal