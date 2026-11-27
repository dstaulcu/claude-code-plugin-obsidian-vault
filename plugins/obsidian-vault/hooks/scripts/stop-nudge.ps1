# Stop hook: when a session has done real work (file edits outside the vault, git
# commits) that is not yet in a daily note, ask Claude once to log it before stopping.
#
# Rules, so it stays quiet most of the time:
#   - never when vault_path is unset or end_of_session_nudge is off
#   - never on a Stop that a Stop hook already continued (stop_hook_active)
#   - only once unlogged work reaches $WorkThreshold points
#     (edit or write outside the vault = 1, git commit = 3)
#   - a write to any daily note resets the count
#   - at most one nudge per $GapMinutes per session
# Any error exits 0 so a bug here can never trap a session.
# Windows PowerShell 5.1 compatible, ASCII-only.

$WorkThreshold = 3
$GapMinutes = 90

$ErrorActionPreference = 'Stop'
try {
    . (Join-Path $PSScriptRoot 'common.ps1')
    $hook = Read-HookInput
    if (-not $hook) { exit 0 }
    if ($hook.stop_hook_active -eq $true) { exit 0 }
    if (-not (Test-PluginFlag -Key 'end_of_session_nudge' -Default $true)) { exit 0 }

    $vault = Get-VaultRoot
    if (-not $vault) { exit 0 }
    $transcript = [string]$hook.transcript_path
    $sessionId = [string]$hook.session_id
    if (-not $transcript -or -not $sessionId -or -not (Test-Path -LiteralPath $transcript)) { exit 0 }

    $vaultKey = ConvertTo-ComparablePath $vault
    $dailyKey = ConvertTo-ComparablePath (Get-DailyNotesFolder -Vault $vault)

    # Per-session state: how far into the transcript we have read, unlogged work, last nudge.
    $stateFolder = Get-StateFolder
    $safeId = ($sessionId -replace '[^A-Za-z0-9_-]', '_')
    $stateFile = Join-Path $stateFolder "$safeId.json"
    $state = @{ lastLine = 0; work = 0; lastNudge = '' }
    if (Test-Path -LiteralPath $stateFile) {
        try {
            $saved = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
            $state.lastLine = [int]$saved.lastLine
            $state.work = [int]$saved.work
            $state.lastNudge = [string]$saved.lastNudge
        } catch { }
    }

    # Score one tool call. Returns -1 for a daily-note write (reset), else points of work.
    $scoreTool = {
        param([string]$Name, [string]$FilePath, [string]$Command)
        if (@('Edit', 'Write', 'MultiEdit', 'NotebookEdit') -contains $Name) {
            $p = ConvertTo-ComparablePath $FilePath
            if (-not $p) { return 0 }
            if ($dailyKey -and $p.StartsWith($dailyKey + '\')) { return -1 }
            if ($p.StartsWith($vaultKey + '\')) { return 0 }
            return 1
        }
        if ($Name -eq 'Bash' -or $Name -eq 'PowerShell') {
            if ($Command -match '\bgit\b[^\r\n|;&]*\bcommit\b') { return 3 }
        }
        return 0
    }

    # Read new transcript lines without blocking Claude Code's own writes.
    $lineNo = 0
    $stream = [System.IO.File]::Open($transcript, 'Open', 'Read', 'ReadWrite')
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
    try {
        while ($null -ne ($line = $reader.ReadLine())) {
            $lineNo++
            if ($lineNo -le $state.lastLine) { continue }
            if ($line.IndexOf('"tool_use"') -lt 0) { continue }

            $calls = @()
            try {
                $entry = $line | ConvertFrom-Json
                foreach ($block in @($entry.message.content)) {
                    if ($block.type -eq 'tool_use') {
                        $calls += , @([string]$block.name, [string]$block.input.file_path, [string]$block.input.command)
                    }
                }
            } catch {
                # Very long lines can defeat ConvertFrom-Json in 5.1: fall back to a rough match.
                $name = if ($line -match '"name"\s*:\s*"(\w+)"') { $Matches[1] } else { '' }
                $path = if ($line -match '"file_path"\s*:\s*"((?:[^"\\]|\\.)*)"') { $Matches[1].Replace('\\', '\') } else { '' }
                $cmd = if ($line -match '"command"\s*:\s*"((?:[^"\\]|\\.)*)"') { $Matches[1] } else { '' }
                $calls += , @($name, $path, $cmd)
            }

            foreach ($c in $calls) {
                $points = & $scoreTool $c[0] $c[1] $c[2]
                if ($points -lt 0) { $state.work = 0 } else { $state.work += $points }
            }
        }
    } finally {
        $reader.Dispose()
    }
    if ($lineNo -lt $state.lastLine) { $state.work = 0 }   # transcript was replaced
    $state.lastLine = $lineNo

    $nudge = $false
    if ($state.work -ge $WorkThreshold) {
        $nudge = $true
        if ($state.lastNudge) {
            try {
                $since = (Get-Date) - [datetime]::Parse($state.lastNudge, [Globalization.CultureInfo]::InvariantCulture)
                if ($since.TotalMinutes -lt $GapMinutes) { $nudge = $false }
            } catch { }
        }
    }
    if ($nudge) { $state.lastNudge = (Get-Date).ToString('s', [Globalization.CultureInfo]::InvariantCulture) }

    ($state | ConvertTo-Json -Compress) | Set-Content -LiteralPath $stateFile -Encoding ASCII
    Write-DebugLog "stop session=$safeId work=$($state.work) nudge=$nudge"

    # Tidy state files from sessions older than a week.
    Get-ChildItem -LiteralPath $stateFolder -Filter '*.json' -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-7) } |
        Remove-Item -Force -ErrorAction SilentlyContinue

    if (-not $nudge) { exit 0 }

    $note = Join-Path (Get-DailyNotesFolder -Vault $vault) ((Get-Date).ToString('yyyy-MM-dd') + '.md')
    $reason = @(
        "Before you stop: this session changed files or made commits, and none of it is in today's daily note yet ($note).",
        'If the work or a decision is worth a line in the user''s Obsidian vault, load the obsidian-vault:vault-upkeep skill and log it there now: past-tense bullets under Completed with facet tags, new to-dos where the skill puts them, and the repo''s tool note if the repo changed in a way worth noting.',
        'If nothing here is worth logging (trivial, exploratory, or the user said not to), do not write anything and do not mention this note; just finish.'
    ) -join ' '

    Write-HookJson @{ decision = 'block'; reason = $reason }
    exit 0
} catch {
    exit 0
}
