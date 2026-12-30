/**
 * Commit and branch conventions.
 * Usage (CI): PR_TITLE=... BRANCH=... node scripts/conventions.js
 */
const TITLE = /^(feat|fix|perf|refactor|docs|test|chore|ci|build|style)(\([^()]+\))?(!)?: \S/;
// claude/ is allowed because Claude's cloud sessions can only push there.
const BRANCH = /^((feature|fix|hotfix|refactor|chore|docs|perf|test|ci|build|style)\/[a-z0-9]+(-[a-z0-9]+)*|claude\/[a-z0-9-]+)$/;

/** Highest increment the commit messages ask for: "major", "minor", "patch" or null. */
function releasePart(messages) {
  const parts = messages.map((message) => {
    const match = TITLE.exec(message.trim());
    if (!match) return null;
    if (match[3] || /^BREAKING[ -]CHANGE: /m.test(message)) return 'major';
    return { feat: 'minor', fix: 'patch', perf: 'patch' }[match[1]] || null;
  });
  return ['major', 'minor', 'patch'].find((part) => parts.includes(part)) || null;
}

/** Problems with a pull request's title and branch name. */
function checkPullRequest(title, branch) {
  const problems = [];
  if (!TITLE.test(title)) problems.push(`PR title must look like "fix(scope): description", got "${title}"`);
  if (!BRANCH.test(branch)) problems.push(`Branch name must look like "fix/short-description", got "${branch}"`);
  return problems;
}

if (require.main === module) {
  const problems = checkPullRequest(process.env.PR_TITLE || '', process.env.BRANCH || '');
  problems.forEach((problem) => console.log(`::error::[UTC] ${problem.replace(/\s+/g, ' ')}`));
  process.exit(problems.length ? 1 : 0);
}

module.exports = { releasePart, checkPullRequest };
