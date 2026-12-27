# Met en ligne la branche main sur Railway (site statique), depuis ce PC.
#
#   .\deploiement\deployer.ps1            essai : exporte main et controle, n'envoie rien
#   .\deploiement\deployer.ps1 -Publier   meme chose, puis envoie sur Railway
#
# Seul le contenu commite de main part en ligne, quelle que soit la branche ouverte :
# le dossier de travail n'est jamais envoye.
param([switch]$Publier)
$ErrorActionPreference = 'Stop'

# Identifiant du projet Railway (pas un secret) : voir le README.
$ProjetId = 'e61ee915-76c5-480d-9279-defc0692765c'
$Service = 'tore'
$Environnement = 'production'

$Exclus = '.claude', '.gitattributes', '.gitignore', '.railwayignore', 'README.md', 'blender', 'deploiement', 'docs'
$TailleMaxFichier = 25MB   # limites des sites statiques Railway
$TailleMaxTotale = 1GB

function Verifier($etape) { if ($LASTEXITCODE -ne 0) { throw "Echec : $etape (code $LASTEXITCODE)" } }

$depot = Split-Path $PSScriptRoot -Parent
$export = Join-Path ([IO.Path]::GetTempPath()) ('tore-main-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$archive = "$export.tar"
$garder = $false

if ($Publier -and -not $ProjetId) { throw 'ProjetId est vide : creer le projet Railway puis remplir deployer.ps1 (voir le README).' }

Push-Location $depot
try {
  # 1. main doit etre identique a GitHub
  git fetch --quiet origin main; Verifier 'git fetch'
  $local = git rev-parse refs/heads/main; Verifier 'lecture de main'
  $distant = git rev-parse refs/remotes/origin/main; Verifier 'lecture de origin/main'
  if ($local -ne $distant) { throw "main ($($local.Substring(0,7))) differe de origin/main ($($distant.Substring(0,7))) : pousser ou recuperer d'abord." }
  git lfs fetch origin main; Verifier 'git lfs fetch'

  # 2. export de main dans un dossier temporaire neuf
  $chemins = @('.') + ($Exclus | ForEach-Object { ":(exclude)$_" })
  git -c core.autocrlf=false archive --format=tar -o $archive $local -- $chemins; Verifier 'git archive'
  New-Item -ItemType Directory $export | Out-Null
  & "$env:SystemRoot\System32\tar.exe" -xf $archive -C $export; Verifier 'extraction'

  # 3. controles
  $fichiers = @(Get-ChildItem $export -Recurse -File -Force)
  foreach ($f in 'index.html', '_headers') { if (-not (Test-Path (Join-Path $export $f))) { throw "$f absent de main." } }
  $pointeurs = @($fichiers | Where-Object { $_.Length -lt 1KB } | Where-Object {
    [IO.File]::ReadAllText($_.FullName).StartsWith('version https://git-lfs') })
  if ($pointeurs) { throw "Fichiers LFS non recuperes : $($pointeurs.Name -join ', ')" }
  $gros = @($fichiers | Where-Object { $_.Length -gt $TailleMaxFichier })
  if ($gros) { throw "Fichiers de plus de 25 Mio : $($gros.Name -join ', ')" }
  $total = ($fichiers | Measure-Object Length -Sum).Sum
  if ($total -gt $TailleMaxTotale) { throw 'Le site depasse 1 Gio.' }
  $sujet = git log -1 --format=%h $local; Verifier 'git log'
  Write-Host ("main {0} : {1} fichiers, {2:N0} Mo, controles passes." -f $sujet, $fichiers.Count, ($total / 1MB))

  # 4. envoi
  if ($Publier) {
    Push-Location $export
    try {
      railway up --website --project $ProjetId --service $Service --environment $Environnement --message "main $sujet"
      Verifier 'railway up'
    } finally { Pop-Location }
  } else {
    $garder = $true
    Write-Host 'Essai seulement, rien n''a ete envoye. Pour voir le site exporte :'
    Write-Host "  python -m http.server 8738 --directory `"$export`""
  }
} finally {
  Pop-Location
  if (Test-Path $archive) { Remove-Item $archive }
  if (-not $garder -and (Test-Path $export)) { Remove-Item $export -Recurse }
}
