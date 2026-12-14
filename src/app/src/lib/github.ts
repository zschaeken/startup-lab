// Kaart "GitHub": leest wat hub-core/src/github.rs ophaalt ({"repo", "commits", "pulls"}).

export type RepoInfo = {
  /** "eigenaar/naam". */
  name: string;
  url: string;
  /** Open issues zonder de pull requests, of alles samen als het tellen niet lukte. */
  issues: number;
  pulls: number | null;
  stars: number;
  commit: { message: string; date: string; author: string } | null;
};

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

export function parseRepo(json: string): RepoInfo | null {
  try {
    const { repo, commits, pulls } = JSON.parse(json);
    if (typeof repo?.full_name !== "string") return null;
    const pullCount = typeof pulls?.total_count === "number" ? pulls.total_count : null;
    // GitHub telt pull requests mee in open_issues_count.
    const issues = count(repo.open_issues_count) - (pullCount ?? 0);
    const last = Array.isArray(commits) ? commits[0]?.commit : null;
    const message = typeof last?.message === "string" ? last.message.split("\n")[0].trim() : "";
    return {
      name: repo.full_name,
      url: typeof repo.html_url === "string" && repo.html_url.startsWith("https://github.com/") ? repo.html_url : "",
      issues: Math.max(0, issues),
      pulls: pullCount,
      stars: count(repo.stargazers_count),
      commit: message ? { message, date: String(last.author?.date ?? last.committer?.date ?? ""), author: String(last.author?.name ?? "") } : null,
    };
  } catch {
    return null;
  }
}
