#!/usr/bin/env bash
# Factory guard: hard enforcement for headless worker sessions (and interactive ones).
# Reads a Devin PreToolUse event on stdin, blocks violations with {"decision":"block"}.
# Prompt-level rules in prompts/worker.md are advisory; THIS is the enforcement layer.
set -euo pipefail

INPUT="$(cat)"

# Enforcement applies to unattended worker sessions only ( BOARD_TASK is set by
# run-*-worker.sh in the worker's own process env — inherited here from the devin
# process, NOT from the command being inspected, so the agent cannot tamper with it).
# Interactive human-driven sessions in this repo are supervised and unaffected.
[[ -z "${BOARD_TASK:-}" ]] && exit 0

CMD="$(printf '%s' "$INPUT" | python3 -c 'import sys,json; print(json.load(sys.stdin).get("tool_input",{}).get("command",""))' 2>/dev/null || true)"

block() {
  printf '{"decision":"block","reason":"%s"}' "$1"
  exit 0
}

# 1. Never push to main/master (any remote, any refspec form)
if printf '%s' "$CMD" | grep -Eq 'git[[:space:]]+push([[:space:]]+-[a-zA-Z]+)*[[:space:]]+[^[:space:]]+[[:space:]]+([^[:space:]]*:)?(main|master)([[:space:]]|$)'; then
  block "Factory policy: pushing to main is forbidden. Workers push factory/* branches only; humans merge."
fi
# also catch: git push origin HEAD:main / refs/heads/main forms
if printf '%s' "$CMD" | grep -Eq 'git[[:space:]]+push.*:(refs/heads/)?(main|master)([[:space:]]|$)'; then
  block "Factory policy: pushing to main is forbidden. Workers push factory/* branches only; humans merge."
fi
# catch bare 'git push' while ON main (default upstream push)
if printf '%s' "$CMD" | grep -Eq 'git[[:space:]]+push[[:space:]]*$'; then
  BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
  if [[ "$BRANCH" == "main" || "$BRANCH" == "master" ]]; then
    block "Factory policy: on main branch — bare git push would write to main. Push a factory/* branch instead."
  fi
fi

# 2. Never merge PRs or branches into main via gh/git
if printf '%s' "$CMD" | grep -Eq 'gh[[:space:]]+pr[[:space:]]+merge'; then
  block "Factory policy: merging PRs is a human-only action. Open draft PRs; never merge."
fi
if printf '%s' "$CMD" | grep -Eq 'git[[:space:]]+merge'; then
  BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
  if [[ "$BRANCH" == "main" || "$BRANCH" == "master" ]]; then
    block "Factory policy: merging into main is forbidden in worker sessions."
  fi
fi

# 3. Never force-push or delete remote branches
if printf '%s' "$CMD" | grep -Eq 'git[[:space:]]+push[[:space:]].*(--force|-f)([[:space:]]|$)'; then
  block "Factory policy: force-push is forbidden in worker sessions."
fi
if printf '%s' "$CMD" | grep -Eq 'git[[:space:]]+push[[:space:]].*--delete'; then
  block "Factory policy: deleting remote branches is forbidden in worker sessions."
fi

# 4. Never write secrets files via shell redirection/copies
if printf '%s' "$CMD" | grep -Eq '(>|>>|tee|cp|mv|dd[[:space:]].*of=)[^|;&]*\.env([[:space:].]|$)'; then
  block "Factory policy: writing .env files is forbidden in worker sessions."
fi

# 5. Never touch the other factory machines' runtime clones or launch agents
if printf '%s' "$CMD" | grep -Eq 'launchctl[[:space:]]+(bootout|bootstrap|kickstart|unload|load)'; then
  block "Factory policy: worker sessions may not control LaunchAgents."
fi

exit 0
