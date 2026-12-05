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
    # Returns the vault folder, or $null when it is not set, does not exist, or is empty
    # (an empty folder is waiting for /obsidian-vault:setup-vault, so nothing is written there).
    $vault = Get-PluginOption -Key 'vault_path'
    if ($vault -eq '') { return $null }
    $vault = [Environment]::ExpandEnvironmentVariables($vault)
    if (-not (Test-Path -LiteralPath $vault -PathType Container)) { return $null }
    if (-not (Get-ChildItem -LiteralPath $vault -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { return $null }
    return (Resolve-Path -LiteralPath $vault).ProviderPath.TrimEnd('\', '/')
}

function Get-VaultSetupState {
    # Why the plugin has no vault to work with, for pointing at /obsidian-vault:setup-vault:
    #   unset    vault_path is empty
    #   missing  vault_path names no folder
    #   empty    vault_path names a folder with nothing in it (hidden files count)
    # Returns $null when vault_path names a folder with content (a vault).
    $vault = Get-PluginOption -Key 'vault_path'
    if ($vault -eq '') { return [pscustomobject]@{ State = 'unset'; Path = '' } }
    $vault = [Environment]::ExpandEnvironmentVariables($vault)
    if (-not (Test-Path -LiteralPath $vault -PathType Container)) { return [pscustomobject]@{ State = 'missing'; Path = $vault } }
    $any = Get-ChildItem -LiteralPath $vault -Force -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $any) { return [pscustomobject]@{ State = 'empty'; Path = $vault } }
    return $null
}

function Resolve-VaultFolder {
    # Full path of a folder setting. A path relative to the vault is joined onto it; a full
    # path (drive letter or UNC share) is used as given. Join-Path in Windows PowerShell 5.1
    # does not honor a full child path, so joining one would put the vault in it twice.
    param([string]$Vault, [string]$Folder)
    $f = [Environment]::ExpandEnvironmentVariables([string]$Folder).Trim().Replace('/', '\')
    if ($f -match '^[A-Za-z]:\\' -or $f.StartsWith('\\')) { return $f.TrimEnd('\') }
    $f = $f.Trim('\')
    if ($f -eq '') { return $Vault }
    return (Join-Path $Vault $f)
}

function Get-DailyNotesFolder {
    param([string]$Vault)
    $folder = Get-PluginOption -Key 'daily_notes_folder' -Default 'Daily Notes'
    return (Resolve-VaultFolder -Vault $Vault -Folder $folder)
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

# ---- Chores -----------------------------------------------------------------

function Get-TeamVaultRoot {
    # The shared team vault, or $null when team_vault_path is empty or names no folder.
    $team = Get-PluginOption -Key 'team_vault_path'
    if ($team -eq '') { return $null }
    $team = [Environment]::ExpandEnvironmentVariables($team)
    if (-not (Test-Path -LiteralPath $team -PathType Container)) { return $null }
    return (Resolve-Path -LiteralPath $team).ProviderPath.TrimEnd('\', '/')
}

function Get-ChoreMemberName {
    $name = Get-PluginOption -Key 'chore_member_name' -Default ''
    if ($name -eq '') { $name = [string]$env:USERNAME }
    if ($name -eq '') { $name = [string]$env:USER }
    return $name
}

function Get-ChoreContextLines {
    # Lines for the SessionStart context: where the chores are, and the options the chores
    # script takes, so the chores and morning skills can pass them on unchanged.
    param([string]$Vault)
    $folder = Get-PluginOption -Key 'chores_folder' -Default '20-Areas/Chores'
    $personal = Resolve-VaultFolder -Vault $Vault -Folder $folder
    $state = if (Test-Path -LiteralPath $personal -PathType Container) { 'exists' } else { 'not created yet' }
    $member = Get-ChoreMemberName
    $margin = Get-PluginOption -Key 'chore_stale_minutes' -Default '30'
    $options = "--vault ""$Vault"" --chores-folder ""$folder"" --member ""$member"" --stale-margin $margin"
    $lines = @("Personal chores: $personal ($state).")
    $teamFolderExists = $false
    $rawTeam = Get-PluginOption -Key 'team_vault_path'
    $team = Get-TeamVaultRoot
    if ($team) {
        $teamFolder = Get-PluginOption -Key 'team_chores_folder' -Default 'Chores'
        $teamChores = Resolve-VaultFolder -Vault $team -Folder $teamFolder
        $teamFolderExists = Test-Path -LiteralPath $teamChores -PathType Container
        $todo = Get-PluginOption -Key 'team_todo_note' -Default 'Team To Do.md'
        $tstate = if ($teamFolderExists) { 'exists' } else { 'not created yet' }
        $line = "Team vault: $team. Team chores: $teamChores ($tstate)."
        if ($todo -ne '') { $line += " Team to-do list: $todo." }
        $lines += $line
        $options += " --team-vault ""$team"" --team-chores-folder ""$teamFolder"""
        if ($todo -ne '') { $options += " --team-todo-note ""$todo""" }
    } elseif ($rawTeam -ne '') {
        $lines += "Team vault: $rawTeam is set but there is no folder there (a shared drive that is not connected?), so team chores are skipped."
    } else {
        $lines += 'Team vault: not set (team_vault_path), so there are no team chores.'
    }
    $market = Get-PluginOption -Key 'team_marketplace' -Default ''
    if ($market -ne '') { $options += " --team-marketplace ""$market""" }
    $lines += "Chores options: $options"
    return [pscustomobject]@{
        Lines      = $lines
        AnyChores  = (($state -eq 'exists') -or $teamFolderExists)
    }
}

# ---- Repo pages in the vault's Tools folder -------------------------------

function Get-ToolsFolder {
    param([string]$Vault)
    $folder = Get-PluginOption -Key 'tools_folder' -Default '30-Resources/Tools'
    return (Resolve-VaultFolder -Vault $Vault -Folder $folder)
}

function ConvertTo-RepoKey {
    # Normalizes a git remote (https, ssh or scp-style) or a repo: frontmatter value
    # to "host/owner/name" in lower case, without credentials, port or .git.
    param([string]$Url)
    if (-not $Url) { return '' }
    $u = $Url.Trim()
    if ($u -match '^[^@/:]+@([^:/]+):(.+)$') {
        $u = $Matches[1] + '/' + $Matches[2]               # git@host:owner/name
    } else {
        $u = $u -replace '^[A-Za-z][A-Za-z0-9+.-]*://', ''  # scheme
        $u = $u -replace '^[^@/]+@', ''                     # user info (never printed)
    }
    $u = $u -replace '^([^/]+):\d+/', '$1/'                 # port
    $u = $u.TrimEnd('/')
    if ($u.ToLowerInvariant().EndsWith('.git')) { $u = $u.Substring(0, $u.Length - 4) }
    return $u.ToLowerInvariant()
}

function ConvertTo-RepoWebUrl {
    # The https web address of a hosted remote, keeping its letter case
    # (git@github.com:Owner/name.git -> https://github.com/Owner/name), without
    # credentials, port or .git. Returns '' for a local path or anything unrecognized.
    param([string]$Url)
    if (-not $Url) { return '' }
    $u = $Url.Trim()
    if ($u -match '^[A-Za-z]:[\\/]' -or $u -match '^(file://|/|\\\\|\.)') { return '' }
    if ($u -match '^[^@/:]+@([^:/]+):(.+)$') {
        $u = $Matches[1] + '/' + $Matches[2]
    } else {
        $u = $u -replace '^[A-Za-z][A-Za-z0-9+.-]*://', ''
        $u = $u -replace '^[^@/]+@', ''
    }
    $u = $u -replace '^([^/]+):\d+/', '$1/'
    $u = $u.TrimEnd('/')
    if ($u -match '\.git$') { $u = $u.Substring(0, $u.Length - 4) }
    $parts = @($u -split '/' | Where-Object { $_ })
    if ($parts.Count -lt 3 -or $parts[0] -notmatch '^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') { return '' }
    if ($u -match '[\s<>"`()\[\]]') { return '' }
    return ('https://' + ($parts -join '/'))
}

function Test-RepoKeyMatch {
    # True when two repo keys name the same repo; "owner/name" matches "host/owner/name".
    param([string]$A, [string]$B)
    if (-not $A -or -not $B) { return $false }
    if ($A -eq $B) { return $true }
    if ($B.Contains('/') -and $A.EndsWith('/' + $B)) { return $true }
    if ($A.Contains('/') -and $B.EndsWith('/' + $A)) { return $true }
    return $false
}

function Invoke-Git {
    # Runs git in a folder; returns trimmed output, or $null on any failure.
    param([string]$Dir, [string[]]$GitArgs)
    $ErrorActionPreference = 'Continue'
    try {
        $out = & git -C $Dir @GitArgs 2>$null
        if ($LASTEXITCODE -ne 0) { return $null }
        return ((@($out) -join "`n").Trim())
    } catch {
        return $null
    }
}

function Get-GitRepoInfo {
    # Describes the git repo that holds $Path, or returns $null when it is not in one.
    param([string]$Path)
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Container)) { return $null }
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) { return $null }
    $top = Invoke-Git -Dir $Path -GitArgs @('rev-parse', '--show-toplevel')
    if (-not $top) { return $null }

    $remote = Invoke-Git -Dir $top -GitArgs @('remote', 'get-url', 'origin')
    $key = ConvertTo-RepoKey $remote
    $webUrl = ConvertTo-RepoWebUrl $remote
    $parts = @($key -split '/' | Where-Object { $_ })
    if ($parts.Count -ge 1) { $name = $parts[-1] } else { $name = Split-Path -Leaf $top }
    if ($parts.Count -ge 3) { $slug = ($parts[1..($parts.Count - 1)]) -join '/' } else { $slug = $name }
    if ($webUrl) { $slug = $webUrl -replace '^https://[^/]+/', '' }   # keeps the remote's letter case for the link text
    $name = $name -replace '[^A-Za-z0-9._-]', '-'

    $readme = Get-ChildItem -LiteralPath $top -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '^readme(\.(md|markdown|txt|rst))?$' } |
        Sort-Object { if ($_.Extension -eq '.md') { 0 } else { 1 } } |
        Select-Object -First 1
    $readmeName = ''
    $readmeDate = ''
    if ($readme) {
        $readmeName = $readme.Name
        $d = Invoke-Git -Dir $top -GitArgs @('log', '-1', '--format=%cs', '--', $readme.Name)
        if ($d -match '^\d{4}-\d{2}-\d{2}$') { $readmeDate = $d }
    }

    return [pscustomobject]@{
        Top        = $top
        Key        = $key
        Name       = $name
        Slug       = $slug
        WebUrl     = $webUrl
        Readme     = $readmeName
        ReadmeDate = $readmeDate
    }
}

function Read-FrontMatter {
    # Simple "key: value" lines of a note's YAML frontmatter (list items are skipped).
    param([string]$Path)
    $result = @{}
    try { $lines = @(Get-Content -LiteralPath $Path -TotalCount 40 -Encoding UTF8 -ErrorAction Stop) } catch { return $result }
    if ($lines.Count -eq 0 -or $lines[0].Trim().TrimStart([char]0xFEFF) -ne '---') { return $result }
    for ($i = 1; $i -lt $lines.Count; $i++) {
        $l = [string]$lines[$i]
        if ($l.Trim() -eq '---') { break }
        if ($l -match '^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$') {
            $result[$Matches[1].ToLowerInvariant()] = $Matches[2].Trim().Trim('"', "'")
        }
    }
    return $result
}

function Test-RepoSkipped {
    # True when the Code Projects Index lists the repo under "## Not documented".
    param([string]$ToolsFolder, [string]$Name)
    $index = Join-Path $ToolsFolder 'Code Projects Index.md'
    if (-not (Test-Path -LiteralPath $index -PathType Leaf)) { return $false }
    try { $text = Get-Content -LiteralPath $index -Raw -Encoding UTF8 -ErrorAction Stop } catch { return $false }
    $m = [regex]::Match($text, '(?ims)^##\s+Not documented\s*$(.*?)(?=^##\s|\z)')
    if (-not $m.Success) { return $false }
    return ($m.Groups[1].Value.IndexOf('`' + $Name + '`', [StringComparison]::OrdinalIgnoreCase) -ge 0)
}

function Test-NoteBodyHasText {
    # True when the note's body (after its frontmatter) contains $Text, ignoring case.
    param([string]$Path, [string]$Text)
    if (-not $Text) { return $true }
    try { $raw = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 -ErrorAction Stop } catch { return $true }
    if (-not $raw) { return $false }
    $body = $raw
    $m = [regex]::Match($raw, '\A\uFEFF?---\r?\n.*?\r?\n---[ \t]*(\r?\n|\z)', 'Singleline')
    if ($m.Success) { $body = $raw.Substring($m.Length) }
    return ($body.IndexOf($Text, [StringComparison]::OrdinalIgnoreCase) -ge 0)
}

function Find-RepoToolPage {
    # Finds the Tools page for a repo: a note whose repo: frontmatter names the same
    # remote, else <Tools>/<name>/readme.md when it names no other repo. $null if none.
    param([string]$ToolsFolder, $Repo)
    if (-not (Test-Path -LiteralPath $ToolsFolder -PathType Container)) { return $null }
    $direct = Join-Path (Join-Path $ToolsFolder $Repo.Name) 'readme.md'
    $notes = @(Get-ChildItem -LiteralPath $ToolsFolder -Recurse -Depth 1 -File -Filter '*.md' -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -notmatch '\(previous' } | ForEach-Object { $_.FullName })
    $directKey = ConvertTo-ComparablePath $direct
    $ordered = @($notes | Where-Object { (ConvertTo-ComparablePath $_) -eq $directKey }) + @($notes | Where-Object { (ConvertTo-ComparablePath $_) -ne $directKey })

    if ($Repo.Key) {
        foreach ($note in $ordered) {
            $fm = Read-FrontMatter -Path $note
            if (Test-RepoKeyMatch (ConvertTo-RepoKey ([string]$fm['repo'])) $Repo.Key) { return $note }
        }
    }
    if (Test-Path -LiteralPath $direct -PathType Leaf) {
        $fm = Read-FrontMatter -Path $direct
        if (-not $fm['repo'] -or -not $Repo.Key) { return $direct }
    }
    return $null
}

function Get-RepoPageStatus {
    # The Tools page state for the git repo holding $Path:
    #   missing  no page yet
    #   stale    the README changed after the page's updated: date
    #   current  page is up to date
    #   off      page has readme_sync: off
    #   namesake <Tools>/<name>/readme.md exists but names another repo (a fork?)
    # NeedsLink is true when a current or stale page has no link to the repo's
    # remote (Repo.WebUrl) in its body yet.
    # Returns $null when there is nothing to report: the feature is off, $Path is not
    # in a repo, the repo is (or holds) the vault, or the index lists it as not documented.
    param([string]$Vault, [string]$Path)
    if (-not (Test-PluginFlag -Key 'repo_tool_pages' -Default $true)) { return $null }
    $repo = Get-GitRepoInfo -Path $Path
    if (-not $repo) { return $null }

    $topKey = ConvertTo-ComparablePath $repo.Top
    $vaultKey = ConvertTo-ComparablePath $Vault
    if ($topKey -eq $vaultKey -or $topKey.StartsWith($vaultKey + '\') -or $vaultKey.StartsWith($topKey + '\')) { return $null }

    $tools = Get-ToolsFolder -Vault $Vault
    if (Test-RepoSkipped -ToolsFolder $tools -Name $repo.Name) { return $null }

    $page = Find-RepoToolPage -ToolsFolder $tools -Repo $repo
    $state = 'missing'
    $updated = ''
    $needsLink = $false
    if ($page) {
        $fm = Read-FrontMatter -Path $page
        $updated = [string]$fm['updated']
        $sync = ([string]$fm['readme_sync']).ToLowerInvariant()
        if (@('off', 'false', 'no') -contains $sync) {
            $state = 'off'
        } elseif ($repo.ReadmeDate -and ($updated -notmatch '^\d{4}-\d{2}-\d{2}' -or $repo.ReadmeDate -gt $updated.Substring(0, 10))) {
            $state = 'stale'
        } else {
            $state = 'current'
        }
        if ($state -ne 'off' -and $repo.WebUrl) {
            $needsLink = -not (Test-NoteBodyHasText -Path $page -Text $repo.WebUrl)
        }
    } else {
        $page = Join-Path (Join-Path $tools $repo.Name) 'readme.md'
        if (Test-Path -LiteralPath $page -PathType Leaf) { $state = 'namesake' }
    }

    return [pscustomobject]@{
        Repo    = $repo
        Page    = $page
        State   = $state
        Updated   = $updated
        NeedsLink = $needsLink
    }
}
