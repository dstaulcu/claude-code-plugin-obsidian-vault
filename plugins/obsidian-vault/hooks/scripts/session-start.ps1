# SessionStart hook: tell the session where the vault and today's daily note are.
# With no vault to work with, points the session at /obsidian-vault:setup-vault instead:
# every session when vault_path names a missing or empty folder, and only once (per
# install) when vault_path is empty, since an empty setting also means "hooks off".
# Windows PowerShell 5.1 compatible, ASCII-only.

$ErrorActionPreference = 'Stop'
try {
    . (Join-Path $PSScriptRoot 'common.ps1')
    $hook = Read-HookInput

    $vault = Get-VaultRoot
    if (-not $vault) {
        $setup = Get-VaultSetupState
        if (-not $setup) { exit 0 }
        $daily = Get-PluginOption -Key 'daily_notes_folder' -Default 'Daily Notes'
        $tools = Get-PluginOption -Key 'tools_folder' -Default '30-Resources/Tools'
        $tags = Get-PluginOption -Key 'proposed_tags_folder' -Default 'Tags/_local'
        $tagReviews = Get-PluginOption -Key 'tag_review_folder' -Default '00-Inbox/Tag Reviews'
        $backlogReviews = Get-PluginOption -Key 'backlog_review_folder' -Default '00-Inbox/Backlog Grooms'
        $options = "Setup options: --daily-folder ""$daily"" --tools-folder ""$tools"" --proposed-tags-folder ""$tags"" --tag-review-folder ""$tagReviews"" --backlog-review-folder ""$backlogReviews"""
        $pluginList = Get-PluginOption -Key 'plugin_list' -Default ''
        if ($pluginList -ne '') { $options += " --plugin-list ""$([Environment]::ExpandEnvironmentVariables($pluginList))""" }
        $how = 'Mention it once in this session, in one line and without interrupting the user''s task (in your first reply if they ask about Obsidian, notes or to-dos, otherwise when you finish their first request)'
        $msg = $null
        switch ($setup.State) {
            'unset' {
                $marker = Join-Path (Split-Path (Get-StateFolder) -Parent) 'setup-hint-shown'
                if (-not (Test-Path -LiteralPath $marker)) {
                    New-Item -ItemType File -Path $marker -Force | Out-Null
                    $msg = @(
                        'The obsidian-vault plugin is installed, but its vault_path setting is empty, so its hooks are off. This note is shown only once.',
                        "$how`: they can point the plugin at their Obsidian vault in /plugin (pick obsidian-vault, set the vault folder), or, if they have no vault yet, run /obsidian-vault:setup-vault to create one.",
                        $options
                    )
                }
            }
            'missing' {
                $msg = @(
                    "The obsidian-vault plugin's vault_path is set to $($setup.Path), but there is no folder there, so the plugin's hooks are off.",
                    "$how`: they can fix the vault folder in /plugin (pick obsidian-vault), or run /obsidian-vault:setup-vault to create a new vault at that path.",
                    $options
                )
            }
            'empty' {
                $msg = @(
                    "The obsidian-vault plugin's vault_path is set to $($setup.Path), which is an empty folder, so the plugin's hooks are off.",
                    "$how`: they can run /obsidian-vault:setup-vault to set up a vault in that folder, or point the plugin at their existing vault in /plugin (pick obsidian-vault).",
                    $options
                )
            }
        }
        if ($msg) {
            Write-HookJson @{
                hookSpecificOutput = @{
                    hookEventName     = 'SessionStart'
                    additionalContext = ($msg -join "`n")
                }
            }
        }
        exit 0
    }

    $now = Get-Date
    $dailyFolder = Get-DailyNotesFolder -Vault $vault
    $note = Join-Path $dailyFolder ($now.ToString('yyyy-MM-dd') + '.md')
    $state = if (Test-Path -LiteralPath $note) { 'exists' } else { 'not created yet' }
    $week = Get-IsoWeekLabel -Date $now
    $tagsFolder = Get-PluginOption -Key 'proposed_tags_folder' -Default 'Tags/_local'
    $reviewFolder = Get-PluginOption -Key 'tag_review_folder' -Default '00-Inbox/Tag Reviews'
    $backlogFolder = Get-PluginOption -Key 'backlog_review_folder' -Default '00-Inbox/Backlog Grooms'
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
        "Backlog grooms go in: $backlogFolder",
        "Tag registry: $registry",
        "Registry clone: $clone",
        'Before you read or write anything in the vault, load the obsidian-vault:vault-upkeep skill and follow it.',
        'As this session does meaningful work or reaches decisions, log them as tagged bullets in today''s daily note, put new to-dos where the skill says, and update the repo''s tool note when a repo changes in a way worth noting.',
        'Do not log trivia, secrets, or anything the user asks to keep out of the vault.'
    )

    # Chores: where they are, and once a day (the first new session) an offer of the morning routine.
    try {
        $chores = Get-ChoreContextLines -Vault $vault
        $lines += $chores.Lines
        $lines += 'For chores (recurring to-dos claimed and run from the chores folders), load the obsidian-vault:chores skill.'
        $source = if ($hook) { [string]$hook.source } else { '' }
        if ($chores.AnyChores -and ($source -eq '' -or $source -eq 'startup')) {
            $marker = Join-Path (Split-Path (Get-StateFolder) -Parent) 'morning-offered'
            $last = ''
            if (Test-Path -LiteralPath $marker) { $last = ([string](Get-Content -LiteralPath $marker -Raw -ErrorAction SilentlyContinue)).Trim() }
            $todayKey = $now.ToString('yyyy-MM-dd')
            if ($last -ne $todayKey) {
                Set-Content -LiteralPath $marker -Value $todayKey -Encoding ASCII
                $lines += 'This is the first session today. Once, in one line and without interrupting the user''s task, offer /obsidian-vault:morning to walk today''s chores and the team to-do list.'
            }
        }
    } catch { }

    # The Tools page for the git repo this session runs in, if any.
    $cwd = ''
    if ($hook -and $hook.cwd) { $cwd = [string]$hook.cwd } else { $cwd = (Get-Location).Path }
    $repoPage = $null
    try { $repoPage = Get-RepoPageStatus -Vault $vault -Path $cwd } catch { $repoPage = $null }
    if ($repoPage) {
        $slug = $repoPage.Repo.Slug
        $webUrl = $repoPage.Repo.WebUrl
        $linkLine = ''
        if ($webUrl) { $linkLine = "Repo: [$slug]($webUrl)" }
        switch ($repoPage.State) {
            'missing' {
                $lines += "Git repo for this session: $slug. It has no Tools page in the vault yet. Once in this session, without interrupting the user's task (alongside other vault writes or before you stop), create $($repoPage.Page) from the repo's README as the vault-upkeep skill's repo pages reference says, and add it to the Code Projects Index."
                if ($linkLine) { $lines[-1] += " Put this link to the remote under the page's title: $linkLine" }
                else { $lines[-1] += ' The repo has no hosted remote, so the page gets no repo link.' }
            }
            'stale' {
                $lines += "Git repo for this session: $slug. Its Tools page $($repoPage.Page) was last updated $($repoPage.Updated), and the README changed on $($repoPage.Repo.ReadmeDate). Once in this session, without interrupting the user's task, refresh the page's summary from the README as the vault-upkeep skill's repo pages reference says, keeping the user's own sections."
                if ($repoPage.NeedsLink) { $lines[-1] += " The page has no link to the remote yet: add $linkLine under its title at the same time." }
            }
            'namesake' {
                $lines += "Git repo for this session: $slug. $($repoPage.Page) exists but names a different repo, so this repo has no Tools page. If the session changes the repo in a way worth noting, ask the user where its page should go."
            }
            default {
                if ($repoPage.NeedsLink) {
                    $lines += "Git repo for this session: $slug. Its Tools page is $($repoPage.Page), and it has no link to the remote yet. Once in this session, without interrupting the user's task, add $linkLine under the page's title as the vault-upkeep skill's repo pages reference says (a one-line edit), and note repo changes worth noting there."
                } else {
                    $lines += "Git repo for this session: $slug. Its Tools page is $($repoPage.Page); note repo changes worth noting there."
                }
            }
        }
    }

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
