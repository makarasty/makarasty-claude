import { expect, mock, test } from 'claude-code/testing'
import { check, denial, TOOLS } from './git-guard.ts'
import { must } from './narrow.mts'

const BLOCK = ['git stash', 'git stash -u', 'git stash pop', 'cd x && git stash', 'git -C ../r stash', 'git reset --hard HEAD~1',
  'git clean -fd', 'git clean --force', 'git checkout -- a.ts', 'git checkout .', 'git checkout HEAD -- a.ts', 'git checkout -f main',
  'git switch --discard-changes main', 'git switch --force x', 'git rm -rf src', 'git rm -f a.ts', 'git restore a.ts', 'git restore --staged --worktree a.ts', '& git stash', 'X=1 git stash']
const ALLOW = ['git stash list', 'git stash show -p', 'git commit -m "fix git stash bug"', 'git reset', 'git reset --soft HEAD~1',
  'git clean -n', 'git clean -nfd', 'git checkout main', 'git checkout -b feat', 'git switch main', 'git restore --staged a.ts',
  'git switch --force-create x origin/main', 'git rm -rf --cached node_modules', 'git rm --cached -f a.ts', 'echo git stash', "git commit -F - <<'EOF'\nfix: stash\ngit stash\nEOF", 'npm run test -- stash']

