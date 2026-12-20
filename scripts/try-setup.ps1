# The installer itself, for real: installs, runs the installed program as a new user, uninstalls, and looks for leftovers.
# Run from a normal terminal: powershell -File scripts\try-setup.ps1
$root = Split-Path $PSScriptRoot; $dir = "$env:LOCALAPPDATA\Programs\James"; $out = "$root\dist\try-setup.txt"
$setup = (Get-ChildItem "$root\dist\James-Setup-*.exe" | Select-Object -First 1).FullName
$script:lines = @(); function Say($name, $ok) { $script:lines += "$(if ($ok) { 'OK  ' } else { 'FAIL' }) $name" }
if (Test-Path $dir) { "already installed at $dir; nothing was touched" | Out-File $out -Encoding utf8; exit 1 }
function Links { @("$([Environment]::GetFolderPath('Desktop'))\James.lnk", "$([Environment]::GetFolderPath('Programs'))\James.lnk") | Where-Object { Test-Path $_ } }
function Entry { Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object { $_.DisplayName -eq 'James' } }
if (Test-Path "$env:LOCALAPPDATA\James") { "there is a real $env:LOCALAPPDATA\James here; nothing was touched" | Out-File $out -Encoding utf8; exit 1 }
$t = Get-Date; Start-Process $setup '/S' -Wait; $s = [int]((Get-Date) - $t).TotalSeconds
Say "installs ($s s)" (Test-Path "$dir\James.exe")
Say 'desktop and Start menu shortcuts' (@(Links).Count -eq 2)
Say 'listed in Windows'' installed apps' ([bool](Entry))
Say 'Windows knows it as a web browser' ((Get-ItemProperty 'HKCU:\Software\RegisteredApplications').James -and (Get-ItemProperty 'HKCU:\Software\Clients\StartMenuInternet\James\Capabilities\URLAssociations').https -eq 'JamesBrowser.Page')
if ($args -notcontains 'update') { $script:lines += (& node "$root\scripts\try-installed.mjs" "$dir\James.exe" | Out-String).TrimEnd() } # "update": only the updating
Say 'the check made no data folder of its own' (-not (Test-Path "$env:LOCALAPPDATA\James"))
# The next version, when there is one to try: node installer/build.mjs --version=0.2.1 --out=dist-next
if (Test-Path "$root\dist-next\latest.yml") {
  $script:lines += (& node "$root\scripts\try-update.mjs" "$dir\James.exe" "$root\dist-next" | Out-String).TrimEnd()
  Say 'after the update: shortcuts, one entry in installed apps, still a web browser' ((@(Links).Count -eq 2) -and (@(Entry).Count -eq 1) -and (Get-ItemProperty 'HKCU:\Software\RegisteredApplications').James)
  # Opened again by the installer, it used the ordinary folder; there was none before this check, so it's the check's own.
  Remove-Item "$env:LOCALAPPDATA\James" -Recurse -Force -ErrorAction SilentlyContinue
}
Start-Process "$dir\Uninstall James.exe" '/S' -Wait
for ($i = 0; $i -lt 60 -and ((Test-Path "$dir\James.exe") -or (Entry)); $i++) { Start-Sleep -Milliseconds 500 }
Say 'uninstalls: program gone' (-not (Test-Path "$dir\James.exe"))
Say 'uninstalls: shortcuts and Windows entries gone' ((@(Links).Count -eq 0) -and -not (Entry) -and -not (Test-Path 'HKCU:\Software\Clients\StartMenuInternet\James') -and -not (Get-ItemProperty 'HKCU:\Software\RegisteredApplications').James)
Say 'uninstalls: the updater''s copy gone' (-not (Test-Path "$env:LOCALAPPDATA\james-updater"))
$script:lines += 'done'
$script:lines | Out-File $out -Encoding utf8
