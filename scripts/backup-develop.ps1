[CmdletBinding()]
param(
  [Parameter(Mandatory)]
  [string]$Destination
)

$ErrorActionPreference = 'Stop'
$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$destinationPath = (Resolve-Path -LiteralPath $Destination).Path
if ($destinationPath.Equals($repository, [StringComparison]::OrdinalIgnoreCase) -or
    $destinationPath.StartsWith($repository + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
  throw 'Le dossier des sauvegardes doit être distinct du dépôt de travail.'
}
if (-not (Test-Path -LiteralPath $destinationPath -PathType Container)) { throw 'Destination invalide.' }

$commit = git -C $repository rev-parse refs/heads/develop
if ($LASTEXITCODE -ne 0) { throw 'Branche develop introuvable.' }
$tree = git -C $repository rev-parse "$commit^{tree}"
if ($LASTEXITCODE -ne 0) { throw 'Arbre du commit illisible.' }

$short = $commit.Substring(0, 12)
$bundle = Join-Path $destinationPath "e-topup-develop-$short.bundle"
$manifest = "$bundle.sha256"
$restoreDirectory = Join-Path $destinationPath ('restauration-' + $short + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
if (-not (Test-Path -LiteralPath $bundle)) {
  if (Test-Path -LiteralPath $manifest) { throw 'Somme existante sans bundle correspondant.' }
  git -C $repository bundle create $bundle refs/heads/develop
  if ($LASTEXITCODE -ne 0) { throw 'Création du bundle en échec.' }
}

$hash = (Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash
$checksum = "$hash  $([IO.Path]::GetFileName($bundle))"
if ((Test-Path -LiteralPath $manifest) -and ([IO.File]::ReadAllText($manifest).Trim() -ne $checksum)) {
  throw 'La somme SHA-256 ne correspond pas à la sauvegarde existante.'
}

git clone --quiet --branch develop $bundle $restoreDirectory
if ($LASTEXITCODE -ne 0) { throw 'Restauration du bundle en échec.' }
$restoredCommit = git -C $restoreDirectory rev-parse HEAD
$restoredTree = git -C $restoreDirectory rev-parse 'HEAD^{tree}'
if ($restoredCommit -ne $commit -or $restoredTree -ne $tree) { throw 'Commit ou arbre restauré différent.' }

git -C $restoreDirectory fsck --full --no-reflogs
if ($LASTEXITCODE -ne 0 -or (Test-Path -LiteralPath (Join-Path $restoreDirectory '.git/objects/info/alternates'))) {
  throw 'Dépôt restauré incomplet ou dépendant du dépôt source.'
}
$status = git -C $restoreDirectory status --porcelain
if ($LASTEXITCODE -ne 0 -or $status) { throw 'Dépôt restauré non propre.' }

if (-not (Test-Path -LiteralPath $manifest)) { [IO.File]::WriteAllLines($manifest, @($checksum)) }
[PSCustomObject]@{
  Commit = $restoredCommit
  SHA256 = $hash
  Bundle = $bundle
  Restauration = $restoreDirectory
}
