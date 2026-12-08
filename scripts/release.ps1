# Paper Room 릴리스 스크립트 (설치 파일 + RELEASE.md + 소개 HTML)
#
# 보통은 이 스크립트를 직접 돌리지 않는다. GitHub Actions 의 "Release" 워크플로가 Windows 에서 이걸 부르고,
# 결과 세 파일을 GitHub Releases 에 올린다.
#
# 버전 올리기:
#   1) package.json, src-tauri/Cargo.toml, src-tauri/tauri.conf.json 의 version 을 같은 값으로 올린다.
#   2) CHANGELOG.md 맨 위에 "## v<버전> (날짜)" 절로 패치 노트를 쓴다.
#
# 로컬 PC 에서 직접 만들 때(GitHub Actions 를 못 쓸 때의 대안):
#   powershell -ExecutionPolicy Bypass -File scripts\release.ps1
#
# 하는 일: 설치 파일을 빌드하고 releases\v<버전>\ 에 설치 파일, RELEASE.md(버전·빌드 일시·커밋·해시·패치 노트),
#          앱 소개 HTML(화면을 자동으로 찍어 그림·글꼴을 내장한 파일 하나)을 남긴다.
#          코드도 git 기록도 건드리지 않는다(커밋·태그·push 없음). 태그는 GitHub Release 가 단다.
#
# -CI: GitHub Actions 에서 부를 때. 빌드한 PC 칸을 "GitHub Actions" 로 쓰고 결과 폴더를 GITHUB_OUTPUT 에 알린다.
# 이미 빌드한 설치 파일로 기록만 남기려면: -RecordOnly -Commit <해시> -BuildDate "YYYY-MM-DD HH:mm"

param(
  [switch]$RecordOnly,
  [string]$Version,
  [string]$Commit,
  [string]$BuildDate,
  [switch]$SkipIntro,
  [switch]$CI
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $false   # PowerShell 7: 외부 명령 실패는 $LASTEXITCODE 로 직접 본다
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$enc = New-Object Text.UTF8Encoding $false

if (-not $Version) { $Version = (Get-Content "src-tauri\tauri.conf.json" -Raw -Encoding utf8 | ConvertFrom-Json).version }
$tag = "v$Version"

if (-not $RecordOnly) {
  if (git status --porcelain) { throw "커밋하지 않은 변경이 있습니다. 먼저 git commit 하세요." }
  $env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
  npx tauri build
  if ($LASTEXITCODE -ne 0) { throw "빌드 실패" }
  $Commit = (git rev-parse --short HEAD).Trim()
  # 빌드 일시는 한국 시간으로 적는다(GitHub 의 Windows 빌드 PC 는 UTC 라서).
  $BuildDate = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId((Get-Date), "Korea Standard Time").ToString("yyyy-MM-dd HH:mm")
}
if (-not $Commit) { throw "-Commit 이 필요합니다." }
if (-not $BuildDate) { throw "-BuildDate 가 필요합니다." }

$setupName = "Paper Room_${Version}_x64-setup.exe"
$setup = "src-tauri\target\release\bundle\nsis\$setupName"
if (-not (Test-Path $setup)) { throw "설치 파일이 없습니다: $setup" }

$dir = "releases\$tag"
New-Item -ItemType Directory -Force $dir | Out-Null
Copy-Item $setup "$dir\$setupName" -Force
$file = Get-Item "$dir\$setupName"
$sha = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLower()
$sizeMb = "{0:N2}" -f ($file.Length / 1MB)

# CHANGELOG.md 에서 이 버전 절만 꺼낸다.
$log = [IO.File]::ReadAllText("$root\CHANGELOG.md")
$start = $log.IndexOf("## $tag")
if ($start -lt 0) { throw "CHANGELOG.md 에 '## $tag' 절이 없습니다." }
$rest = $log.Substring($start)
$next = $rest.IndexOf("`n## ", 3)
$notes = if ($next -gt 0) { $rest.Substring(0, $next).Trim() } else { $rest.Trim() }
$notes = ($notes -split "`n", 2)[1].Trim()

# 로컬 빌드는 PC 이름을 남기지 않는다(공개 릴리스에 컴퓨터 이름이 실리지 않게).
$builtOn = if ($CI) { "GitHub Actions (windows-latest)" } else { "Local build" }
$md = @"
# Paper Room $tag

| Item | Value |
|---|---|
| Version | $Version |
| Build date (KST) | $BuildDate |
| Commit | $Commit |
| Installer | $setupName ($sizeMb MB) |
| SHA-256 | ``$sha`` |
| Author | Kelick - Directed by Human |
| Built on | $builtOn |
| License | GPL-3.0-only (source: this repository at commit $Commit) |

## Release notes

$notes

## Install

Run the installer. Installing over a previous version keeps your settings and document history.
"@
[IO.File]::WriteAllText("$root\$dir\RELEASE.md", $md, $enc)

# 앱 소개 HTML: 빌드한 앱을 샘플 폴더로 켜서 화면을 찍고, 그림을 내장한 파일 하나로 만든다.
if (-not $SkipIntro) {
  $exe = "src-tauri\target\release\PaperRoom.exe"
  # 찍은 화면은 릴리스 폴더 밖 작업용 위치에 둔다. 릴리스 폴더에는 설치 파일, 소개 HTML, RELEASE.md 만 남긴다.
  $shots = "build\intro-screens\$tag"
  Get-Process PaperRoom -ErrorAction SilentlyContinue | Stop-Process -Force
  node scripts\capture-screens.cjs (Resolve-Path $exe).Path (Join-Path $root $shots)
  if ($LASTEXITCODE -ne 0) { Write-Warning "화면을 찍지 못해 소개 HTML 은 고정 화면만으로 만듭니다." }
  node scripts\make-intro.cjs $Version $BuildDate (Join-Path $root $shots) (Join-Path $root "$dir\Paper Room $tag intro.html")
  if ($LASTEXITCODE -ne 0) { throw "소개 HTML 을 만들지 못했습니다." }
}

if ($CI -and $env:GITHUB_OUTPUT) {
  Add-Content -Path $env:GITHUB_OUTPUT -Encoding utf8 -Value "dir=$dir"
  Add-Content -Path $env:GITHUB_OUTPUT -Encoding utf8 -Value "tag=$tag"
}

Write-Host ""
Write-Host "릴리스 완료: $dir ($setupName, sha256 $sha)"
Write-Host "이 폴더의 설치 파일을 실행하면 됩니다. 소개 HTML 도 같은 폴더에 있습니다."
