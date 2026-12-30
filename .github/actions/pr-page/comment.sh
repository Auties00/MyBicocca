#!/usr/bin/env bash
# The bot's one comment on a pull request: a link to the pull request's page. Its words are the same
# as src/publish/github.ts writes (LINK_TEXT there), so the two never undo each other. The bot's
# other comments that this one replaces are deleted once it is there: the older compatibility
# report, the web, Android and landing previews, and the reminders of missing screenshots (their
# markers below), never anyone else's.
#
# Environment: GH_TOKEN, REPO, PR, PUBLIC_URL.
set -euo pipefail
[[ "$PR" =~ ^[0-9]+$ ]] || { echo "Not a pull request number: $PR"; exit 1; }
MARKER='<!-- mybicocca-web-compatibility -->'
URL="${PUBLIC_URL%/}/web-compatibility/pr/${PR}/index.html"
[[ "$URL" =~ ^https:// ]] || { echo "The public address is not https"; exit 1; }
BODY="${MARKER}"$'\n'"[Checks, previews and APKs](${URL})"
# Oldest first: the last of the bot's comments with the marker is kept. Read into a variable first, so
# that a list GitHub fails to give stops here (set -e) instead of reading as "no comment yet".
list=$(gh api "repos/${REPO}/issues/${PR}/comments?per_page=100" --paginate --jq '
  .[] | select(.user.login == "github-actions[bot]" and .user.type == "Bot")
      | select(.body // "" | test("<!-- (mybicocca-(web-compatibility|web-preview|android-preview|landing-preview)|missing-(web-)?screenshots-reminder) -->"))
      | "\(.id) \(.body | contains("<!-- mybicocca-web-compatibility -->"))"')
found=()
[ -n "$list" ] && mapfile -t found <<<"$list"
keep=""
for line in "${found[@]}"; do
  [ "${line#* }" = true ] && keep="${line% *}"
done
if [ -n "$keep" ]; then
  if [ "$(gh api "repos/${REPO}/issues/comments/${keep}" --jq .body)" != "$BODY" ]; then
    gh api -X PATCH "repos/${REPO}/issues/comments/${keep}" -f body="$BODY" >/dev/null
  fi
else
  keep=$(gh api -X POST "repos/${REPO}/issues/${PR}/comments" -f body="$BODY" --jq .id)
fi
# Another job (the other previews, the report) may have deleted one first: gone is as good as deleted.
for line in "${found[@]}"; do
  id="${line% *}"
  [ "$id" = "$keep" ] && continue
  if ! out=$(gh api -X DELETE "repos/${REPO}/issues/comments/${id}" 2>&1); then
    case "$out" in *"HTTP 404"*|*"Not Found"*) ;; *) echo "$out" >&2; exit 1 ;; esac
  fi
done
echo "The pull request's comment links ${URL}"
