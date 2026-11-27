# Self-test for the obsidian-vault plugin hooks. Run on Windows from the repo root:
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests\Test-Hooks.ps1
# Builds a throwaway vault and fake transcripts in %TEMP%, runs each hook the way
# Claude Code does (JSON on stdin), and checks what comes back. Touches nothing else.

$ErrorActionPreference = 'Stop'
$scripts = Join-Path $PSScriptRoot '..\plugins\obsidian-vault\hooks\scripts' | Resolve-Path
$root = Join-Path $env:TEMP ('ov-hook-test-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$vault = Join-Path $root 'Vault With Spaces'
$daily = Join-Path $vault 'Daily Notes'
New-Item -ItemType Directory -Path $daily -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $root 'data') -Force | Out-Null

$env:CLAUDE_PLUGIN_OPTION_VAULT_PATH = $vault
$env:CLAUDE_PLUGIN_OPTION_DAILY_NOTES_FOLDER = 'Daily Notes'
$env:CLAUDE_PLUGIN_OPTION_END_OF_SESSION_NUDGE = 'true'
$env:CLAUDE_PLUGIN_DATA = Join-Path $root 'data'

$failures = 0
function Check([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Host "PASS  $Name" } else { Write-Host "FAIL  $Name" -ForegroundColor Red; $script:failures++ }
}

function Invoke-Hook([string]$Script, $InputObject) {
    $json = $InputObject | ConvertTo-Json -Compress -Depth 10
    $out = $json | & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $scripts $Script)
    return (($out | Out-String).Trim())
}

function Add-ToolUse([string]$Transcript, [string]$Name, [hashtable]$ToolInput) {
    $entry = @{
        type    = 'assistant'
        message = @{ role = 'assistant'; content = @(@{ type = 'tool_use'; id = 'toolu_' + [guid]::NewGuid().ToString('N'); name = $Name; input = $ToolInput }) }
    }
    Add-Content -LiteralPath $Transcript -Value ($entry | ConvertTo-Json -Compress -Depth 10) -Encoding UTF8
}

function New-Transcript([string]$Id) {
    $path = Join-Path $root "$Id.jsonl"
    Add-Content -LiteralPath $path -Value '{"type":"user","message":{"role":"user","content":"hello"}}' -Encoding UTF8
    return $path
}

try {
    # SessionStart
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 's0'; hook_event_name = 'SessionStart'; source = 'startup' }
    $ctx = ($out | ConvertFrom-Json).hookSpecificOutput.additionalContext
    Check 'session-start names the vault' ($ctx -like "*$vault*")
    Check 'session-start names today''s note' ($ctx -like ('*' + (Get-Date -Format 'yyyy-MM-dd') + '.md*'))
    Check 'session-start gives the ISO week link' ($ctx -match '\[\[\d{4}-W\d{2}\]\]')
    Check 'session-start names the tag review folder' ($ctx -like '*Tag reviews go in: 00-Inbox/Tag Reviews*')

    # Stop: small work, no nudge
    $t1 = New-Transcript 's1'
    $stop1 = @{ session_id = 's1'; transcript_path = $t1; hook_event_name = 'Stop'; stop_hook_active = $false }
    Add-ToolUse $t1 'Edit' @{ file_path = 'C:\code\demo\a.ps1'; old_string = 'a'; new_string = 'b' }
    Check 'one edit does not nudge' ((Invoke-Hook 'stop-nudge.ps1' $stop1) -eq '')

    # Stop: a commit pushes it over the threshold
    Add-ToolUse $t1 'Bash' @{ command = 'git add -A && git commit -m "fix"' }
    $out = Invoke-Hook 'stop-nudge.ps1' $stop1
    Check 'edit + commit nudges' ($out -ne '' -and ($out | ConvertFrom-Json).decision -eq 'block')

    # Stop continued by the hook: never nudge again
    $stop1.stop_hook_active = $true
    Check 'stop_hook_active stays quiet' ((Invoke-Hook 'stop-nudge.ps1' $stop1) -eq '')
    $stop1.stop_hook_active = $false

    # More work right away: gap not reached
    Add-ToolUse $t1 'Bash' @{ command = 'git commit -am "more"' }
    Check 'second nudge waits for the gap' ((Invoke-Hook 'stop-nudge.ps1' $stop1) -eq '')

    # Writing the daily note resets the count
    $t2 = New-Transcript 's2'
    $stop2 = @{ session_id = 's2'; transcript_path = $t2; hook_event_name = 'Stop'; stop_hook_active = $false }
    Add-ToolUse $t2 'Write' @{ file_path = 'C:/code/demo/b.ps1'; content = 'x' }
    Add-ToolUse $t2 'Bash' @{ command = 'git commit -m "b"' }
    Add-ToolUse $t2 'Edit' @{ file_path = (Join-Path $daily ((Get-Date -Format 'yyyy-MM-dd') + '.md')).Replace('\', '/'); old_string = 'TBD'; new_string = 'done' }
    Check 'logged work does not nudge' ((Invoke-Hook 'stop-nudge.ps1' $stop2) -eq '')

    # Edits inside the vault are upkeep, not work
    $t3 = New-Transcript 's3'
    $stop3 = @{ session_id = 's3'; transcript_path = $t3; hook_event_name = 'Stop'; stop_hook_active = $false }
    1..4 | ForEach-Object { Add-ToolUse $t3 'Edit' @{ file_path = (Join-Path $vault "10-Projects\P\note$_.md"); old_string = 'a'; new_string = 'b' } }
    Check 'vault edits do not nudge' ((Invoke-Hook 'stop-nudge.ps1' $stop3) -eq '')

    # Turned off
    $env:CLAUDE_PLUGIN_OPTION_END_OF_SESSION_NUDGE = 'false'
    $t4 = New-Transcript 's4'
    Add-ToolUse $t4 'Bash' @{ command = 'git commit -m "x"' }
    Check 'nudge off stays quiet' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's4'; transcript_path = $t4; stop_hook_active = $false }) -eq '')
    $env:CLAUDE_PLUGIN_OPTION_END_OF_SESSION_NUDGE = 'true'

    # No vault configured: both hooks silent
    $env:CLAUDE_PLUGIN_OPTION_VAULT_PATH = ''
    Check 'no vault: session-start silent' ((Invoke-Hook 'session-start.ps1' @{ session_id = 's5' }) -eq '')
    Check 'no vault: stop silent' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's5'; transcript_path = $t1; stop_hook_active = $false }) -eq '')
} finally {
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item Env:\CLAUDE_PLUGIN_OPTION_VAULT_PATH, Env:\CLAUDE_PLUGIN_OPTION_DAILY_NOTES_FOLDER, Env:\CLAUDE_PLUGIN_OPTION_END_OF_SESSION_NUDGE, Env:\CLAUDE_PLUGIN_DATA -ErrorAction SilentlyContinue
}

if ($failures -gt 0) { Write-Host "$failures check(s) failed" -ForegroundColor Red; exit 1 }
Write-Host 'All hook checks passed'
exit 0
