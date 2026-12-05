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
    Check 'session-start names the backlog groom folder' ($ctx -like '*Backlog grooms go in: 00-Inbox/Backlog Grooms*')
    Check 'session-start puts proposed tags in Tags/_local by default' ($ctx -like '*Proposed tags go in: Tags/_local/*')
    Check 'session-start names the personal chores folder' ($ctx.Contains('Personal chores: ' + (Join-Path $vault '20-Areas\Chores') + ' (not created yet).'))
    Check 'session-start says there is no team vault' ($ctx -like '*Team vault: not set*')
    Check 'session-start gives the chores options' ($ctx.Contains("Chores options: --vault ""$vault"" --chores-folder ""20-Areas/Chores"" --member "))
    Check 'no chores folders: no morning offer' ($ctx -notlike '*obsidian-vault:morning*')

    # Chores: a team vault, and the morning routine offered once a day
    $team = Join-Path $root 'Team Vault'
    New-Item -ItemType Directory -Path (Join-Path $team 'Chores') -Force | Out-Null
    $env:CLAUDE_PLUGIN_OPTION_TEAM_VAULT_PATH = $team
    $env:CLAUDE_PLUGIN_OPTION_CHORE_MEMBER_NAME = 'Dave'
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 'sc1'; hook_event_name = 'SessionStart'; source = 'startup' }
    $ctx = ($out | ConvertFrom-Json).hookSpecificOutput.additionalContext
    Check 'session-start names the team chores and to-do list' ($ctx.Contains("Team vault: $team. Team chores: " + (Join-Path $team 'Chores') + ' (exists). Team to-do list: Team To Do.md.'))
    Check 'chores options name the team vault and member' ($ctx.Contains("--member ""Dave"" --stale-margin 30 --team-vault ""$team"" --team-chores-folder ""Chores"" --team-todo-note ""Team To Do.md"""))
    Check 'first session today offers the morning routine' ($ctx -like '*first session today*/obsidian-vault:morning*')
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 'sc2'; hook_event_name = 'SessionStart'; source = 'startup' }
    Check 'second session today does not offer it again' ((($out | ConvertFrom-Json).hookSpecificOutput.additionalContext) -notlike '*obsidian-vault:morning*')
    $tc = New-Transcript 'sc3'
    Add-ToolUse $tc 'Write' @{ file_path = (Join-Path $team 'Chores\Runs\Check\2026-12-05-dave.md'); content = 'x' }
    Add-ToolUse $tc 'Edit' @{ file_path = (Join-Path $team 'Chores\Runs\Check\2026-12-05-dave.md'); old_string = 'x'; new_string = 'y' }
    Add-ToolUse $tc 'Edit' @{ file_path = (Join-Path $team 'Team To Do.md'); old_string = 'x'; new_string = 'y' }
    Check 'writes in the team vault do not nudge' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 'sc3'; transcript_path = $tc; stop_hook_active = $false }) -eq '')
    $env:CLAUDE_PLUGIN_OPTION_TEAM_VAULT_PATH = Join-Path $root 'Unplugged Drive'
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 'sc4'; hook_event_name = 'SessionStart'; source = 'startup' }
    Check 'missing team vault is reported, not used' ((($out | ConvertFrom-Json).hookSpecificOutput.additionalContext) -like '*Unplugged Drive is set but there is no folder there*')
    Remove-Item Env:\CLAUDE_PLUGIN_OPTION_TEAM_VAULT_PATH, Env:\CLAUDE_PLUGIN_OPTION_CHORE_MEMBER_NAME

    # Folder settings may be a full path inside the vault (not joined onto it a second time)
    $env:CLAUDE_PLUGIN_OPTION_DAILY_NOTES_FOLDER = $daily.Replace('\', '/')
    $note0 = Join-Path $daily ((Get-Date -Format 'yyyy-MM-dd') + '.md')
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 's0b'; hook_event_name = 'SessionStart'; source = 'startup' }
    $ctx = ($out | ConvertFrom-Json).hookSpecificOutput.additionalContext
    Check 'full-path daily notes folder is not doubled' ($ctx.Contains("Today's daily note: $note0 ("))
    $t0 = New-Transcript 's0c'
    Add-ToolUse $t0 'Write' @{ file_path = 'C:/code/demo/c.ps1'; content = 'x' }
    Add-ToolUse $t0 'Bash' @{ command = 'git commit -m "c"' }
    Add-ToolUse $t0 'Edit' @{ file_path = $note0; old_string = 'TBD'; new_string = 'done' }
    Check 'full-path daily notes folder: logged work does not nudge' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's0c'; transcript_path = $t0; stop_hook_active = $false }) -eq '')
    $env:CLAUDE_PLUGIN_OPTION_DAILY_NOTES_FOLDER = 'Daily Notes'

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

    # Repo Tools pages
    $hasGit = [bool](Get-Command git -ErrorAction SilentlyContinue)
    if (-not $hasGit) {
        Write-Host 'SKIP  repo page checks (git not on PATH)'
    } else {
        $repoDir = Join-Path $root 'code\demo-repo'
        $subDir = Join-Path $repoDir 'src'
        New-Item -ItemType Directory -Path $subDir -Force | Out-Null
        Set-Content -LiteralPath (Join-Path $repoDir 'README.md') -Value "# Demo Repo`n`nA demo." -Encoding ASCII
        $ErrorActionPreference = 'Continue'
        & git -C $repoDir init -q 2>$null | Out-Null
        & git -C $repoDir add -A 2>$null | Out-Null
        & git -C $repoDir -c user.name=Test -c user.email=test@example.invalid commit -q -m init 2>$null | Out-Null
        & git -C $repoDir remote add origin 'git@github.com:example/demo-repo.git' 2>$null | Out-Null
        $ErrorActionPreference = 'Stop'

        $tools = Join-Path $vault '30-Resources\Tools'
        New-Item -ItemType Directory -Path $tools -Force | Out-Null
        $today = Get-Date -Format 'yyyy-MM-dd'
        function Get-StartContext([string]$Cwd) {
            $o = Invoke-Hook 'session-start.ps1' @{ session_id = 'r0'; hook_event_name = 'SessionStart'; source = 'startup'; cwd = $Cwd }
            return ($o | ConvertFrom-Json).hookSpecificOutput.additionalContext
        }

        $ctx = Get-StartContext $subDir
        Check 'repo page missing is reported' ($ctx -like '*example/demo-repo*no Tools page*' -and $ctx -like '*demo-repo\readme.md*')
        Check 'missing page gets the remote link' ($ctx -like '*under the page*title*https://github.com/example/demo-repo)*')

        # Stop: once per session, even without other work
        $t6 = New-Transcript 's6'
        $stop6 = @{ session_id = 's6'; transcript_path = $t6; hook_event_name = 'Stop'; stop_hook_active = $false; cwd = $repoDir }
        $out = Invoke-Hook 'stop-nudge.ps1' $stop6
        Check 'missing repo page nudges at stop' ($out -ne '' -and ($out | ConvertFrom-Json).reason -like '*no Tools page*')
        Check 'repo page nudge only once per session' ((Invoke-Hook 'stop-nudge.ps1' $stop6) -eq '')

        # Stop: a write to the Tools folder settles it
        $t7 = New-Transcript 's7'
        Add-ToolUse $t7 'Write' @{ file_path = (Join-Path $tools 'demo-repo\readme.md'); content = 'x' }
        Check 'tools page write stays quiet' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's7'; transcript_path = $t7; stop_hook_active = $false; cwd = $repoDir }) -eq '')

        # Page matched by its repo: frontmatter, in a differently named folder, up to date
        $pageDir = Join-Path $tools 'Demo Repo Notes'
        New-Item -ItemType Directory -Path $pageDir -Force | Out-Null
        $page = Join-Path $pageDir 'readme.md'
        Set-Content -LiteralPath $page -Value "---`ntool: Demo Repo`nrepo: https://github.com/Example/demo-repo`nupdated: $today`n---`n# Demo Repo" -Encoding UTF8
        $ctx = Get-StartContext $repoDir
        Check 'repo page found by repo frontmatter' ($ctx -like '*Its Tools page is*Demo Repo Notes*')
        Check 'page without a remote link is reported' ($ctx -like '*no link to the remote yet*(https://github.com/example/demo-repo)*')
        $t10 = New-Transcript 's10'
        $out = Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's10'; transcript_path = $t10; stop_hook_active = $false; cwd = $repoDir }
        Check 'missing remote link nudges at stop' ($out -ne '' -and ($out | ConvertFrom-Json).reason -like '*no link to the remote*')

        # The link in the body settles it (the frontmatter repo: alone does not)
        Set-Content -LiteralPath $page -Value "---`ntool: Demo Repo`nrepo: https://github.com/Example/demo-repo`nupdated: $today`n---`n# Demo Repo`n`nRepo: [example/demo-repo](https://github.com/example/demo-repo)" -Encoding UTF8
        $ctx = Get-StartContext $repoDir
        Check 'page with a remote link is current' ($ctx -like '*Its Tools page is*Demo Repo Notes*' -and $ctx -notlike '*no link to the remote*')
        $t11 = New-Transcript 's11'
        Check 'current page with link: stop silent' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's11'; transcript_path = $t11; stop_hook_active = $false; cwd = $repoDir }) -eq '')

        # README newer than the page
        Set-Content -LiteralPath $page -Value "---`ntool: Demo Repo`nrepo: https://github.com/example/demo-repo`nupdated: 2000-01-01`n---`n# Demo Repo" -Encoding UTF8
        $ctx = Get-StartContext $repoDir
        Check 'stale repo page is reported' ($ctx -like '*last updated 2000-01-01*README changed*')
        $t8 = New-Transcript 's8'
        $out = Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's8'; transcript_path = $t8; stop_hook_active = $false; cwd = $repoDir }
        Check 'stale repo page nudges at stop' ($out -ne '' -and ($out | ConvertFrom-Json).reason -like '*refresh*')

        # readme_sync: off keeps the page but stops refreshes
        Set-Content -LiteralPath $page -Value "---`ntool: Demo Repo`nrepo: https://github.com/example/demo-repo`nupdated: 2000-01-01`nreadme_sync: off`n---`n# Demo Repo" -Encoding UTF8
        $ctx = Get-StartContext $repoDir
        Check 'readme_sync off is not stale' ($ctx -like '*Its Tools page is*' -and $ctx -notlike '*README changed*')
        Remove-Item -LiteralPath $pageDir -Recurse -Force

        # Listed under "Not documented" in the index: nothing said
        Set-Content -LiteralPath (Join-Path $tools 'Code Projects Index.md') -Value "# Code Projects Index`n`n## Not documented`n``scratch``, ``demo-repo``" -Encoding UTF8
        $ctx = Get-StartContext $repoDir
        Check 'not-documented repo is skipped' ($ctx -notlike '*Git repo for this session*')
        Remove-Item -LiteralPath (Join-Path $tools 'Code Projects Index.md') -Force

        # Feature switched off
        $env:CLAUDE_PLUGIN_OPTION_REPO_TOOL_PAGES = 'false'
        $ctx = Get-StartContext $repoDir
        Check 'repo_tool_pages off is silent' ($ctx -notlike '*Git repo for this session*')
        $t9 = New-Transcript 's9'
        Check 'repo_tool_pages off: stop silent' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's9'; transcript_path = $t9; stop_hook_active = $false; cwd = $repoDir }) -eq '')
        Remove-Item Env:\CLAUDE_PLUGIN_OPTION_REPO_TOOL_PAGES

        # Not a repo: nothing said
        $ctx = Get-StartContext $daily
        Check 'outside a repo: no repo line' ($ctx -notlike '*Git repo for this session*')
    }

    # vault_path names a missing folder: point at setup-vault every session, stop silent
    $missing = Join-Path $root 'No Vault Here'
    $env:CLAUDE_PLUGIN_OPTION_VAULT_PATH = $missing
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 's12'; hook_event_name = 'SessionStart'; source = 'startup' }
    $ctx = ($out | ConvertFrom-Json).hookSpecificOutput.additionalContext
    Check 'missing vault folder points at setup-vault' ($ctx -like '*/obsidian-vault:setup-vault*' -and $ctx.Contains($missing))
    Check 'missing vault folder gives setup options' ($ctx -like '*Setup options: --daily-folder "Daily Notes"*')
    Check 'setup options name the review folders' ($ctx -like '*--tag-review-folder "00-Inbox/Tag Reviews" --backlog-review-folder "00-Inbox/Backlog Grooms"*')
    Check 'no plugin_list: no --plugin-list option' ($ctx -notlike '*--plugin-list*')
    $env:CLAUDE_PLUGIN_OPTION_PLUGIN_LIST = 'C:\Lists\my plugins.json'
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 's12b'; hook_event_name = 'SessionStart'; source = 'startup' }
    $ctx = ($out | ConvertFrom-Json).hookSpecificOutput.additionalContext
    Check 'plugin_list is passed to setup' ($ctx -like '*--plugin-list "C:\Lists\my plugins.json"*')
    Remove-Item Env:\CLAUDE_PLUGIN_OPTION_PLUGIN_LIST
    Check 'missing vault folder: no daily note line' ($ctx -notlike '*Today''s daily note*')
    Check 'missing vault folder: stop silent' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's12'; transcript_path = $t1; stop_hook_active = $false }) -eq '')

    # vault_path names an empty folder: point at setup-vault, and never nudge a write into it
    $emptyVault = Join-Path $root 'Empty Vault'
    New-Item -ItemType Directory -Path $emptyVault -Force | Out-Null
    $env:CLAUDE_PLUGIN_OPTION_VAULT_PATH = $emptyVault
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 's13'; hook_event_name = 'SessionStart'; source = 'startup' }
    $ctx = ($out | ConvertFrom-Json).hookSpecificOutput.additionalContext
    Check 'empty vault folder points at setup-vault' ($ctx -like '*empty folder*/obsidian-vault:setup-vault*')
    $t13 = New-Transcript 's13'
    Add-ToolUse $t13 'Bash' @{ command = 'git commit -m "x"' }
    Add-ToolUse $t13 'Write' @{ file_path = 'C:/code/demo/d.ps1'; content = 'x' }
    Check 'empty vault folder: stop silent' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's13'; transcript_path = $t13; stop_hook_active = $false }) -eq '')
    Check 'empty vault folder is left empty' (@(Get-ChildItem -LiteralPath $emptyVault -Force).Count -eq 0)

    # No vault configured: a one-time pointer at setup-vault, then both hooks silent
    $env:CLAUDE_PLUGIN_OPTION_VAULT_PATH = ''
    $out = Invoke-Hook 'session-start.ps1' @{ session_id = 's5'; hook_event_name = 'SessionStart'; source = 'startup' }
    Check 'no vault: first session points at setup-vault once' ($out -ne '' -and ($out | ConvertFrom-Json).hookSpecificOutput.additionalContext -like '*vault_path setting is empty*/obsidian-vault:setup-vault*')
    Check 'no vault: later sessions silent' ((Invoke-Hook 'session-start.ps1' @{ session_id = 's5b' }) -eq '')
    Check 'no vault: stop silent' ((Invoke-Hook 'stop-nudge.ps1' @{ session_id = 's5'; transcript_path = $t1; stop_hook_active = $false }) -eq '')
} finally {
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item Env:\CLAUDE_PLUGIN_OPTION_VAULT_PATH, Env:\CLAUDE_PLUGIN_OPTION_DAILY_NOTES_FOLDER, Env:\CLAUDE_PLUGIN_OPTION_END_OF_SESSION_NUDGE, Env:\CLAUDE_PLUGIN_OPTION_REPO_TOOL_PAGES, Env:\CLAUDE_PLUGIN_DATA -ErrorAction SilentlyContinue
}

if ($failures -gt 0) { Write-Host "$failures check(s) failed" -ForegroundColor Red; exit 1 }
Write-Host 'All hook checks passed'
exit 0
