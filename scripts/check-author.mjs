#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const expectedIdentity = {
  name: "zulinliu",
  email: "20635344+zulinliu@users.noreply.github.com",
  url: "https://github.com/zulinliu",
};
const expectedString = "zulinliu <20635344+zulinliu@users.noreply.github.com>";

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const author = packageJson.author;
if (
  author?.name !== expectedIdentity.name ||
  author?.email !== expectedIdentity.email ||
  author?.url !== expectedIdentity.url ||
  Array.isArray(packageJson.contributors) ||
  Array.isArray(packageJson.maintainers)
) {
  fail(`package.json must declare ${expectedString} as the sole project author.`);
}

if (git("rev-parse", "--is-inside-work-tree") !== "true") {
  fail("Author checks require a Git repository.");
}

const commitRecords = git(
  "log",
  "--all",
  "--format=%H%x09%an%x09%ae%x09%cn%x09%ce%x09%B%x1e",
).split("\x1e");
for (const record of commitRecords) {
  const line = record.replace(/^\s*\n/, "").trimEnd();
  if (!line) continue;
  const [hash, authorName, authorEmail, committerName, committerEmail, message] = line.split("\t");
  if (authorEmail !== expectedIdentity.email || committerEmail !== expectedIdentity.email) {
    fail(
      `${hash} has author ${authorName} <${authorEmail}> or committer ` +
        `${committerName} <${committerEmail}>; only ${expectedString} is allowed.`,
    );
  }
  if (authorName !== expectedIdentity.name || committerName !== expectedIdentity.name) {
    fail(`${hash} has an author or committer name that is not ${expectedIdentity.name}.`);
  }
  const trailers = message.match(/^\s*(co-authored-by|authored-by)\s*:/gim) ?? [];
  if (trailers.length > 0) {
    fail(`${hash} contains a shared-author trailer; only ${expectedString} may be listed as the author.`);
  }
}

const tags = git("tag", "--list").split("\n").filter(Boolean);
for (const tag of tags) {
  const type = git("cat-file", "-t", tag);
  if (type !== "tag") continue;
  const tagObject = git("cat-file", "tag", tag);
  const tagger = tagObject.match(/^tagger (.*) <([^>]*)>/m);
  if (!tagger || tagger[2] !== expectedIdentity.email || tagger[1] !== expectedIdentity.name) {
    fail(`Tag ${tag} has a tagger other than ${expectedString}.`);
  }
}

console.log(`Git history, tags, and package metadata use only ${expectedString}.`);
