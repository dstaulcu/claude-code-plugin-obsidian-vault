# SessionStart hook: tell the session where the vault and today's daily note are.
# Prints nothing (and changes nothing) when vault_path is not set.
# Windows PowerShell 5.1 compatible, ASCII-only.

$ErrorActionPreference = 'Stop'
try {
    . (Join-Path $PSScriptRoot 'common.ps1')
    $null = Read-HookInput

    $vault = Get-VaultRoot
    if (-not $vault) { exit 0 }

    $now = Get-Date
    $dailyFolder = Get-DailyNotesFolder -Vault $vault
    $note = Join-Path $dailyFolder ($now.ToString('yyyy-MM-dd') + '.md')
    $state = if (Test-Path -LiteralPath $note) { 'exists' } else { 'not created yet' }
    $week = Get-IsoWeekLabel -Date $now
    $tagsFolder = Get-PluginOption -Key 'proposed_tags_folder' -Default 'Tags/example-org/example-component'
    $reviewFolder = Get-PluginOption -Key 'tag_review_folder' -Default '00-Inbox/Tag Reviews'
    $registry = Get-PluginOption -Key 'tag_registry' -Default ''
    if ($registry -eq '') { $registry = '(not set; use the Tag Registry Client settings)' }
    $clone = Get-PluginOption -Key 'tag_registry_clone' -Default ''
    if ($clone -eq '') { $clone = '(not set; team proposals are off)' }

    $lines = @(
        'Obsidian vault plugin is on for this session.',
        "Vault: $vault",
        "Today's daily note: $note ($state; week link [[$week]]).",
        "Proposed tags go in: $tagsFolder/<facet>/<name>.md",
        "Tag reviews go in: $reviewFolder",
        "Tag registry: $registry",
        "Registry clone: $clone",
        'Before you read or write anything in the vault, load the obsidian-vault:vault-upkeep skill and follow it.',
        'As this session does meaningful work or reaches decisions, log them as tagged bullets in today''s daily note, put new to-dos where the skill says, and update the repo''s tool note when a repo changes in a way worth noting.',
        'Do not log trivia, secrets, or anything the user asks to keep out of the vault.'
    )

    Write-HookJson @{
        hookSpecificOutput = @{
            hookEventName     = 'SessionStart'
            additionalContext = ($lines -join "`n")
        }
    }
    exit 0
} catch {
    exit 0
}
