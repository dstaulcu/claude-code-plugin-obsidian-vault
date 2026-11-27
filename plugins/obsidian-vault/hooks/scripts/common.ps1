# Shared helpers for the obsidian-vault plugin hooks.
# Windows PowerShell 5.1 compatible. Keep this file ASCII-only: 5.1 reads
# BOM-less scripts in the ANSI code page.

function Get-PluginOption {
    param([string]$Key, [string]$Default = '')
    # Claude Code exports plugin userConfig values as CLAUDE_PLUGIN_OPTION_<KEY>.
    foreach ($name in @("CLAUDE_PLUGIN_OPTION_$($Key.ToUpperInvariant())", "CLAUDE_PLUGIN_OPTION_$Key")) {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($null -ne $value -and $value.Trim() -ne '') { return $value.Trim() }
    }
    return $Default
}

function Test-PluginFlag {
    param([string]$Key, [bool]$Default = $true)
    $value = Get-PluginOption -Key $Key -Default ''
    if ($value -eq '') { return $Default }
    return @('1', 'true', 'yes', 'on') -contains $value.ToLowerInvariant()
}

function Get-VaultRoot {
    # Returns the vault folder, or $null when it is not set or does not exist.
    $vault = Get-PluginOption -Key 'vault_path'
    if ($vault -eq '') { return $null }
    $vault = [Environment]::ExpandEnvironmentVariables($vault)
    if (-not (Test-Path -LiteralPath $vault -PathType Container)) { return $null }
    return (Resolve-Path -LiteralPath $vault).ProviderPath.TrimEnd('\', '/')
}

function Get-DailyNotesFolder {
    param([string]$Vault)
    $folder = Get-PluginOption -Key 'daily_notes_folder' -Default 'Daily Notes'
    return (Join-Path $Vault $folder)
}

function Get-IsoWeekLabel {
    # ISO-8601 week, e.g. 2026-W48 (matches the GGGG-[W]WW format in the Daily template).
    param([datetime]$Date = (Get-Date))
    $dayIndex = ([int]$Date.DayOfWeek + 6) % 7          # Monday = 0 ... Sunday = 6
    $thursday = $Date.Date.AddDays(3 - $dayIndex)
    $week = [math]::Floor(($thursday.DayOfYear - 1) / 7) + 1
    return ('{0}-W{1:D2}' -f $thursday.Year, [int]$week)
}

function ConvertTo-ComparablePath {
    param([string]$Path)
    if (-not $Path) { return '' }
    return $Path.Replace('/', '\').TrimEnd('\').ToLowerInvariant()
}

function Read-HookInput {
    # Claude Code sends the hook input as one JSON object on stdin.
    try {
        $raw = [Console]::In.ReadToEnd()
        if ($raw -and $raw.Trim() -ne '') { return ($raw | ConvertFrom-Json) }
    } catch { }
    return $null
}

function Write-HookJson {
    param($Object)
    try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }
    [Console]::Out.Write(($Object | ConvertTo-Json -Depth 5 -Compress))
}

function Get-StateFolder {
    $base = $env:CLAUDE_PLUGIN_DATA
    if (-not $base) { $base = Join-Path $env:TEMP 'claude-obsidian-vault-plugin' }
    $folder = Join-Path $base 'sessions'
    if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder -Force | Out-Null }
    return $folder
}

function Write-DebugLog {
    param([string]$Message)
    if (-not $env:OBSIDIAN_VAULT_PLUGIN_DEBUG) { return }
    try {
        $log = Join-Path (Split-Path (Get-StateFolder) -Parent) 'debug.log'
        Add-Content -LiteralPath $log -Value ('{0:s} {1}' -f (Get-Date), $Message)
    } catch { }
}
