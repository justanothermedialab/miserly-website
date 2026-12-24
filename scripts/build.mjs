// Builds the whole site into _site/: the landing page at /, the guide at /docs.
//
//   node scripts/build.mjs <path to a checkout of justanothermedialab/miserly>
//
// The guide's pages come from that checkout (docs/user-guide/pages/), so the site always shows the
// guide as it is in the app's repo. The Pages workflow checks the app's repo out and runs this;
// locally, point it at your own clone.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Search engines: false keeps every page out of search results (a noindex tag on each page, no
// sitemap in robots.txt) while the site is live before the release. Set to true on release day.
const INDEXABLE = true;

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const app = process.argv[2] ?? process.env.MISERLY_DIR;
if (!app) throw new Error('Give the path to a checkout of the miserly repo.');
const pagesSrc = path.resolve(app, 'docs/user-guide/pages');
if (!fs.existsSync(path.join(pagesSrc, 'index.md'))) throw new Error(`No guide pages at ${pagesSrc}`);

const docs = path.join(root, 'docs');
const out = path.join(root, '_site');
const fresh = (d) => { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); };

// 1. The guide's pages and the landing's font and favicon, into the docs project.
fresh(path.join(docs, 'pages'));
fs.cpSync(pagesSrc, path.join(docs, 'pages'), { recursive: true });
// The front page's tab: "Miserly Guide" alone, not "<its heading> | Miserly Guide".
const front = path.join(docs, 'pages/index.md');
fs.writeFileSync(front, fs.readFileSync(front, 'utf8').replace(/^---\r?\n/, '---\nhead:\n  - tag: title\n    content: Miserly Guide\n'));
// The Actual page's tab says "Actual Budget", the words people search for ("Actual" alone matches
// nothing); its heading and sidebar label stay "Coming from Actual".
const actual = path.join(docs, 'pages/switching-from-actual.md');
if (fs.existsSync(actual)) fs.writeFileSync(actual, fs.readFileSync(actual, 'utf8').replace(/^---\r?\n/, '---\nhead:\n  - tag: title\n    content: Switching from Actual Budget | Miserly Guide\n'));
// Each page's own description for search results (else every page carries the guide's one line).
// A page with a `description:` of its own keeps it; a page not listed here gets the guide's line.
const descriptions = {
	'quick-start': 'From opening Miserly to your first transaction on Windows: set it up, add an account and type what you spent.',
	install: 'Install Miserly on Windows from the Microsoft Store or as a portable zip, or run it on a home server with Docker.',
	phone: 'Open Miserly on your phone from a Docker install: what you need, adding it to the Home screen, and adding or changing transactions there.',
	'switching-from-actual': 'Bring your accounts and their whole history across from Actual Budget. See everything before it is saved, and undo the import if you change your mind.',
	accounts: 'Add, edit and close accounts in Miserly: savings, credit cards, fixed deposits, mutual funds, PPF, EPF, NPS, property and loans.',
	transactions: 'Add, edit and find transactions in Miserly, move money between your accounts, and sort out what is waiting in To categorize.',
	investments: 'Track mutual funds, stocks, gold, deposits, PPF, EPF and NPS in Miserly: what you have put in and what it is worth now.',
	'dashboard-and-reports': "Miserly's dashboard and reports: your net worth and how it changed, where your money went, and what came in against what went out.",
	'people-and-sharing': 'Run one copy of Miserly for a household: a login for each person, accounts private until shared, and joint accounts both holders see.',
	settings: "Miserly's settings: lakhs and crores or millions, the theme and accent, other currencies, importing from Actual, your data file and zoom.",
	'your-data': 'Where Miserly keeps your data on Windows and on Docker, how to back it up, move it to another computer and get it out.',
	'preview-notes': "What isn't in this preview of Miserly yet, the known issues, and how to report a problem or suggest an idea.",
};
for (const [slug, text] of Object.entries(descriptions)) {
	const f = path.join(docs, 'pages', `${slug}.md`);
	if (!fs.existsSync(f)) continue;
	const md = fs.readFileSync(f, 'utf8');
	if (/^description:/m.test(/^---\r?\n([\s\S]*?)\r?\n---/.exec(md)?.[1] ?? '')) continue;
	fs.writeFileSync(f, md.replace(/^---\r?\n/, `---\ndescription: ${JSON.stringify(text)}\n`));
}
// The privacy policy, from the app's PRIVACY.md (the address the Microsoft Store listing gives),
// at /docs/privacy/, outside the guide's sidebar.
const privacy = fs.readFileSync(path.resolve(app, 'PRIVACY.md'), 'utf8').replace(/^# .*\r?\n/, '');
fs.writeFileSync(path.join(docs, 'pages/privacy.md'), `---\ntitle: Privacy\neditUrl: false\n---\n${privacy}`);
fresh(path.join(docs, 'public'));
fs.cpSync(path.join(root, 'site/fonts'), path.join(docs, 'public/fonts'), { recursive: true });
fs.copyFileSync(path.join(root, 'site/favicon.svg'), path.join(docs, 'public/favicon.svg'));

// 2. Build the guide.
const run = spawnSync(process.execPath, [path.join(docs, 'node_modules/astro/bin/astro.mjs'), 'build'], { cwd: docs, stdio: 'inherit' });
if (run.status !== 0) process.exit(run.status ?? 1);

// 3. Put the landing at / and the guide at /docs. GitHub Pages serves only the root 404.html.
fresh(out);
fs.cpSync(path.join(root, 'site'), out, { recursive: true });
fs.cpSync(path.join(docs, 'dist'), path.join(out, 'docs'), { recursive: true });
fs.rmSync(path.join(out, 'docs/404.html'), { force: true });

// 4. The landing links into the guide: fail the build if a page or the Docker anchor it needs is gone.
const need = { 'docs/index.html': null, 'docs/install/index.html': 'docker', 'docs/phone/index.html': null, 'docs/people-and-sharing/index.html': null,
	'docs/your-data/index.html': 'backups', 'docs/switching-from-actual/index.html': null, 'docs/privacy/index.html': null };
for (const [file, anchor] of Object.entries(need)) {
	const f = path.join(out, file);
	if (!fs.existsSync(f)) throw new Error(`The landing links to /${path.dirname(file)}/, which the guide no longer has.`);
	if (anchor && !fs.readFileSync(f, 'utf8').includes(`id="${anchor}"`)) throw new Error(`/${path.dirname(file)}/ has no #${anchor}.`);
}

// 5. sitemap.xml: the landing and every page of the guide. No <lastmod>: the site is rebuilt every day, so a build
// date called every page changed daily, and search engines ignore dates that aren't true.
const slugs = fs.readdirSync(pagesSrc).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')).sort();
const urls = ['/', ...slugs.map((s) => (s === 'index' ? '/docs/' : `/docs/${s}/`)), '/docs/privacy/'];
fs.writeFileSync(path.join(out, 'sitemap.xml'),
	'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
	urls.map((u) => `\t<url><loc>https://miserly.jamlab.in${u}</loc></url>`).join('\n') +
	'\n</urlset>\n');

// 6. Before the release: a noindex tag in every page, and robots.txt without the sitemap. Crawling
// stays allowed, since a search engine must read a page to see its noindex.
if (!INDEXABLE) {
	const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.html') ? [path.join(d, e.name)] : []);
	for (const f of walk(out)) {
		const html = fs.readFileSync(f, 'utf8');
		if (!/<meta name="robots"/.test(html)) fs.writeFileSync(f, html.replace(/<head>/i, '<head><meta name="robots" content="noindex, nofollow">'));
	}
	fs.writeFileSync(path.join(out, 'robots.txt'), 'User-agent: *\nAllow: /\n');
}

console.log(`_site/ built: the landing, ${slugs.length} guide pages and the privacy page${INDEXABLE ? '' : '; kept out of search (noindex)'}.`);