test('refuses every command that throws work away and none that keeps it', () => {
  expect(BLOCK.filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(ALLOW.filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// Each of these once returned null.
const BYPASS = ['git stash 2>&1', 'git stash > /dev/null', 'git stash >/dev/null 2>&1', 'git stash &> /dev/null', 'git stash *> $null', 'git stash < /dev/null',
  '(git stash)', 'echo $(git stash)', 'echo `git stash`', 'echo "$(git stash)"', 'git commit -m "$(git stash)"', '{ git stash; }',
  'bash -c "git stash"', "sh -c 'git reset --hard'", 'bash -lc "cd x && git stash"', 'zsh -c "git stash"', 'cmd /c "git stash"',
  'powershell -Command "git stash"', 'eval "git stash"', "bash -c 'echo $(git stash)'", 'bash <<EOF\ngit stash\nEOF',
  'git stash & echo done', 'git stash | cat', 'env git stash', 'command git stash', 'sudo -n git stash', 'git.exe stash', '/usr/bin/git stash',
  'git --no-pager stash', 'git stash branch tmp', 'git stash push -m "x"', 'git stash -- a.ts', 'git stash;']
// Rules added with the bypass fix.
const NEW_BLOCK = ['git worktree remove ../wt', 'git worktree remove --force ../wt', 'git -C r worktree remove x',
  'git push --force', 'git push -f origin main', 'git push origin main --force', 'git push -fu origin main', 'git push origin +main', 'git push origin +HEAD:main',
  'git branch -D old', 'git branch -Df old', 'git branch --delete --force old', 'git branch -d -f old', 'git branch -fd old']
const NEW_ALLOW = ['git push', 'git push -u origin feat', 'git push --force-with-lease', 'git push --force-with-lease origin main',
  'git push origin feature-fix', 'git push --set-upstream origin x', 'git branch -d merged', 'git branch --delete merged', 'git branch', 'git branch -a',
  'git worktree add ../wt', 'git worktree list', 'git worktree prune', 'git stash list 2>&1', 'git stash show > out.txt',
  'git log > out.txt', 'git log --oneline 2>&1 | head', 'git commit -m "undo git reset --hard"', 'git commit -m "git stash and git push --force"',
  "git commit -m 'git branch -D x'", 'git commit -m "msg" && git log', 'echo "git stash"', "echo 'git reset --hard'", 'bash -c "echo git stash"',
  'bash -c "git status"', 'bash script.sh', 'sh -c "ls"', 'echo $(git rev-parse HEAD)', 'echo `git log -1`', '(git status)', 'git diff HEAD^ > x.patch',
  'bash <<EOF\ngit status\nEOF', "git commit -F - <<'EOF'\nbash -c 'git stash'\nEOF"]

test('every redirection, subshell, nested shell and wrapper bypass is refused', () => {
  expect(BYPASS.filter((c) => (check(c) ?? '') === '')).toEqual([])
})

test('worktree remove, plain force push and branch -D are refused, with the reason', () => {
  expect(NEW_BLOCK.filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(check('git worktree remove x')).toContain('fleet.sh clean')
  expect(check('git worktree remove x')).toContain('/makarasty-tools:prune')
  expect(['git worktree remove -h', 'git worktree remove --help', 'git worktree remove -h 2>&1 | head -20'].map((c) => check(c))).toEqual([null, null, null])
  expect(check('git push -f')).toContain('--force-with-lease')
  expect(check('git branch -D x')).toContain('unmerged')
})

test('reads, safe pushes and quoted text that merely names a command are not refused', () => {
  expect(NEW_ALLOW.filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// Red team round: line continuations, PowerShell's backtick, heredocs fed to a script, tree-ish checkouts.
test('a line continuation does not split a command in two', () => {
  expect(check('git checkout `\n -- .', 'PowerShell')).toContain('checkout')
  expect(check('git reset `\r\n --hard', 'PowerShell')).toContain('reset')
  expect(check('git reset \\\n --hard')).toContain('reset')
  expect(denial('git reset `\n --hard', false, 'PowerShell')).toContain('git reset')
})

test("in PowerShell a backtick is an escape, in Bash it is still code", () => {
  expect(check('git commit -m "explain `git stash` danger"', 'PowerShell')).toBeNull()
  expect(check('git -C "C:\\repo\\" status', 'PowerShell')).toBeNull()
  expect(check('git commit -m "a `" quote" ; git stash', 'PowerShell')).toContain('stash')
  expect(check('git commit -m "$(git stash)"', 'PowerShell')).toContain('stash')
  expect(check('git commit -m "explain `git stash` danger"', 'Bash')).toContain('stash')
})

test("only a heredoc on a shell's own stdin is code", () => {
  expect(check(`sh "$f" ask --why x <<'EOF'\nplease\ngit stash first\nEOF`)).toBeNull()
  expect(check(`bash ./x.sh <<EOF\ngit stash\nEOF`)).toBeNull()
  expect(check(`fleet.sh <<EOF\ngit stash\nEOF`)).toBeNull()
  expect(check(`bash -s <<'EOF'\ngit stash\nEOF`)).toContain('stash')
  expect(check(`cd x && /bin/sh <<EOF\ngit reset --hard\nEOF`)).toContain('reset')
})

test('checkout of a tree-ish and a path is refused, one bare name is not', () => {
  expect(['git checkout HEAD src/a.ts', 'git checkout HEAD~1 a.ts b.ts', 'git checkout main "my file.ts"'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(check('git checkout HEAD a.ts')).toContain('<tree-ish> <path>')
  expect(['git checkout main', 'git checkout -b feat main', 'git checkout -B feat origin/feat', 'git switch -C x origin/main', 'git checkout --orphan gh-pages main',
    'git checkout --track origin/x', 'git checkout -'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('a destroying call is told why, any other call and an opted-out guard are not', () => {
  expect(denial('cd x && git stash', false)).toContain('git stash')
  expect(denial('git status', false)).toBeNull()
  expect(denial('npm test', false)).toBeNull()
  expect(denial('git stash', true)).toBeNull()
  expect(denial('bash -c "git stash" 2>&1', false)).toContain('git stash')
  expect(denial('git push --force', false)).toContain('git push')
})

test('a quoted git binary is still git', () => {
  expect(check('"git" stash')).toContain('git stash')
  expect(check("'git' reset --hard")).toContain('git reset')
  expect(check('& "C:\\Program Files\\Git\\cmd\\git.exe" stash', 'PowerShell')).toContain('git stash')
  expect(check('"/usr/bin/git" stash')).toContain('git stash')
  expect(check('git "stash"')).toContain('git stash')
  expect(check('$null = git stash', 'PowerShell')).toContain('git stash')
  expect(check('& "C:\\Program Files\\Git\\cmd\\git.exe" status', 'PowerShell')).toBeNull()
})

// History and object store rewrites.
test('history and object store rewrites are refused, their read-only forms are not', () => {
  expect(['git filter-branch --tree-filter x HEAD', 'git reflog expire --expire=now --all', 'git update-ref -d refs/heads/x',
    'git read-tree --reset HEAD', 'git read-tree -u --reset HEAD', 'git rm -f a.ts', 'git rm --force a.ts', 'git rm -rf dir',
    'git gc --prune=now', 'git gc --aggressive --prune=now'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(check('git rm -f a.ts')).toContain('uncommitted')
  expect(['git rm a.ts', 'git rm -r dir', 'git rm --cached x', 'git reflog', 'git reflog show', 'git gc', 'git gc --auto',
    'git update-ref refs/heads/x HEAD', 'git read-tree HEAD'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('a variable in place of git or its subcommand fails closed', () => {
  expect(check('git $x')).toContain('variable')
  expect(check('git "$x" -f')).toContain('variable')
  expect(check('$g stash')).toContain('variable')
  expect(check('& $g reset --hard', 'PowerShell')).toContain('variable')
  expect(denial('$g stash', false)).toContain('variable')
  expect(check('$g stash')).toContain('variable')
  expect(check("git stash list | Where-Object { $_ -match 'stash' }", 'PowerShell')).toBeNull()
  expect(check('& "$env:ProgramFiles\\dotnet\\dotnet.exe" restore', 'PowerShell')).toBeNull()
  expect(check('"$DOCKER" rm -f web')).toBeNull()
  expect(['$g status', 'git log $sha', 'git checkout $branch', 'echo $x', '"$f" clean .fleet/r1 --remove', '"$f" worktree "$r" 01',
    '$env:X = "1"; npm test'].filter((c) => (check(c, c.startsWith('$env') ? 'PowerShell' : 'Bash') ?? '') !== '')).toEqual([])
})

// Review round: a shell keyword or a glued brace once hid git, and PowerShell's eval went unread.
test('git behind a shell keyword, inside a block or in Invoke-Expression is still git', () => {
  expect(['for f in $(git diff --name-only); do git checkout -- "$f"; done', 'if git diff --quiet; then echo ok; else git stash; fi',
    'while read f; do git restore "$f"; done < list', 'until git stash; do sleep 1; done', 'if true; then git reset --hard; fi',
    'time git stash', '! git stash'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['foreach ($f in $x) {git stash}', 'foreach ($f in $x) { git stash }', 'if ($y) {git reset --hard}',
    'Invoke-Expression "git stash"', 'iex "git reset --hard"', 'iex \'git stash\''].filter((c) => (check(c, 'PowerShell') ?? '') === '')).toEqual([])
  expect(['if git diff --quiet; then echo clean; fi', 'for b in a b; do git log -1 $b; done'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['foreach ($f in $files) { git add -- $f }', 'foreach ($b in $x) {git checkout main}', 'iex "git status"']
    .filter((c) => (check(c, 'PowerShell') ?? '') !== '')).toEqual([])
})

// Review round: a block behind a cmdlet, a shell given its command unquoted, a wrapper with its own arguments.
test('git in a block, an unquoted shell command or behind a wrapper with arguments is still git', () => {
  expect(['Get-ChildItem | ForEach-Object { git checkout -- $_.Name }', '$a | % { git stash }', 'try { git stash } catch {}',
    'cmd /c git stash', 'cmd.exe /c git checkout -- .', 'powershell -Command git stash', 'pwsh -NoProfile -Command git stash']
    .filter((c) => (check(c, 'PowerShell') ?? '') === '')).toEqual([])
  expect(['function f { git stash; }; f', 'timeout 60 git checkout -- .', 'nice -n 10 git stash', 'sudo -u bob git stash',
    'env -C /x git stash', 'watch git stash', 'coproc git stash', 'xargs -I{} git checkout -- {}', 'cmd /c git stash push -m "x"']
    .filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['timeout 60 git status', 'cmd /c git status', 'git log --format=%H@{u}'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['pwsh -Command git log -1', 'Get-ChildItem | ForEach-Object { git add -- $_.Name }'].filter((c) => (check(c, 'PowerShell') ?? '') !== '')).toEqual([])
})

// Review round: a reversed patch, combined short flags, a command run by find or by every submodule.
test('a reversed apply, -qf, find -exec and submodule foreach are refused', () => {
  expect(['git diff | git apply -R', 'git apply --reverse p.patch', 'git apply -R --index p.patch', 'git apply -3R p.patch',
    'git checkout -qf main', 'git checkout -fq main', 'git switch -fq main', 'git switch -qf main',
    'find . -exec git checkout -- {} \\;', 'find . -name "*.ts" -execdir git restore {} +', "find . -exec sh -c 'git stash' \\;",
    'find . -exec git checkout -- {} ;',
    'git submodule foreach git reset --hard', "git submodule foreach 'git stash'", 'git submodule foreach --recursive git clean -fd']
    .filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(check('git apply -R p.patch')).toContain('--cached')
})

// Review round 6: a reversed apply that only reads the patch changes nothing; --apply makes it write again.
test('a read-only reversed apply passes, and --apply with it is refused', () => {
  expect(['git apply -R --check x.patch', 'git apply -R --stat x.patch', 'git apply --reverse --numstat x.patch',
    'git apply -R --summary x.patch'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['git apply -R --check --apply x.patch', 'git apply -R --stat --apply x.patch'].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

test('a cached reversed apply, a trailing -- and stash create are not refused', () => {
  expect(['git apply -R --cached p.patch', 'git apply p.patch', 'git apply --check p.patch', 'git checkout main --',
    'git checkout -q main', 'git switch -q main', 'git stash create', 'git stash create "wip"',
    'find . -exec git log -1 -- {} \\;', 'find . -name x -print', 'git submodule foreach git status', 'git submodule update --init']
    .filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// Review round 7: quoted and abbreviated flags, path-like checkouts, remote deletes, branch overwrites, stash by another name.
const ROUND7_BLOCK = ['git reset "--hard"', "git reset '--hard' HEAD~1", 'git clean "-fd"', 'git push "--force"', 'git push origin "+main"', 'git "-C" . stash',
  "git st''ash", 'git "st"ash', 'git reset --har', 'git reset --ha', 'git reset --mer', 'git reset --kee', 'git clean --for', 'git clean --forc', 'git checkout --forc main',
  'git switch --discard main', 'git apply --rev p.patch',
  'git checkout src/', 'git checkout ./', 'git checkout "."', 'git checkout :/', 'git checkout ../x', 'git checkout *', 'git checkout --ours a.ts', 'git checkout --theirs a.ts',
  'git push origin --delete main', 'git push -d origin x', 'git push origin :main', 'git push --mirror', 'git push --prune', 'git push --dele origin x',
  'git branch -f main HEAD~5', 'git branch --force main HEAD~5', 'git branch -M a b', 'git branch -C a b', 'git branch -fm a b',
  'git pull --autostash', 'git rebase --autostash main', 'git merge --autostash x', 'git pull --autos', 'git -c rebase.autoStash=true pull', 'git -c merge.autostash=true merge x',
  'git reflog delete HEAD@{0}', 'git gc --prune=all', 'git gc --prune now', 'git gc --prune=now', 'git prune', 'git prune --expire now',
  'git --attr-source HEAD stash', 'git --config-env a=B stash', 'git --super-prefix x/ stash',
  'git -c alias.x="reset --hard" x', 'git -calias.x=stash x', 'git --config-env alias.x=V x', 'git config alias.nuke "reset --hard"', 'git config --global alias.co checkout',
  'wsl git stash', 'wsl -e git stash', 'wsl.exe bash -c "git stash"', 'doas git stash', 'runuser -u x git stash', 'flock x git stash', 'taskset 1 git stash',
  'strace git stash', 'chronic git stash', 'su -c "git stash"', 'env -S "git stash"']
const ROUND7_ALLOW = ['git checkout main', 'git checkout feature/x', 'git checkout origin/main', 'git checkout -b x', 'git switch -c x', 'git push origin main',
  'git push --force-with-lease', 'git push --force-with-lease=main:abc origin main', 'git push --force-if-includes', 'git push -u origin feat', 'git push origin HEAD:main',
  'git pull --rebase', 'git pull --no-autostash', 'git rebase main', 'git rebase --abort', 'git branch -d merged', 'git branch --list', 'git branch --set-upstream-to=origin/x',
  'git config user.name x', 'git config --get alias.co', 'git config --get-regexp ^alias', 'git config --global user.email a@b.c', 'git gc', 'git gc --auto',
  'git prune --dry-run', 'git prune -n', 'git reflog show', 'git reset --soft HEAD~1', 'git reset --mixed', 'git -c core.x=y status', 'git -c rebase.autoStash=false pull',
  'git -C . status', 'git "-C" . status', 'git --attr-source HEAD status', 'git commit -m "git reset --hard"', 'git commit -m "git push --force origin :main"',
  'wsl ls', 'doas ls', 'su -c "ls"', 'env -S "git status"', 'flock x ls', 'git log --format="%H --hard"']

test('quoted and abbreviated flags, path checkouts, remote deletes and branch overwrites are refused; their safe forms are not', () => {
  expect(ROUND7_BLOCK.filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(ROUND7_ALLOW.filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(check('git -c alias.x="reset --hard" x')).toContain('hide the real subcommand')
  expect(check('git config alias.x stash')).toContain('hide the real subcommand')
})

// Review round 8: option values are not flags, config keys ignore case, hooks and signing stay on.
test('a value after a long option is not read as a flag, and config keys match without case', () => {
  expect(['git branch --sort -refname', 'git branch --sort=-refname', 'git branch --format -x', 'git branch --format=%(refname)', 'git branch --contains HEAD',
    'git branch --merged main', 'git branch --no-merged main', 'git branch --points-at HEAD', 'git branch --color=always', 'git branch --column',
    'git branch -u origin/x', 'git branch --set-upstream-to origin/x', 'git branch -vv --sort -committerdate'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['git branch --sort -refname -D old', 'git branch -u origin/x -f x', 'git -c Alias.x="reset --hard" x', 'git -c ALIAS.x=stash x', 'git config Alias.x stash',
    'git -c Rebase.AutoStash=true pull', 'git --config-env Alias.x=V x'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['git -C alias.d status', 'git -C Alias.d log'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('skipping hooks or signing is refused, the reads and unrelated -n are not', () => {
  expect(['git commit --no-verify -m x', 'git commit -n -m x', 'git commit -nm "x"', 'git commit -anm x', 'git commit -m x -n', 'git commit --no-ver -m x',
    'git push --no-verify', 'git merge --no-verify x', 'git am --no-verify p.mbox', 'git am -n p.mbox', 'git rebase --no-verify main',
    'git commit --no-gpg-sign -m x', 'git merge --no-gpg-sign x', 'git rebase --no-gpg-sign main', 'git cherry-pick --no-gpg-sign x', 'git tag --no-gpg-sign v1',
    'git -c core.hooksPath=/dev/null commit -m x', 'git -c core.hookspath=x status', 'git -c commit.gpgsign=false commit -m x', 'git -c Commit.GpgSign=no commit -m x',
    'git --config-env core.hooksPath=V commit -m x', 'git --config-env=commit.gpgsign=V commit -m x'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(check('git commit --no-verify -m x')).toContain('run it themselves with `!`')
  expect(['git commit -m "--no-verify mentioned"', 'git commit -m "-n"', 'git commit --dry-run', 'git log -n 5', 'git rev-list -n 1 HEAD',
    'git config core.hooksPath', 'git config --get core.hooksPath', 'git -c core.autocrlf=false commit -m x', 'git -c commit.gpgsign=true commit -m x',
    'git push -n', 'git push --dry-run', 'git merge -n x', 'git rebase -n main', 'git cherry-pick -n x', 'git revert -n x', 'git clean -n', 'git rm -n a.ts',
    'git add -n .', 'git mv -n a b', 'git prune -n', 'git commit -S -m x', 'git tag -s v1'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// Review round 9 (red team): a message glued to -m is not -n, nothing after `--` is a flag, config reads stay reads.
test('a short cluster stops at its value, and nothing after -- is a flag', () => {
  expect(['git commit -m"init"', "git commit -m'init'", 'git commit -minit', 'git commit -m x -uno', 'git commit -uno -m x',
    'git commit -m x -- -n', 'git commit -m x -- --no-verify', 'git commit -m "x" -S', 'git am -p1 p.mbox', 'git commit -C HEAD', 'git commit -F -n.txt',
    'git commit -m --no-verify', 'git commit --message -n', 'git commit --message "-n"', 'git commit --author "A <a@b.c>" -m x', 'git pull -n', 'git pull --no-stat'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['git commit -nm"init"', 'git commit -anm x', 'git commit -n -m x', 'git commit -m x -n', 'git commit -qn', 'git am -qn p.mbox', 'git commit -m x --no-verify',
    'git pull --no-verify', 'git pull --no-gpg-sign', 'git revert --no-gpg-sign x'].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

test('git config alias and hook writes are refused, reads and other keys are not', () => {
  expect(['git config alias.co', 'git config user.name alias.foo', 'git config --global core.hooksPath', 'git config --get alias.co', 'git config get alias.co',
    'git config --unset alias.co', 'git config --list', 'git config --global --get commit.gpgsign', 'git config commit.gpgsign',
    'git config commit.gpgsign true', 'git config --global commit.gpgsign true', 'git config -f x.cfg user.name y'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['git config alias.co checkout', 'git config --global alias.x "reset --hard"', 'git config --add alias.x y', 'git config set alias.x y',
    'git config --global core.hooksPath /dev/null', 'git config --local core.hookspath /x', 'git config --system CORE.HOOKSPATH NUL', 'git config --worktree core.hooksPath /dev/null',
    'git config commit.gpgsign false', 'git config --global tag.gpgsign no', 'git config commit.gpgSign OFF', 'git config gpg.program true'].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

test('inline config is read without case or spelling tricks, env config is refused', () => {
  expect(['git -c commit.gpgsign=FALSE commit -m x', 'git -c commit.gpgsign=No commit -m x', 'git -c commit.gpgsign=0 commit -m x', 'git -c commit.gpgsign= commit -m x',
    'git -c gpg.program=true commit -m x', 'git -c GPG.Program=True tag v1', 'git -c rebase.autostash=TRUE pull',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x', "GIT_CONFIG_PARAMETERS=\"'core.hooksPath=x'\" git commit -m x",
    'env GIT_CONFIG_COUNT=1 git status'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['git -c commit.gpgsign=true commit -m x', 'git -c rebase.autostash=false pull', 'git -c rebase.autostash=OFF pull', 'git -c rebase.autostash= pull', 'FOO=1 git status'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('rm, read-tree and gc are refused by abbreviated and dated flags', () => {
  expect(['git rm --forc a.ts', 'git rm --fo a.ts', 'git read-tree --res HEAD', 'git gc --prune=NOW', 'git gc --prune=0', 'git gc --prune=1.hour.ago', 'git gc --prune=3.days.ago', 'git gc --prune=all']
    .filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['git rm --cach a.ts', 'git rm --cached -f a.ts', 'git gc', 'git gc --prune', 'git gc --no-prune', 'git read-tree HEAD'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// Review round 10 (red team, false blocks): rename of the current branch, -qb, other tools' subcommand words, git's default prune age, hooks setup.
test('everyday setups pass: first-push rename, clustered -b, other tools behind a variable, default gc age, relative hooksPath', () => {
  expect(['git branch -M main', 'git branch -m main', 'git init app && cd app && git add . && git commit -m init && git branch -M main',
    'git checkout -qb feature origin/main', 'git checkout -tb feat origin/feat', 'git checkout -b feat',
    '$DOTNET restore', '"$DOTNET" restore', '$NUGET restore', '$SVN checkout url dir', '$MAKE clean -f build.mk', '$G apply p.patch', '$G branch -D x',
    'git gc --aggressive --prune=2.weeks.ago', 'git gc --prune=1.month.ago', 'git gc --prune=2.years.ago', 'git gc --prune=2020-01-01', 'git gc --prune', 'git gc --no-prune',
    'git config core.hooksPath .husky', 'git config core.hooksPath .githooks', 'git config --local core.hooksPath tools/hooks', 'git config --global core.hooksPath hooks',
    "git config --global gpg.program 'C:/Program Files/Git/usr/bin/gpg.exe'", 'git config gpg.program gpg2', 'git config gpg.program /usr/bin/gpg',
    "git -c gpg.program='C:/Program Files/Git/usr/bin/gpg.exe' commit -S -m x", 'git -c gpg.program=gpg2 tag -s v1'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['git branch -M a b', 'git branch -C a b', 'git branch -f main HEAD~5', 'git branch -D x', 'git branch -Mf main', '$g stash', '$g reset --hard',
    'git gc --prune=NOW', 'git gc --prune=0', 'git gc --prune=1.hour.ago', 'git gc --prune=3.days.ago', 'git gc --prune=yesterday', 'git gc --prune now', 'git gc --prune=ALL',
    'git config core.hooksPath ""', 'git config core.hooksPath /dev/null', 'git config core.hooksPath NUL', 'git config core.hooksPath nul', 'git config --global core.hooksPath /opt/hooks',
    'git config core.hooksPath C:/hooks', 'git config alias.x stash', 'git -c core.hooksPath=.husky commit -m x', 'git -c core.hooksPath=/dev/null commit -m x',
    'git config gpg.program true', 'git config gpg.program false', 'git config gpg.program :', 'git config gpg.program echo', 'git config gpg.program cat',
    'git config gpg.program /bin/true', 'git config gpg.program /usr/bin/true', 'git -c gpg.program=true commit -m x', 'git -c gpg.program=/bin/true commit -S -m x',
    'git -c gpg.program=: tag -s v1'].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

// Review round 11: a discard in a private tree (own worktree, temp clone) runs; the rest is refused in every tree.
const MAIN = { cwd: 'C:/Users/mky/Desktop/LiveProjects/app' }
const WT = { cwd: 'C:\\Users\\mky\\Desktop\\LiveProjects\\app\\.claude\\worktrees\\fleet-1' }
const TMP = { cwd: 'C:\\Users\\mky\\AppData\\Local\\Temp\\claude\\essp', tmp: ['C:\\Users\\mky\\AppData\\Local\\Temp'] }
test('a discard in a private tree runs, the same in the shared tree and every non-discard rule do not', () => {
  expect(['cd C:/x/.claude/worktrees/fleet-1 && git checkout -- a.ts', 'git -C /tmp/clone reset --hard', 'cd "C:/x/.claude/worktrees/fleet-1/frontend"; git checkout --ours -- a.ts',
    'cd /tmp/llwt-rost || exit 1; git checkout --ours -- docs/a.md', 'cd /c/Users/mky/AppData/Local/Temp/claude/essp && git stash', 'pushd .claude/worktrees/w && git clean -fd',
    'Set-Location C:\\x\\.claude\\worktrees\\w; git restore .', 'cd $TMPDIR/c && git reset --hard', 'cd /x/.claude/worktrees/w && bash -c "git reset --hard"',
    'cd /x/.claude/worktrees/w && git rm -f a.ts && git apply -R p.patch && git pull --autostash',
    'git -C /tmp/a -C ../b reset --hard'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['cd /x/main && git checkout -- a.ts', 'git -C /x/main reset --hard', 'git -C /tmp reset --hard', 'cd /tmp && git stash', 'cd /x/.claude/worktrees/w && cd ../.. && git stash',
    'cd /tmp/c && git -C /x/main reset --hard', 'cd /tmp/c && cd /x/main && git stash', 'cd /tmp/c/../../x/main && git stash', 'cd "$P" && git reset --hard', 'cd - && git stash',
    'cd /x/.claude/worktrees && git stash', 'git -C /x/.claude/worktrees/w stash', 'cd /x/.claude/worktrees/w/sub && cd .. && git stash', 'git -C /x/.claude/worktrees/w stash pop', 'GIT_DIR=/x/main/.git git reset --hard', 'git --work-tree=/x/main reset --hard', 'git stash'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['cd .claude/worktrees/w && git worktree remove .', 'cd /tmp/c && git commit --no-verify -m x', 'cd /tmp/c && git commit -nm x', 'cd /tmp/c && git push --force',
    'cd /tmp/c && git push origin :main', 'cd /tmp/c && git branch -D x', 'cd /tmp/c && git filter-branch -f x', 'cd /tmp/c && git reflog expire --all', 'cd /tmp/c && git update-ref -d refs/x',
    'cd /tmp/c && git gc --prune=now', 'cd /tmp/c && git -c core.hooksPath=/dev/null commit -m x', 'cd /tmp/c && git config alias.x stash', 'cd /tmp/c && git read-tree --reset HEAD',
    'GIT_CONFIG_COUNT=1 git -C /tmp/c status', 'cd /tmp/c && git commit --no-gpg-sign -m x'].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

test('the session directory decides when no cd or -C names the tree', () => {
  expect(['git reset --hard', 'git checkout -- a.ts', 'git clean -fd', 'git restore .'].filter((c) => (check(c, 'Bash', WT) ?? '') !== '')).toEqual([])
  // refs/stash is one stack for every worktree of the repo, so a stash there is refused (2026-12-01).
  expect(check('git stash', 'Bash', WT)).toContain('refs/stash')
  expect(check('git stash pop', 'Bash', { cwd: 'C:/wt1' })).toContain('refs/stash')
  expect(['git stash', 'git reset --hard'].filter((c) => (check(c, 'Bash', TMP) ?? '') !== '')).toEqual([])
  expect(check('cd /c/Users/mky/AppData/Local/Temp/claude/x && git stash', 'Bash', MAIN)).toBeNull()
  expect(check('cd C:/Users/mky/AppData/Local/Temp/claude/x && git stash', 'Bash', { cwd: '/x', tmp: [] })).toBeNull()
  expect(check('git stash', 'Bash', { cwd: '/x/y', tmp: ['/var/t'] })).toContain('stash')
  expect(check('cd /var/t/c && git stash', 'Bash', { cwd: '/x/y', tmp: ['/var/t'] })).toBeNull()
  expect(['git stash', 'git reset --hard', 'git checkout -- a.ts', 'git push --force', 'git worktree remove x', 'git commit --no-verify -m x'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(['git push --force', 'git worktree remove x', 'git commit --no-verify -m x', 'git branch -D x'].filter((c) => (check(c, 'Bash', WT) ?? '') === '')).toEqual([])
})

test('the refusal says why and names no other way to discard', () => {
  const m = must(denial('git checkout -- a.ts', false, 'Bash', MAIN))
  expect(m).toContain("other chats' uncommitted work")
  expect(m).toContain('ask them to run it themselves with `!`')
  expect(m).toContain('copy the file aside')
  expect(m.includes('git show') || m.includes('HEAD:')).toEqual(false)
  expect(denial('git checkout -- a.ts', false, 'Bash', WT)).toBeNull()
  expect(denial('git push --force', false, 'Bash', WT)).toContain('git push')
})

// Review at b5c8c49: each of these once returned null (or refused a harmless command).
test('a heredoc hides neither the rest of its line nor code piped into a shell', () => {
  expect([
    "git commit -F - <<'EOF' && git push --force\nmsg\nEOF", 'git commit -F - <<EOF; git stash\nmsg\nEOF', "cat <<'EOF' | bash\ngit stash\nEOF",
    'cat <<EOF | sh -s\ngit reset --hard\nEOF', 'bash <<< "git stash"', "bash <<<'git stash'", 'bash <<< git\\ stash', 'zsh -s <<< "git stash"',
    'git $(echo stash)', 'git `echo stash`', 'git st$(echo ash)', '$(echo git) stash', 'git -C $(pwd) stash', "echo a@' '; git stash; echo '@'",
  ].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect([
    "git commit -F - <<'EOF' && git log\nmsg\ngit stash\nEOF", "cat <<'EOF' > notes.md\ngit stash\nEOF", "cat <<'EOF' | grep x\ngit stash\nEOF",
    'git commit -F - <<< "git stash"', 'bash -c "git status" <<< "git stash"', 'echo $(git rev-parse HEAD)', 'git log $(git merge-base a b)..b',
    "git checkout -qb feat origin/feat", 'git reset "--soft"',
  ].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(["git commit -m @'\nmsg\n'@; git stash"].filter((c) => (check(c, 'PowerShell') ?? '') === '')).toEqual([])
})

// Staging or committing everything sweeps other sessions' files: refused in the shared tree, allowed in a private worktree.
const SWEEP = ['git add -A', 'git add --all', 'git add .', 'git add ./', 'git add -A .', 'git add -- .', 'git add -f .', 'git add -Af', 'git add :/', 'git add --al', 'git add -u', 'git add --update', 'git add -A src .', 'git add --all src :/', 'git add -u :',
  'git init && git add -A', 'git clone u x && git add -A', 'git init /tmp/x && git add -A', 'git -C /c/wtmerge init && git add -A', 'git init app && git add -A', 'git init . && git add -A', 'git init ./ && git commit -am x', 'git clone u . && git add -A', 'git init .. && git add -A',
  'git init C:/Users/mky/Desktop/LiveProjects/app && git add -A', 'git init /c/Users/mky/Desktop/LiveProjects/app/ && git add -A', 'git clone u C:/Users/mky/Desktop && git add -A',
  'git commit -a -m x', 'git commit -am x', 'git commit -am"init"', 'git commit --all -m x', 'git commit -m x -a', 'git commit --amend -a --no-edit',
  'git add -A && git commit -m "wip" 2>&1', 'git -C /x/main add -A', 'cd /x/main && git add .', 'bash -c "git add -A"']
const SCOPED = ['git add src/a.ts', 'git add -A src', 'git add -A -- src/a.ts', 'git add --all src/', 'git add -u src', 'git add -p', 'git add -n .', 'git add --dry-run -A', 'git add ./src/a.ts',
  'git commit -m x', 'git commit -m "-a"', 'git commit -m "git add -A"', 'git commit --allow-empty -m x', 'git commit --dry-run -a', 'git commit -m x -- a.ts',
  'git commit --author "A <a@b.c>" -m x', 'echo git add -A', 'git init app && cd app && git add . && git commit -am init', 'git init C:/tmpx && cd /c/tmpx && git add -A', 'git init /c/tmpy && cd C:/tmpy && git commit -am x','git clone u x && cd x && git add -A', 'git clone u && cd u && git add -A',
  'git init /tmp/x && git -C /tmp/x add -A']
const PRIVATE = ['C:\\wtmerge', 'C:\\wtRM01\\frontend', 'C:/wt', '/c/wtmerge', '/c/wtRM01/sub', 'D:\\wtx', 'C:\\Users\\mky\\app\\.claude\\worktrees\\fleet-1', 'C:\\Users\\mky\\AppData\\Local\\Temp\\clone']
test('git add -A / . and commit -a are refused in the shared tree and allowed in a private worktree', () => {
  expect(SWEEP.filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(SCOPED.filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
  expect(check('git add -A', 'Bash', MAIN)).toContain('your own paths')
  expect(check('git commit -am x', 'Bash', MAIN)).toContain('git commit -a')
  // 2026-11-17: a fixture script's cd failed and this ran in the shared tree, then a commit deleted every file from master.
  expect(['git rm -rq --cached .', 'git rm -r --cached .', 'git rm -r --cached :/', 'git rm -r .'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(['git rm --cached a.ts', 'git rm -r --cached src/old', 'git rm a.ts'].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
  expect(check('git rm -r --cached .', 'Bash', { cwd: 'C:\\wtmerge' })).toBeFalsy()
  for (const cwd of PRIVATE) expect(SWEEP.filter((c) => !/ -C |cd |init|clone/u.test(c) && (check(c, 'Bash', { cwd }) ?? '') !== '')).toEqual([])
  expect(['cd C:/wtmerge && git add -A', 'cd /c/wtRM01 && git commit -am x', 'git -C C:\\wtmerge add .', 'cd /c/wtmerge/sub; git add .'].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
  // A tmp/wt-x folder is a worktree only when the hook found a .git FILE at its root; a plain folder there belongs to the shared tree.
  const TW = ['C:\\work\\app\\tmp\\wt-feat', '/c/work/app/.tmp/wt1/sub']
  const LINKED = ['C:/work/app/tmp/wt-feat', 'C:/work/app/.tmp/wt1']
  expect(TW.filter((cwd) => (check('git add -A', 'Bash', { cwd }) ?? '') === '')).toEqual([])
  expect(TW.filter((cwd) => (check('git add -A', 'Bash', { cwd, linked: LINKED }) ?? '') !== '')).toEqual([])
  expect(check('git add -A', 'Bash', { cwd: 'C:\\work\\app\\tmp\\wt-notes', linked: LINKED })).toBeTruthy()
  expect(check('git reset --hard', 'Bash', { cwd: TW[0] ?? '', linked: LINKED })).toBeTruthy()
  // Not a private tree: a folder that only starts like one, or a wt dir deeper in the tree.
  expect(['C:\\Users\\mky\\wtmerge', 'C:\\work', '/c/swt', 'C:\\work\\app\\tmp', 'C:\\work\\app\\tmp\\scratch'].filter((cwd) => (check('git add -A', 'Bash', { cwd }) ?? '') === '')).toEqual([])
  // A wt* worktree frees only add -A and commit -a: every discard and every other rule still holds there.
  const WTM = { cwd: 'C:\\wtmerge' }
  expect(['git reset --hard', 'git clean -fdx', 'git checkout -- .', 'git stash drop', 'git stash', 'git restore .', 'git push --force', 'git rm -f a.ts', 'git commit --no-verify -m x',
    'cd C:/wtmerge && git reset --hard', 'cd /c/wtRM01 && git clean -fd'].filter((c) => (check(c, 'Bash', c.startsWith('cd') ? MAIN : WTM) ?? '') === '')).toEqual([])
  expect(check('git push --force', 'Bash', WTM)).toContain('git push')
})

test('a scratch GIT_INDEX_FILE frees add -A, and only that', () => {
  const handoff = `p="x.patch"; i="\${p%.patch}.index"; mkdir -p "$(dirname "$p")" &&\nGIT_INDEX_FILE="$i" git read-tree HEAD && GIT_INDEX_FILE="$i" git add -A &&\nGIT_INDEX_FILE="$i" git diff --cached --binary HEAD > "$p"; rm -f "$i"`
  expect(['GIT_INDEX_FILE=/tmp/i git add -A', 'GIT_INDEX_FILE=x git add .', 'env GIT_INDEX_FILE=x git add -A', handoff].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
  expect(check("$env:GIT_INDEX_FILE='x'; git add -A", 'PowerShell', MAIN)).toBeNull()
  expect(['git add -A', 'GIT_INDEX_FILE= git add -A', 'FOO=1 git add -A', 'GIT_INDEX_FILE=x git reset --hard', 'GIT_INDEX_FILE=x git clean -fd', 'env GIT_INDEX_FILE=x git checkout -- .',
    'GIT_INDEX_FILE=x git commit --amend --no-edit', 'GIT_INDEX_FILE=x git push --force'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(check("$env:GIT_INDEX_FILE='x'; git reset --hard", 'PowerShell', MAIN)).toContain('reset')
})

test('git commit --amend needs --only or paths', () => {
  expect(['git commit --amend', 'git commit --amend --no-edit', 'git commit --amend -m x', 'git commit --amend -F msg.txt', 'git commit --amend --reuse-message=HEAD', 'git commit -m x --amend',
    'git commit --amen --no-edit', 'git -C r commit --amend --no-edit'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(check('git commit --amend', 'Bash', MAIN)).toContain('amend only with --only')
  expect(['git commit --amend --only -F -', 'git commit --amend -o -m x', 'git commit --amend --no-edit -- a.ts b.ts', 'git commit --amend --only -- a.ts', 'git commit -m "--amend"',
    'git commit -m x', 'git commit --amend -m "-- x"'].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual(['git commit --amend -m "-- x"'])
  expect(['git commit --amend --no-edit'].filter((c) => (check(c, 'Bash', { cwd: 'C:\\wtmerge' }) ?? '') !== '')).toEqual([])
  expect(check('git commit --amend --no-edit', 'Bash', { cwd: 'C:\\Users\\mky\\app\\.claude\\worktrees\\w1' })).toBeNull()
})

test('git commit or push piped into tail/head/tee/Select-Object is refused unless pipefail or PIPESTATUS', () => {
  expect(['git push 2>&1 | tail -5', 'git commit -m x | Select-Object -Last 3', 'git commit -m x | select -Last 3', 'git push | tee out.log', 'git -C r push origin main | head',
    'git add a && git commit -m x 2>&1 | tail -3', 'git.exe push | Select-Object -First 2'].filter((c) => (check(c, c.includes('Select') || c.includes('select') ? 'PowerShell' : 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(check('git push 2>&1 | tail -5')).toContain('set -o pipefail;')
  // inside a subshell or a group the pipe still hides the exit code
  expect(['(git push | tail)', '{ git commit -m x | tail -3; }', '( git push 2>&1 | head )'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(['set -o pipefail; git push | tail -3', 'git push | tail -3; echo ${PIPESTATUS[0]}', 'git log | head', 'git log --grep=push | head', 'git commit -m "x | tail"', 'git push || tail x',
    'git push && git log | head', 'git commit -m x | cat'].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
})

test('a refused pipe says why and the one fix, names the refused part, and does not claim the command cannot be undone', () => {
  const m = must(denial('git add a.ts && git commit -m x 2>&1 | tail -3 && git status', false, 'Bash', MAIN))
  expect(m).toContain("a pipe hides git's exit code")
  expect(m).toContain('git commit piped into tail')
  expect(m).toContain('re-send it bare')
  expect(m).toContain('set -o pipefail;')
  expect(m).toContain('The other parts of the line need no change')
  for (const w of ['cannot be undone', "other chats'", 'ask them to run it', 'MAKARASTY_GIT_GUARD']) expect(m.includes(w)).toEqual(false)
  expect(denial('git push | Select-Object -First 2', false, 'PowerShell', MAIN)).toContain('git push piped into Select-Object')
  // a real discard keeps its reason, and its note names the project's tmp/wt-<name> worktree (not C:\wt*) and says a discard there is still guarded
  const d = must(denial('git stash', false, 'Bash', { cwd: 'C:\\wtpush' }))
  expect(d).toContain('cannot be undone')
  expect(d).toContain('tmp/wt-<name>')
  expect(d).not.toContain('C:\\wt*')
  expect(d).toContain('but a discard there still is')
})

test('in PowerShell neither pipefail nor PIPESTATUS unlocks a pipe, and its advice is not Bash advice', () => {
  expect(['set -o pipefail; git push | Select-Object -Last 3', 'git push | select -Last 3; echo $PIPESTATUS', 'git push 2>&1 | tail -3; echo ${PIPESTATUS[0]}'].filter((c) => (check(c, 'PowerShell', MAIN) ?? '') === '')).toEqual([])
  const m = must(check('git push 2>&1 | Select-Object -Last 3', 'PowerShell', MAIN))
  expect(m).toContain('$LASTEXITCODE')
  expect(m.includes('pipefail')).toEqual(false)
  expect(check('set -o pipefail; git push | tail -3', 'Bash', MAIN)).toBeNull()
})

test('a pipe refusal never says the rest of the line is fine when another part is refused too', () => {
  const c = 'git reset --hard HEAD~1 && git commit -m x | tail -1'
  const m = must(check(c, 'Bash', MAIN))
  expect(m).toContain('git reset')
  expect(m).toContain('Also refused: git commit ... | tail')
  expect(m.includes('need no change')).toEqual(false)
  expect(denial(c, false, 'Bash', MAIN)).toContain('cannot be undone')
  expect(check('git reset --hard HEAD~1 && git commit -m x | tail -1', 'Bash', WT)).toContain('piped into tail')
  expect(check('git reset --hard HEAD~1 && git commit -m x | tail -1', 'Bash', WT)).toContain('need no change')
})

test('the pipefail/PIPESTATUS exemption counts only live text, not a comment, a quoted word or $?', () => {
  expect(['git push | tail # PIPESTATUS', 'git commit -m "PIPESTATUS" | tail -3', 'git push | tail; echo exit=$?', 'git push | tail # set -o pipefail',
    'git push | tail -3; set -o pipefail', 'echo set -o pipefail; git push | tail', 'echo "set -o pipefail"; git push | tail', "git commit -m '${PIPESTATUS[0]}' | tail", 'set +o pipefail; git push | tail', 'git commit -m "x" | tail # "${PIPESTATUS[0]}"']
    .filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(['set -o pipefail; git push | tail -3', 'set -euo pipefail; git push | tail -3', 'git push | tail; echo ${PIPESTATUS[0]}', 'git push | tail; echo $PIPESTATUS',
    'git push 2>&1 | tail -3; echo "rc=${PIPESTATUS[0]}"', 'git push | tail -3; [ "${PIPESTATUS[0]}" -eq 0 ]', 'shopt -so pipefail; git push | tail', 'set -o errexit -o pipefail; git push | tail',
    'set -o pipefail && git push | tail', 'git commit -m "fix #12" 2>&1 | tail -3; echo "rc=${PIPESTATUS[0]}"', '(set -o pipefail; git push | tail -3)', '{ set -o pipefail; git push | tail -3; }']
    .filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
})

test('commit -a under a scratch index is still refused (it moves the real branch)', () => {
  expect(['GIT_INDEX_FILE=/tmp/i git commit -am x', 'GIT_INDEX_FILE=x git commit -a -m x', 'env GIT_INDEX_FILE=x git commit --all -m x'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(check('GIT_INDEX_FILE=/tmp/i git commit -am x', 'Bash', MAIN)).toContain('git commit -a')
})

test('a GIT_INDEX_FILE that is the repo index or computed does not free add -A', () => {
  expect(['GIT_INDEX_FILE=.git/index git add -A', 'GIT_INDEX_FILE=index git add -A', 'GIT_INDEX_FILE=/r/.git/INDEX git add -A', 'GIT_INDEX_FILE="$(git rev-parse --git-path index)" git add -A',
    'GIT_INDEX_FILE=$(git rev-parse --git-path index) git add -A', 'GIT_INDEX_FILE=`git rev-parse --git-path index` git add -A', 'GIT_INDEX_FILE="${GIT_DIR}/i" git add -A',
    'GIT_INDEX_FILE=/tmp/i GIT_INDEX_FILE=.git/index git add -A'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(['GIT_INDEX_FILE=/tmp/i.index git add -A', 'GIT_INDEX_FILE="$i" git add -A', 'GIT_INDEX_FILE=.git/index GIT_INDEX_FILE=/tmp/i git add -A'].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
  expect(check("$env:GIT_INDEX_FILE='.git/index'; git add -A", 'PowerShell', MAIN)).toContain('add')
  expect(check("$env:GIT_INDEX_FILE='$(git rev-parse --git-path index)'; git add -A", 'PowerShell', MAIN)).toContain('add')
})

test('PowerShell: removing or clearing GIT_INDEX_FILE ends the exemption', () => {
  expect(check("$env:GIT_INDEX_FILE='x'; git add -A; Remove-Item Env:GIT_INDEX_FILE; git add -A", 'PowerShell', MAIN)).toContain('add')
  expect(check("$env:GIT_INDEX_FILE='x'; git add -A; remove-item env:git_index_file; git add -A", 'PowerShell', MAIN)).toContain('add')
  expect(check("$env:GIT_INDEX_FILE='x'; git add -A; $env:GIT_INDEX_FILE=$null; git add -A", 'PowerShell', MAIN)).toContain('add')
  expect(check("$env:GIT_INDEX_FILE = 'x'; git add -A; git diff --cached", 'PowerShell', MAIN)).toBeNull()
})

test('the amend refusal names the real reason, and an all-paths pathspec does not count as paths', () => {
  expect(check('git commit --amend', 'Bash', MAIN)).toContain("staged files stay out")
  expect(check('git commit --amend', 'Bash', MAIN)).toContain('check HEAD is still your commit')
  expect(check('git commit --amend', 'Bash', MAIN)).not.toContain('a peer made')
  expect(['git commit --amend --no-edit -- .', 'git commit --amend --only -F - -- .', 'git commit --amend --no-edit -- ./', 'git commit --amend -- :/', 'git commit --amend -- a.ts .',
    'git commit --amend --no-edit -- *'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(['git commit --amend --no-edit -- src/a.ts', 'git commit --amend --only -F - -- src'].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
})

test('the pipe check ignores heredoc bodies and reads only the git stage of each pipe', () => {
  expect(check(`git commit -F - <<'MSG'
guard: refuse git push | tail
MSG`, 'Bash', MAIN)).toBeNull()
  expect(check(`git commit -F - <<'MSG' | tail -3
msg
MSG`, 'Bash', MAIN)).toContain('git commit')
  expect(['git commit -m x && git diff HEAD~1 -- tools/skills/commit/SKILL.md | head', 'git commit -m x && git log --grep=push | head', 'git push && git log origin/push-fix | head -1',
    'git commit -m x; git status | tail -3', 'git push || git log | head'].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
  expect(['git -C r push | tail', 'git -c core.x=1 commit -m x | head', 'git commit -m x && git push 2>&1 | tail -2'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
})

test('Windows trailing dots and spaces in GIT_INDEX_FILE still name the repo index', () => {
  expect(['GIT_INDEX_FILE=.git/index. git add -A', 'GIT_INDEX_FILE=".git/index " git add -A', 'GIT_INDEX_FILE=".git/index. ." git add -A', "GIT_INDEX_FILE='index.' git add -A",
    'GIT_INDEX_FILE=. git add -A'].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
  expect(check("$env:GIT_INDEX_FILE='.git/index.'; git add -A", 'PowerShell', MAIN)).toContain('add')
  expect(check('GIT_INDEX_FILE=/tmp/i.index git add -A', 'Bash', MAIN)).toBeNull()
})

test('PowerShell: any later segment that names GIT_INDEX_FILE without a scratch value ends the exemption', () => {
  const pre = "$env:GIT_INDEX_FILE='x'; git add -A; "
  expect([pre + 'Remove-Item Env:GIT_INDEX_FILE; git add -A', pre + "Remove-Item -Path 'Env:GIT_INDEX_FILE'; git add -A", pre + "[Environment]::SetEnvironmentVariable('GIT_INDEX_FILE', $null); git add -A",
    pre + "$env:GIT_INDEX_FILE='.git/index'; git add -A", pre + "Set-Item -Path Env:GIT_INDEX_FILE -Value ''; git add -A"].filter((c) => (check(c, 'PowerShell', MAIN) ?? '') === '')).toEqual([])
  expect(check(pre + "$env:GIT_INDEX_FILE='y'; git add -A", 'PowerShell', MAIN)).toBeNull()
})

test('Monitor is a shell: its command is read like Bash', () => {
  expect(TOOLS.test('Monitor')).toBe(true)
  expect(denial('git reset --hard', false, 'Monitor')).toContain('git reset')
  expect(denial('git status', false, 'Monitor')).toBeNull()
})

// Review round 3.
test('a PowerShell here-string commit message is text: an apostrophe in it does not un-pair the pipe scan', () => {
  expect(check("git commit -m @'\nfix: it's why git push | tail hid errors\n'@", 'PowerShell')).toBeNull()
  expect(check("git commit -m @\"\nfix: it's why git push | tail hid errors\n\"@", 'PowerShell')).toBeNull()
  expect(check("git commit -m @'\nfix: it's why\n'@ | tail", 'PowerShell')).toContain('piped into tail')
  expect(check("git push | tail", 'PowerShell')).toContain('piped into tail')
})

test('cmd //c (Git Bash) and cmd /k run their text as a command line', () => {
  expect(['cmd //c git stash', 'cmd //c "git stash"', 'cmd /k git stash', 'cmd //k "git reset --hard"'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['cmd //c git status', 'cmd /k "git log"'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('Windows PowerShell runs a bare first word as the command; -Com and other -Command prefixes too', () => {
  expect(['powershell git stash', 'powershell "git reset --hard"', 'powershell -Com "git stash"', 'pwsh -NoProfile git stash', 'powershell.exe -NoProfile -ExecutionPolicy Bypass git stash',
    'powershell -Comm git clean -fd'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['powershell git status', 'powershell -File x.ps1', 'powershell -NoProfile -Command "git log"', 'powershell "git stash list"'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('adds and commits of the whole tree by pathspec are sweeps: *, :(top), commit ., commit -- ., commit :/', () => {
  expect(['git add *', "git add '*'", 'git add ":(top)"', 'git add ":(top)."', 'git commit -m x .', 'git commit -m x -- .', 'git commit -m x :/', 'git commit . -m x'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['git add src/*', "git add '*.ts'", 'git add a.ts b.ts', 'git commit -m .', 'git commit -m x', 'git commit -m x -- src/a.ts', 'git commit -F msg.txt', 'git commit -m "a b" --author "x <y>"'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(check('git add *', 'Bash', { cwd: 'C:/wtmerge' })).toBeNull()
})

test('husky switched off for one command is a skipped hook, like --no-verify', () => {
  expect(['HUSKY=0 git commit -m x', 'HUSKY_SKIP_HOOKS=1 git commit -m x', 'FOO=1 HUSKY=0 git push', 'git -c core.hooksPath=nohooks commit -m x'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['HUSKY=1 git commit -m x', 'HUSKY_SKIP_HOOKS=0 git commit -m x', 'HUSKY=0 npm test'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('a heredoc scan over 160 KB of openers stays fast and still cuts a real heredoc body', () => {
  const t = Date.now()
  for (const c of ['git stash list ' + 'a<<b '.repeat(32000), 'git stash list\n' + 'x<<y\n'.repeat(32000)]) check(c)
  expect(Date.now() - t).toBeLessThan(4000)
  expect(check("git commit -F - <<'EOF'\ngit stash\nEOF")).toBeNull()
  expect(check('git commit -m "a <<b"\ngit stash')).toContain('stash')
})

test('add -A with a pathspec file is scoped; a bare git init never makes a tree private, only the temp dir does', () => {
  const W = { cwd: 'C:/Users/dev/proj', tmp: ['C:UsersdevAppDataLocalTemp'] }
  expect(['git add -A --pathspec-from-file=$L', 'git add -A -- docs frontend/src server/src shared', 'cd /tmp/scratch && git init && git add -A', 'git init -q /tmp/z && cd /tmp/z && git add -A'].filter((c) => (check(c, 'Bash', W) ?? '') !== '')).toEqual([])
  expect(['git add -A', 'git init -q && git add -A', 'cd $S && git init -q && git add -A', 'cd .. && git init && git add -A', 'cd C:/x/other && git init && git add -A', '(cd x && git init) && git add -A',
    'git -C .. init && cd .. && git add -A', 'cd ..; git init -q; git commit -am wip', 'git add -A -- .', 'git add -A src .'].filter((c) => (check(c, 'Bash', W) ?? '') === '')).toEqual([])
  expect(check('Set-Location ..; git init; git add -A', 'PowerShell', W)).not.toBeNull()
})

test('a pathspec list of excludes only is the whole tree: add -A ":!x", ":(exclude)x", add . ":!x", commit -m x ":^y"', () => {
  expect(["git add -A ':!x'", "git add -A ':(exclude)x'", "git add . ':!x'", "git add ':!x'", "git add ':^x' ':!y'", "git add -A ':(glob,exclude)x'", "git commit -m x ':!y'"].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(["git add -A ':!x' src", "git add src ':!src/a.ts'", "git add ':(top)src'", "git commit -m x src ':!src/a.ts'"].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('an unknown PowerShell option with a value does not hide -Command; plain -Command "git status" passes', () => {
  expect(['pwsh -SettingsFile s.json -Command "git stash"', 'powershell -PSConsoleFile x.psc1 -Command "git reset --hard"'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['pwsh -NoProfile -Command "git status"', 'pwsh -SettingsFile s.json -Command "git status"'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('git add ./*, ":/*", ** and commit -m x ./* are the whole-tree sweep like git add *', () => {
  expect(['git add ./*', "git add ':/*'", "git add '**'", 'git commit -m x ./*'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['git add src/a.ts', 'git add ./src/*'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('HUSKY=0 exported or set in an earlier segment of the line skips the hooks too', () => {
  expect(['export HUSKY=0; git commit -m x', 'export HUSKY=0 && git commit -m x', 'export FOO=1 HUSKY=0; git commit -m x'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['$env:HUSKY=0; git commit -m x', "$env:HUSKY = '0'; git commit -m x"].filter((c) => (check(c, 'PowerShell') ?? '') === '')).toEqual([])
  expect(['$env:FOO=1; git commit -m x -- src/a.ts', 'export HUSKY=1; git commit -m x'].filter((c) => (check(c, 'PowerShell') ?? '') !== '')).toEqual([])
  expect(check('export FOO=1; git commit -m x')).toBeNull()
})

test('a -c after the positional command is git\'s own; an unknown option followed by a word is read both ways', () => {
  expect(['powershell git -c a=b stash', 'pwsh -NoProfile git -c a=b stash', 'pwsh -Foo x -Command "git stash"', 'pwsh -Foo git stash'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['powershell -ExecutionPolicy Bypass -Command "git status"', 'pwsh -NoProfile -Command "git status"', 'powershell git -c a=b status'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('exported HUSKY=0 skips hooks only for hook-running subcommands, also inside bash -c; bare -e is -EncodedCommand', () => {
  expect(['export HUSKY=0; bash -c "git commit -m x"', 'export HUSKY=0 && bash -c "git push"', 'export HUSKY=0; git -C . commit -m x'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['export HUSKY=0 && npm ci && git status', 'export HUSKY=0; git log', 'export HUSKY=0; git diff', 'export HUSKY=0; git show HEAD', 'export HUSKY=0; bash -c "git status"'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(check('powershell -e abc')).toBe(check('powershell -EncodedCommand abc'))
  expect(check('powershell -e abc git status')).toBeNull()
})

test('exported HUSKY=0 also covers revert, worktree, clone and gc', () => {
  expect(['export HUSKY=0; git revert HEAD', 'export HUSKY=0; git worktree add ../x', 'export HUSKY=0; git clone u x', 'export HUSKY=0; git gc'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(check('export HUSKY=0; git log')).toBeNull()
})

// Audit round: -h/--help only prints usage; the person's terminal is guarded too.
test('-h and --help on any git subcommand only print help; the same line without it is still refused', () => {
  for (const c of ['git stash -h', 'git stash --help', 'git reset --hard --help', 'git clean -h', 'git clean -fd -h', 'git checkout --help', 'git -C x stash -h', 'git stash -h 2>&1 | head -20'])
    expect([c, check(c)]).toEqual([c, null])
  for (const c of ['git stash', 'git reset --hard', 'git clean -fd', 'git stash -- -h', 'git commit -a -m "fix -h"', 'git commit -a -m -h', 'git worktree remove x'])
    expect([c, check(c) === null]).toEqual([c, false])
})

test('hook: the terminal tool is read as Bash and as PowerShell', async ($, on) => {
  on('tool.call', () => ({ result: 'ok' }))
  mock.env(on, { CLAUDE_CONFIG_DIR: '/cfg', MAKARASTY_SCREEN: 'off' })
  mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: 'C:/work/app' }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'ENOENT' }))
  const call = (command: string) => $.tool.call({ tool: 'mcp__terminal__run_in_terminal', command })
  expect(await call('git stash')).toEqual({ deny: expect.stringContaining('git-guard') })
  expect(await call('git stash -h')).toEqual({ result: 'ok' })
  expect(await call('git status')).toEqual({ result: 'ok' })
})

// A wrapper that runs the next command line (package launchers, rtk, script) hides git from a guard that only reads the first word.
const WRAPPED = ['rtk git reset --hard', 'rtk.exe git clean -fd', 'rtk proxy git stash', 'npx git reset --hard', 'bunx git stash', 'pnpx git clean -fd', 'pnpm exec git reset --hard',
  'pnpm dlx git stash', 'yarn dlx git reset --hard', 'uv run git reset --hard', 'uvx git stash', 'bun x git stash', 'poetry run git clean -fd', 'pipenv run git stash',
  "script -qc 'git reset --hard' /dev/null", 'script -c "git stash" /dev/null', '/usr/bin/env git stash']
const WRAPPED_OK = ['rtk git status', 'npx prettier --write .', 'pnpm exec tsc', 'uv run pytest', 'bun test', 'bun x vitest', 'script -qc "git status" /dev/null', 'script out.log', 'yarn install']
test('a package launcher, rtk or script in front of git does not hide it; the same wrappers in front of a safe command run', () => {
  expect(WRAPPED.filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(WRAPPED_OK.filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// The shell joins these pieces into one word before it runs it.
const PIECED = ["g''it reset --hard", 'g""it stash', "g'i't stash", 'g\\it reset --hard', 'git${IFS}reset${IFS}--hard', 'git$IFS$9stash', 'git${IFS%?}clean${IFS%?}-fd', "rtk g''it stash"]
test('a command word joined from quotes, backslashes or $IFS is read as the word it makes; a word that only looks similar is not git', () => {
  expect(PIECED.filter((c) => (denial(c, false) ?? '') === '')).toEqual([])
  expect(["g''it status", 'g\\it log', 'git${IFS}status', 'echo g\\it stash', 'git commit -m "g\\it stash"', 'gitx stash', 'echo $IFS'].filter((c) => (denial(c, false) ?? '') !== '')).toEqual([])
})

test('checkout -bf names the branch f, and git rm --dry-run deletes nothing; a real force still refused', () => {
  expect(['git checkout -bf feature', 'git checkout -Bf feature', 'git switch -cf feature', 'git rm --force --dry-run file', 'git rm -n -f file', 'git rm -fn file'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['git checkout -fb feature', 'git checkout -f -b feature', 'git switch -fc feature', 'git rm -f file', 'git rm --force file'].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

// Red-team round 1: a package tool's script name ends the wrapper walk; the guard's own marks in the line; ${IFS_DIR} is not IFS.
test('a package tool runs the command after its subcommand and options; a path that ends in /git later on the line is an argument', () => {
  expect(['pnpm vitest run tools/hooks/git -t stash', 'npx jest tools/git', 'uv run pytest tests/git stash', 'rtk grep stash tools/hooks/git', 'yarn test src/git stash', 'pnpm exec tsc tools/git'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(['pnpm exec git stash', 'npx -y git stash', 'uv run --with x git stash', 'rtk proxy git stash', 'pnpm -C . exec git reset --hard', 'bun x git stash', 'sudo -u bob git stash'].filter((c) => (check(c) ?? '') === '')).toEqual([])
})

test('control characters 1 to 5 in the line do not break the lexer open; they are read as blanks', () => {
  expect(['\u00019\u0001; git stash', 'echo \u0001; git reset --hard', 'git\u0002 stash'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['echo \u0001 hi', 'git\u00010\u0001 status'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('${IFS_DIR} is another variable, not the separator', () => {
  expect(denial('git${IFS_DIR}stash', false)).toBeNull()
  expect(denial('git${IFS}stash', false)).not.toBeNull()
  expect(denial('git${IFS%?}stash', false)).not.toBeNull()
})

// Final red-team round: the depth cap refuses instead of reading nothing; a commit-message heredoc inside "$( )" is text; more wrappers.
test('past the nesting cap a line that still names git is refused; the same depth without git runs', () => {
  expect(['eval eval eval eval eval git stash', ': $(: $(: $(: $(: $(git stash)))))']
    .filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['eval eval eval eval eval echo hi', ': $(: $(: $(: $(: $(date)))))', 'eval eval eval eval eval eval ls'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

test('a heredoc inside a $( ) in a double-quoted commit message is the message text, whatever it quotes; one fed to a shell is code', () => {
  expect(["git commit -m \"$(cat <<'EOF'\nfix: stop using git stash and pkill node\nEOF\n)\"", "git commit -F - <<'EOF'\nundo git reset --hard\nEOF"].filter((c) => (check(c, 'Bash', MAIN) ?? '') !== '')).toEqual([])
  expect(["echo \"$(bash <<'EOF'\ngit stash\nEOF\n)\"", "git commit -m \"$(cat <<'EOF'\nx\nEOF\n)\" && git stash"].filter((c) => (check(c, 'Bash', MAIN) ?? '') === '')).toEqual([])
})

test('winpty, cross-env, dotenv --, call and npm exec run the command after them', () => {
  expect(['winpty git stash', 'cross-env FOO=1 git stash', 'dotenv -e .env -- git reset --hard', 'call git stash', 'npm exec -- git stash', 'npm x git clean -fd', 'npm exec git stash'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['winpty bash', 'cross-env FOO=1 node app.js', 'dotenv -- node app.js', 'call build.bat', 'npm run build -- git', 'npm exec -- tsc', 'npm test git stash'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// 2026-12-01: autostash set in the config by any scope; the config is shared by every worktree, so only a temp clone is exempt.
test('git config rebase.autoStash / merge.autoStash true is refused like --autostash, a falsy value and pull.rebase are not', () => {
  expect(['git config rebase.autoStash true', 'git config --global rebase.autostash true', 'git config merge.autoStash 1', 'git config --local Merge.AutoStash yes',
    'git config --system rebase.autoStash true', 'git config set rebase.autoStash true', 'git config --global --add rebase.autostash true'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['git config rebase.autoStash false', 'git config --global merge.autostash off', 'git config rebase.autostash 0', 'git config pull.rebase true', 'git config --global pull.rebase false',
    'git config --get rebase.autostash', 'git config --unset rebase.autostash', 'git config rebase.autostash'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(check('cd /x/.claude/worktrees/w && git config rebase.autoStash true')).toContain('autoStash')
  expect(check('cd /tmp/clone && git config rebase.autoStash true')).toBeNull()
})

test('a heredoc fed to a shell by path, .exe or a quoted path is code (2026-12-01)', () => {
  expect(["/bin/bash <<'EOF'\ngit stash\nEOF", '/usr/bin/sh <<EOF\ngit stash\nEOF', 'bash.exe <<EOF\ngit stash\nEOF', "\"C:\\Program Files\\Git\\bin\\bash.exe\" <<'EOF'\ngit stash\nEOF",
    "cat <<'EOF' | \"C:\\Program Files\\Git\\bin\\bash.exe\"\ngit stash\nEOF"].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(["\"C:\\Program Files\\Git\\bin\\bash.exe\" x.sh <<'EOF'\ngit stash\nEOF"].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})

// Reviewed 2026-12-01.
test('the autostash config is refused in every tree when it is written outside the repo (--global, --system, --file)', () => {
  expect(['cd /tmp/clone && git config --global rebase.autostash true', 'git -C /tmp/clone config --system merge.autostash true', 'cd /tmp/clone && git config --file ~/.gitconfig rebase.autostash true',
    'git -C /tmp/clone config -f ~/.gitconfig rebase.autostash true', 'cd /tmp/clone && git config --glob rebase.autostash true'].filter((c) => (check(c) ?? '') === '')).toEqual([])
  expect(['cd /tmp/clone && git config --global rebase.autostash false', 'cd /tmp/clone && git config --global pull.rebase true'].filter((c) => (check(c) ?? '') !== '')).toEqual([])
})
test('a quote before a heredoc makes it code only around the whole command word', () => {
  const body = (b: string): string[] => [`gh issue create --body-file - --title "Guard misses /bin/bash" <<'EOF'\n${b}\nEOF`, `grep -c 'sh' <<EOF\n${b}\nEOF`]
  expect(body('git stash').filter((c) => (check(c) ?? '') !== '')).toEqual([])
  expect(["bash <<< $'git stash'"].filter((c) => (check(c) ?? '') === '')).toEqual([])
})
