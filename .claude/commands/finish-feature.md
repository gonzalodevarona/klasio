---
description: Finish a feature branch — push, merge to main, rename to merged/, update functional-requirements.md.
---

## User Input

```text
$ARGUMENTS
```

## What this command does

Runs the full Feature Completion Workflow defined in CLAUDE.md:

1. Push any remaining local commits to the feature branch remote
2. Checkout `main` and pull latest
3. Merge the feature branch into `main` with `--no-ff`
4. Push `main` to remote
5. Rename the feature branch to `merged/<original-name>` (local + remote)
6. Update `functional-requirements.md` to mark every RF touched by the feature as ✅ or 🔄 Partial

---

## Instructions

Read `functional-requirements.md` and `CLAUDE.md` (Implemented Features table + Recent Changes) to understand what was built before doing anything.

Then execute these steps in order. Stop and report clearly if any step fails.

### Step 1 — Identify the feature branch

Run: `git branch --show-current`

Save the result as `FEATURE_BRANCH`. If it is `main` or `develop`, stop and tell the user to checkout the feature branch first.

### Step 2 — Push remaining commits

```bash
git push origin $FEATURE_BRANCH
```

If the remote doesn't exist yet (new branch), add `-u`:
```bash
git push -u origin $FEATURE_BRANCH
```

### Step 3 — Checkout main and pull

```bash
git checkout main
git pull origin main
```

### Step 4 — Merge feature branch into main

Use `--no-ff` to preserve the branch history. Write a conventional commit message that summarizes what was merged:

```bash
git merge --no-ff $FEATURE_BRANCH -m "feat(<scope>): merge <feature name> (<RF list>)"
```

- `<scope>`: the primary domain touched (e.g. `tenant`, `membership`, `auth`)
- `<feature name>`: short human-readable name of the feature
- `<RF list>`: comma-separated RF numbers (e.g. `RF-38`, or `RF-14, RF-15, RF-16`)

Example: `feat(tenant): merge manager role enablement (RF-38)`

**Do NOT add `Co-Authored-By` or any third-party credit.**

### Step 5 — Push main

```bash
git push origin main
```

### Step 6 — Rename the feature branch

Rename locally and on the remote to `merged/<original-name>`:

```bash
# Create the new name locally
git branch -m $FEATURE_BRANCH merged/$FEATURE_BRANCH

# Push the renamed branch to remote
git push origin merged/$FEATURE_BRANCH

# Delete the old remote branch name
git push origin --delete $FEATURE_BRANCH
```

### Step 7 — Update `functional-requirements.md`

Read the file. For every RF that was implemented in this feature branch:

- If **fully complete**: change its status marker to ✅
- If **partially complete**: change to 🔄 Partial and add a short note explaining what remains and which RF it is blocked on

Base your assessment on:
1. The `$ARGUMENTS` the user provided (if any — use them as hints about scope)
2. The CLAUDE.md Implemented Features table and Recent Changes section
3. The git log of the feature branch: `git log main..merged/$FEATURE_BRANCH --oneline`

After editing, commit the change:
```bash
git add functional-requirements.md
git commit -m "docs: mark <RF list> complete after merging <feature name>"
git push origin main
```

**Do NOT add `Co-Authored-By` or any third-party credit.**

### Step 8 — Report

Print a summary:
- Feature branch merged: `<branch>` → `main`
- Renamed to: `merged/<branch>`
- RFs updated in functional-requirements.md: list them with their new status
- Main is now at commit: `git log --oneline -1`
