#!/bin/bash
# Builds the song editor for SVCoverEditor and tags the built files, which its setup downloads.
#
# Usage: tools/svcoverBuild.sh <tag>      (from a clean checkout, with the dependencies installed
#                                          and Node's bin folder on PATH)
#
# The tag names a commit without a parent that holds only the built files and their licences. It
# never moves: give a new build the next number, push it with `git push origin <tag>`, and put its
# commit in SVCoverEditor's config/build.json.
set -euo pipefail
cd "$(dirname "$0")/.."
tag="${1:?Usage: tools/svcoverBuild.sh <tag>}"
if [[ -n "$(git status --porcelain)" ]]; then echo "Commit or remove local changes first." >&2; exit 1; fi
if git rev-parse --verify --quiet "refs/tags/$tag" >/dev/null; then echo "$tag exists. Use the next number." >&2; exit 1; fi

version="$(git describe --tags --match '[0-9]*' --abbrev=0)"
# The Electron path keeps the build from looking for an Electron download, which a browser build has no use for.
ELECTRON_OVERRIDE_DIST_PATH=/none npm_package_name=voicevox npm_package_version="$version" \
    VITE_TARGET=browser node_modules/.bin/vite build
cp LICENSE LGPL_LICENSE dist/

index="$(git rev-parse --absolute-git-dir)/svcover-build-index"
trap 'rm -f "$index"' EXIT
GIT_INDEX_FILE="$index" git --work-tree=dist add --all --force .
tree="$(GIT_INDEX_FILE="$index" git write-tree)"
commit="$(git commit-tree "$tree" -m "VOICEVOX $version's song editor built for SVCoverEditor" -m "Source: $(git rev-parse HEAD)")"
git tag "$tag" "$commit"
echo "$tag $commit"
