import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const DATA_DIR = path.join(ROOT, 'profile', 'data');
const OUT_PATH = path.join(DATA_DIR, 'github.json');

const QUERY = `
query($login: String!) {
  user(login: $login) {
    login
    followers {
      totalCount
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            weekday
            color
          }
        }
      }
    }
    repositories(
      first: 100
      ownerAffiliations: OWNER
      privacy: PUBLIC
      isFork: false
      orderBy: { field: STARGAZERS, direction: DESC }
    ) {
      totalCount
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

const REPOS_PAGE_QUERY = `
query($login: String!, $cursor: String!) {
  user(login: $login) {
    repositories(
      first: 100
      after: $cursor
      ownerAffiliations: OWNER
      privacy: PUBLIC
      isFork: false
      orderBy: { field: STARGAZERS, direction: DESC }
    ) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

function computeStreaks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let longest = { count: 0, start: null, end: null };
  let runCount = 0;
  let runStart = null;
  let prevTime = null;

  for (const day of sorted) {
    const t = Date.parse(`${day.date}T00:00:00Z`);
    const isConsecutive = prevTime !== null && Math.round((t - prevTime) / 86400000) === 1;
    if (day.count > 0) {
      if (isConsecutive && runCount > 0) {
        runCount += 1;
      } else {
        runCount = 1;
        runStart = day.date;
      }
      if (runCount > longest.count) {
        longest = { count: runCount, start: runStart, end: day.date };
      }
    } else {
      runCount = 0;
      runStart = null;
    }
    prevTime = t;
  }

  // Current streak: allow today to have 0 contributions if yesterday has > 0
  let current = { count: 0, start: null, end: null };
  if (sorted.length > 0) {
    let idx = sorted.length - 1;
    if (sorted[idx].count === 0 && idx > 0 && sorted[idx - 1].count > 0) {
      idx -= 1;
    }
    if (sorted[idx].count > 0) {
      const end = sorted[idx].date;
      let start = end;
      let count = 1;
      let cursorTime = Date.parse(`${end}T00:00:00Z`);
      for (let i = idx - 1; i >= 0; i--) {
        const t = Date.parse(`${sorted[i].date}T00:00:00Z`);
        if (sorted[i].count > 0 && Math.round((cursorTime - t) / 86400000) === 1) {
          count += 1;
          start = sorted[i].date;
          cursorTime = t;
        } else {
          break;
        }
      }
      current = { count, start, end };
    }
  }

  return { currentStreak: current, longestStreak: longest };
}

async function graphql(token, query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'duyanhzz-profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${res.statusText}`);
  }

  const json = await res.json();
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    const msg = json.errors.map((e) => e.message).join('; ');
    throw new Error(`GitHub GraphQL error: ${msg}`);
  }
  return json.data;
}

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('GITHUB_TOKEN is not set. Skipping GitHub API fetch; renderer will use existing data or clearly labeled sample data.');
    return;
  }

  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const login = config.username;
  if (!login) {
    throw new Error('Missing "username" in profile/config.json');
  }

  const data = await graphql(token, QUERY, { login });
  const user = data?.user;
  if (!user) {
    throw new Error(`GitHub user "${login}" not found.`);
  }

  const repoNodes = [...(user.repositories?.nodes ?? [])];
  let pageInfo = user.repositories?.pageInfo;
  while (pageInfo?.hasNextPage && pageInfo.endCursor) {
    const pageData = await graphql(token, REPOS_PAGE_QUERY, {
      login,
      cursor: pageInfo.endCursor,
    });
    const nextRepos = pageData?.user?.repositories;
    if (!nextRepos) break;
    repoNodes.push(...(nextRepos.nodes ?? []));
    pageInfo = nextRepos.pageInfo;
  }

  let totalStars = 0;
  const langTotals = new Map();
  for (const repo of repoNodes) {
    totalStars += repo?.stargazerCount ?? 0;
    for (const edge of repo?.languages?.edges ?? []) {
      const name = edge?.node?.name;
      const size = edge?.size ?? 0;
      if (!name || size <= 0) continue;
      const prev = langTotals.get(name) ?? { name, bytes: 0, color: edge.node.color || '#E1141A' };
      prev.bytes += size;
      if (!prev.color && edge.node.color) prev.color = edge.node.color;
      langTotals.set(name, prev);
    }
  }

  const totalBytes = [...langTotals.values()].reduce((sum, l) => sum + l.bytes, 0);
  const languages = [...langTotals.values()]
    .sort((a, b) => b.bytes - a.bytes)
    .map((l) => ({
      name: l.name,
      bytes: l.bytes,
      percent: totalBytes > 0 ? Number(((l.bytes / totalBytes) * 100).toFixed(2)) : 0,
      color: l.color,
    }));

  const cc = user.contributionsCollection;
  const calendar = [];
  for (const week of cc?.contributionCalendar?.weeks ?? []) {
    for (const day of week?.contributionDays ?? []) {
      calendar.push({
        date: day.date,
        count: day.contributionCount ?? 0,
        weekday: day.weekday ?? 0,
      });
    }
  }

  const { currentStreak, longestStreak } = computeStreaks(calendar);

  const payload = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    stats: {
      commits: cc?.totalCommitContributions ?? 0,
      prs: cc?.totalPullRequestContributions ?? 0,
      issues: cc?.totalIssueContributions ?? 0,
      stars: totalStars,
      repos: user.repositories?.totalCount ?? repoNodes.length,
      followers: user.followers?.totalCount ?? 0,
    },
    totalContributions: cc?.contributionCalendar?.totalContributions ?? 0,
    currentStreak,
    longestStreak,
    languages,
    calendar,
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(OUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(
    `Fetched GitHub data for ${user.login}: ${payload.stats.repos} repos, ${payload.stats.stars} stars, ${payload.totalContributions} contributions, ${languages.length} languages -> profile/data/github.json`,
  );
}

main().catch((err) => {
  console.error(`fetch.mjs failed: ${err.message}`);
  process.exit(1);
});
