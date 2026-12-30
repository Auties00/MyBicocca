#!/bin/bash
# await.sh <artifact> <job> <folder>: waits for a job of this run and takes its artifact, for a job that can do something
# of its own first (an emulator that starts while the app builds). Fails with the job. GH_TOKEN needs actions: read.
set -euo pipefail
while true; do
  ended=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?per_page=100" | jq -r --arg job "$2" 'first(.jobs[] | select(.name == $job) | .conclusion // empty) // ""') || ended=
  case "$ended" in
    success) break ;;
    '') sleep "${EVERY:-10}" ;;
    *) echo "$2: $ended"; exit 1 ;;
  esac
done
gh run download "$GITHUB_RUN_ID" --repo "$GITHUB_REPOSITORY" --name "$1" --dir "$3"
