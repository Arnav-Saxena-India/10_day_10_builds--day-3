// one place that talks to GitHub, used by every tool
async function github(path: string):Promise<any> {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO}${path}`, {
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function getIssue(number: number) {
  const issue = await github(`/issues/${number}`);
  return `${issue.title}\n\n${issue.body}`;
}


export async function listFiles() {
  const data = await github("/git/trees/HEAD?recursive=1");
  return data.tree
    .filter((item: any) => item.type ==="blob")
    .map((item: any) =>item.path)
    .join("\n");
}
console.log(await listFiles());

export async function readFile(path: string) {
  const file = await github(`/contents/${path}`);
  return Buffer.from(file.content, "base64").toString("utf8");
}
