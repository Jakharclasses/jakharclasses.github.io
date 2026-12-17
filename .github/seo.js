#!/usr/bin/env node
/*
  Jakhar Academy — SEO पेज जनरेटर
  ------------------------------------------------------------
  चलाने का तरीका (index.html और questions JSON इसी फ़ोल्डर में रखकर):
      node seo.js index.html --fetch --out=.        (Supabase से सीधे प्रश्न लेकर)
      node seo.js index.html jakhar_questions.json  (या JSON फ़ाइल से)
  वैकल्पिक:
      --fetch                                  (प्रश्न Supabase से खींचो; पता/चाबी index.html से)
      --base=https://jakharclasses.github.io   (साइट का पता)
      --out=site                               (आउटपुट फ़ोल्डर)
      --per=40                                 (एक पेज पर कितने प्रश्न)
      --min=5                                  (इससे कम प्रश्न वाला पेज noindex + sitemap से बाहर)

  यह स्क्रिप्ट index.html से खुद ये चीज़ें निकालती है, इसलिए डिज़ाइन हमेशा ऐप जैसा रहता है:
   1) सारा <style> (CSS)            -> p/assets/app.css
   2) SUBJECTS (विषय/चैप्टर की सूची)
   3) fmtQ वगैरह (प्रश्न/टेबल दिखाने वाला वही कोड)
  ऐप का JavaScript / लॉगिन इन पेजों पर नहीं चलता।
*/
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");

const args = process.argv.slice(2);
const pos = args.filter(a => !a.startsWith("--"));
const opt = Object.fromEntries(args.filter(a => a.startsWith("--")).map(a => { const [k, v] = a.slice(2).split("="); return [k, v === undefined ? true : v]; }));
const HTML_FILE = pos[0] || "index.html", JSON_FILE = pos[1] || "questions.json";
const BASE = String(opt.base || "https://jakharclasses.github.io").replace(/\/+$/, "");
const OUT = opt.out || "site";
const PER = +opt.per || 40, MIN = +opt.min || 5;
const SITE = "Jakhar Academy";

const src = fs.readFileSync(HTML_FILE, "utf8");

async function getData() {
  if (!opt.fetch) return JSON.parse(fs.readFileSync(JSON_FILE, "utf8"));
  const m = src.match(/SM_BASE\s*=\s*"(https:\/\/[^"]+)"\s*,\s*SM_KEY\s*=\s*"([^"]+)"/);
  const SB = process.env.SUPABASE_URL || (m && m[1]), KEY = process.env.SUPABASE_KEY || (m && m[2]);
  if (!SB || !KEY) throw new Error("index.html में SM_BASE / SM_KEY नहीं मिला");
  const MIN_ROWS = +process.env.MIN_ROWS || 1000, STEP = 1000;
  const FIELDS = "id,subject,chapter,question,options,answer,explanation,exams,is_active,q_type,difficulty";
  const H = { apikey: KEY, Authorization: "Bearer " + KEY, "Range-Unit": "items" };
  const all = [];
  for (let from = 0; ; from += STEP) {
    let r, tries = 0;
    for (;;) {
      try {
        r = await fetch(`${SB}/rest/v1/questions?select=${FIELDS}&is_active=eq.true&order=id.asc`, { headers: { ...H, Range: `${from}-${from + STEP - 1}` } });
        if (r.ok || r.status === 206) break;
        throw new Error("HTTP " + r.status);
      } catch (e) { if (++tries >= 4) throw new Error("Supabase fetch फेल: " + e.message); await new Promise(t => setTimeout(t, 1500 * tries)); }
    }
    const d = await r.json();
    if (!Array.isArray(d)) throw new Error("Supabase का अजीब जवाब: " + JSON.stringify(d).slice(0, 200));
    all.push(...d);
    if (d.length < STEP) break;
  }
  if (all.length < MIN_ROWS) throw new Error(`सिर्फ़ ${all.length} प्रश्न आए (न्यूनतम ${MIN_ROWS}) — पुराने पेज सुरक्षित छोड़े गए`);
  console.log("प्रश्न खींचे:", all.length);
  return all;
}
getData().then(DATA => {


/* ---------- 1) CSS: ऐप के सारे <style> ब्लॉक ---------- */
const bodyAt = src.indexOf("<body");
const css = [...src.slice(0, bodyAt).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
if (css.length < 1000) throw new Error("index.html में CSS नहीं मिला");

/* ---------- 2) SUBJECTS ---------- */
const sIdx = src.indexOf("const SUBJECTS=");
const sEnd = src.indexOf("\n];", sIdx);
if (sIdx < 0 || sEnd < 0) throw new Error("SUBJECTS नहीं मिला");
const SUBJECTS = vm.runInNewContext(src.slice(sIdx, sEnd + 3).replace("const SUBJECTS=", "(") .replace(/;?\s*$/, ")"));

/* ---------- 3) fmtQ आदि: ऐप का वही कोड ---------- */
const fA = src.indexOf("function pipeToTable");
const fB = src.indexOf("const colorFor=");
const fC = src.indexOf("\n", fB);
if (fA < 0 || fB < 0) throw new Error("fmtQ कोड नहीं मिला");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src.slice(fA, fC) + "\nthis.fmtQ=fmtQ;this.colorFor=colorFor;", ctx);
const fmtQ = ctx.fmtQ, colorFor = ctx.colorFor;

/* ---------- हेल्पर ---------- */
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plain = h => String(h || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const safe = h => String(h == null ? "" : h).replace(/<\/?(script|iframe|object|embed)[^>]*>/gi, "").replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "");
const clip = (s, n) => s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…";

/* देवनागरी -> लैटिन (सिर्फ़ URL के लिए) */
const IV = { "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e" };
const MT = { "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e" };
const CN = { "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n", "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n", "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh", "ष": "sh", "स": "s", "ह": "h" };
function translit(s) {
  s = String(s).normalize("NFC").replace(/ज्ञ/g, "gy").replace(/क्ष/g, "ksh").replace(/\u093c/g, "");
  let o = "";
  const ch = [...s];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i], n = ch[i + 1];
    if (CN[c]) {
      o += CN[c];
      if (n === "्") { i++; continue; }
      if (MT[n]) { o += MT[n]; i++; continue; }
      const wordEnd = !n || !/[\u0900-\u097F]/.test(n);
      if (!wordEnd) o += "a";
    } else if (IV[c]) o += IV[c];
    else if (c === "ं" || c === "ँ") o += "n";
    else if (c === "ः") o += "h";
    else if (/[A-Za-z0-9]/.test(c)) o += c.toLowerCase();
    else o += " ";
  }
  return o;
}
const slugify = s => translit(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "page";

const SUBJ_SLUG = {
  "राजस्थान का इतिहास": "rajasthan-history", "राजस्थान का भूगोल": "rajasthan-geography",
  "राजस्थान की कला एवं संस्कृति": "rajasthan-art-culture", "सामान्य विज्ञान": "general-science",
  "राजस्थान की राजव्यवस्था एवं प्रशासन": "rajasthan-polity-administration",
  "राजस्थान का बजट एवं आर्थिक समीक्षा": "rajasthan-budget-economic-review",
  "राजस्थान की समसामयिक घटनाएँ": "rajasthan-current-affairs", "भारत का इतिहास": "india-history",
  "भारत का भूगोल": "india-geography", "भारत की राजव्यवस्था एवं संविधान": "india-polity-constitution",
  "भारत और विश्व के समसामयिक घटनाक्रम": "india-world-current-affairs", "विश्व का इतिहास": "world-history",
  "विश्व का भूगोल": "world-geography", "हिंदी": "hindi", "इंग्लिश": "english", "गणित": "maths",
  "रीजनिंग": "reasoning", "कंप्यूटर": "computer"
};
const SUBJ_EN = {
  "rajasthan-history": "Rajasthan History", "rajasthan-geography": "Rajasthan Geography",
  "rajasthan-art-culture": "Rajasthan Art & Culture", "general-science": "General Science",
  "rajasthan-polity-administration": "Rajasthan Polity & Administration",
  "rajasthan-budget-economic-review": "Rajasthan Budget & Economic Review",
  "rajasthan-current-affairs": "Rajasthan Current Affairs", "india-history": "India History",
  "india-geography": "India Geography", "india-polity-constitution": "Indian Polity & Constitution",
  "india-world-current-affairs": "India & World Current Affairs", "world-history": "World History",
  "world-geography": "World Geography", "hindi": "Hindi", "english": "English", "maths": "Maths",
  "reasoning": "Reasoning", "computer": "Computer"
};

/* ---------- डेटा को ऐप की तरह छानना ----------
   (ऐप सिर्फ़ SUBJECTS में लिखे चैप्टर और is_active प्रश्न दिखाता है; "CET Mock Only" छिपा रहता है) */
const okKey = new Set();
SUBJECTS.forEach(s => s.chapters.forEach(c => okKey.add(s.name + "\u0001" + c)));
const isMockOnly = q => Array.isArray(q.exams) && q.exams.indexOf("CET Mock Only") >= 0;
const seenQ = new Set();
const bucket = new Map();
let skipped = { inactive: 0, unmatched: 0, mock: 0, dup: 0 };
DATA.forEach(q => {
  if (q.is_active === false) { skipped.inactive++; return; }
  if (!okKey.has(q.subject + "\u0001" + q.chapter)) { skipped.unmatched++; return; }
  if (isMockOnly(q)) { skipped.mock++; return; }
  const dk = q.subject + "\u0001" + q.chapter + "\u0001" + String(q.question).trim();
  if (seenQ.has(dk)) { skipped.dup++; return; }
  seenQ.add(dk);
  const k = q.subject + "\u0001" + q.chapter;
  if (!bucket.has(k)) bucket.set(k, []);
  bucket.get(k).push(q);
});

/* ---------- संरचना ---------- */
const subjects = [];
const usedSubj = new Set();
SUBJECTS.forEach(s => {
  const slug = SUBJ_SLUG[s.name] || slugify(s.name);
  if (usedSubj.has(slug)) throw new Error("duplicate subject slug " + slug);
  usedSubj.add(slug);
  const used = new Set();
  const chapters = [];
  s.chapters.forEach((cn, i) => {
    const qs = bucket.get(s.name + "\u0001" + cn) || [];
    if (!qs.length) return;
    const base = slugify(cn), clash = x => used.has(x) || [...used].some(u => (x.startsWith(u + "-") && /^\d+$/.test(x.slice(u.length + 1))) || (u.startsWith(x + "-") && /^\d+$/.test(u.slice(x.length + 1))));
    let cs = base, n = 2;
    while (clash(cs)) cs = base + "-v" + (n++);
    used.add(cs);
    chapters.push({ name: cn, slug: cs, qs, order: i + 1 });
  });
  if (chapters.length) subjects.push({ name: s.name, slug, icon: s.icon, color: s.color, chapters, total: chapters.reduce((a, c) => a + c.qs.length, 0) });
});

/* ---------- HTML ढाँचा ---------- */
const BACK = href => `<a class="ib" href="${href}" aria-label="वापस"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H5M11.5 5.5L5 12l6.5 6.5"/></svg></a>`;
const url = p => BASE + p;
const rel = (from, to) => to; /* सब लिंक root-relative (/p/...) */

function shell({ title, desc, path: pth, h1, back, body, robots, prev, next, ld }) {
  const canonical = url(pth);
  return `<!DOCTYPE html>
<html lang="hi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0b3a8c">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${robots || "index,follow,max-snippet:-1,max-image-preview:large"}">
<link rel="canonical" href="${esc(canonical)}">
${prev ? `<link rel="prev" href="${esc(url(prev))}">\n` : ""}${next ? `<link rel="next" href="${esc(url(next))}">\n` : ""}<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE}">
<meta property="og:locale" content="hi_IN">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${BASE}/icon-192.png">
<link rel="icon" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<link rel="stylesheet" href="/p/assets/app.css">
<link rel="stylesheet" href="/p/assets/seo.css">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n` : ""}</head>
<body>
<div class="wrap" id="app">
<header class="hd">${back ? BACK(back) : '<span class="ib"></span>'}<h1${plain(h1).length > 30 ? ' style="font-size:15px"' : ""}>${h1}</h1><span class="ib"></span></header>
<main class="pg">
${body}
</main>
<footer class="seo-foot"><a href="/">${SITE}</a> · <a href="/p/">सभी विषय</a> · <a href="/#home">ऐप खोलें</a></footer>
</div>
</body>
</html>
`;
}

const crumbs = (items) => `<nav class="crumb seo-crumb" aria-label="breadcrumb">${items.map(([t, h]) => h ? `<a href="${h}">${esc(t)}</a>` : `<span>${esc(t)}</span>`).join(" › ")}</nav>`;
const ldBreadcrumb = items => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map(([t, h], i) => ({ "@type": "ListItem", position: i + 1, name: t, item: url(h) }))
});
const row = o => `<a class="row" style="--c:${o.c}" href="${o.href}"><span class="ic">${o.i}</span><span class="tx"><b>${esc(o.t)}</b><small>${esc(o.s || "")}</small></span>${o.b ? `<span class="bg">${esc(o.b)}</span>` : ""}<i>›</i></a>`;

function qCard(q, n) {
  const ans = Number.isInteger(q.answer) ? q.answer : 0;
  const tags = (q.exams || []).filter(e => e && e !== "Authentic Practice").map(e => `<span class="tag" style="background:${colorFor(e)}">${esc(e)}</span>`).join("");
  const opts = (q.options || []).map((o, i) => `<div class="opt${i === ans ? " correct" : ""}"><span class="l">${"ABCD"[i]}</span><span class="t">${safe(fmtQ(o, 1))}</span><span class="r"></span></div>`).join("");
  const exp = `<div class="exp" style="display:block"><div class="exh"><h4>सही उत्तर</h4></div><div class="exr"><b>${"ABCD"[ans]}. ${safe(fmtQ((q.options || [])[ans], 1))}</b></div>${q.explanation && String(q.explanation).trim() ? `<p>${safe(fmtQ(q.explanation, 1))}</p>` : ""}</div>`;
  return `<article class="card" id="q${n}"><div class="crumb">प्रश्न ${n}</div><p class="q">${safe(fmtQ(q.question))}</p>${tags ? `<div class="tags">${tags}</div>` : ""}${opts}${exp}</article>`;
}

const files = new Map();
const sitemap = [];
const put = (p, content) => { if (files.has(p)) throw new Error("duplicate file path: " + p); files.set(p, content); };

/* ---------- चैप्टर पेज ---------- */
subjects.forEach(S => {
  S.chapters.forEach((C, ci) => {
    const pages = Math.max(1, Math.ceil(C.qs.length / PER));
    const thin = C.qs.length < MIN;
    const pathFor = pg => `/p/${S.slug}/${C.slug}${pg > 1 ? "-" + pg : ""}.html`;
    for (let pg = 1; pg <= pages; pg++) {
      const slice = C.qs.slice((pg - 1) * PER, pg * PER);
      const start = (pg - 1) * PER;
      const ttlBase = `${C.name} – ${S.name} MCQ प्रश्न उत्तर`;
      const title = `${ttlBase}${pages > 1 ? ` (भाग ${pg})` : ""} | ${SITE}`;
      const desc = clip(`${C.name} (${S.name}) के ${C.qs.length} महत्त्वपूर्ण MCQ प्रश्न-उत्तर सही उत्तर और व्याख्या के साथ। परीक्षा-वार टैग सहित पिछले वर्षों के प्रश्न, मुफ़्त प्रैक्टिस और टेस्ट।${pages > 1 ? ` भाग ${pg}/${pages}।` : ""}`, 160);
      const bc = [["होम", "/p/"], [S.name, `/p/${S.slug}/`], [C.name, pathFor(1)]];
      const sib = S.chapters.filter((_, i) => i !== ci).slice(Math.max(0, ci - 3), ci + 4);
      const related = S.chapters.filter(x => x !== C).slice(Math.max(0, ci - 3), ci + 4);
      const pager = pages > 1 ? `<div class="seo-pager">${Array.from({ length: pages }, (_, i) => i + 1).map(p => p === pg ? `<span class="on">${p}</span>` : `<a href="${pathFor(p)}">${p}</a>`).join("")}</div>` : "";
      const nav = pages > 1 ? `<div class="nav">${pg > 1 ? `<a class="btn ghost" href="${pathFor(pg - 1)}">← पिछले प्रश्न</a>` : ""}${pg < pages ? `<a class="btn" href="${pathFor(pg + 1)}">अगले प्रश्न →</a>` : ""}</div>` : "";
      const body = `${crumbs(bc)}
<h2 class="seo-h2">${esc(C.name)} — ${esc(S.name)}</h2>
<p class="sub">कुल ${C.qs.length} प्रश्न${pages > 1 ? ` · भाग ${pg}/${pages} (प्रश्न ${start + 1}–${start + slice.length})` : ""} · सही उत्तर हरे रंग में</p>
<a class="btn seo-cta" href="/#home">📝 इस चैप्टर का टेस्ट ऐप में दें</a>
${slice.map((q, i) => qCard(q, start + i + 1)).join("\n")}
${pager}${nav}
<a class="btn seo-cta" href="/#home">📝 ऐप में प्रैक्टिस व टेस्ट शुरू करें</a>
<h3>${esc(S.name)} के अन्य चैप्टर</h3>
<div class="list">${related.map(x => row({ c: S.color, i: x.order, t: x.name, s: "MCQ प्रश्न उत्तर", b: x.qs.length + " प्र.", href: `/p/${S.slug}/${x.slug}.html` })).join("")}</div>
<p class="seo-more"><a href="/p/${S.slug}/">${esc(S.name)} के सभी चैप्टर देखें →</a></p>`;
      const ld = [ldBreadcrumb(bc), { "@context": "https://schema.org", "@type": "WebPage", name: ttlBase, inLanguage: "hi", url: url(pathFor(pg)), isPartOf: { "@type": "WebSite", name: SITE, url: BASE + "/" } }];
      put(pathFor(pg).slice(1), shell({
        title, desc, path: pathFor(pg), h1: esc(C.name), back: `/p/${S.slug}/`, body, ld,
        robots: thin ? "noindex,follow" : undefined,
        prev: pg > 1 ? pathFor(pg - 1) : null, next: pg < pages ? pathFor(pg + 1) : null
      }));
      if (!thin) sitemap.push(pathFor(pg));
    }
  });
});

/* ---------- विषय पेज ---------- */
subjects.forEach(S => {
  const p = `/p/${S.slug}/`;
  const bc = [["होम", "/p/"], [S.name, p]];
  const title = `${S.name} MCQ प्रश्न उत्तर – चैप्टर वाइज़ (${SUBJ_EN[S.slug] || S.name}) | ${SITE}`;
  const desc = clip(`${S.name} के ${S.chapters.length} चैप्टर और ${S.total} MCQ प्रश्न-उत्तर व्याख्या सहित। RPSC, RSSB, REET, पटवारी जैसी राजस्थान की परीक्षाओं की तैयारी के लिए मुफ़्त चैप्टर वाइज़ प्रैक्टिस।`, 160);
  const body = `${crumbs(bc)}
<h2 class="seo-h2">${S.icon} ${esc(S.name)}</h2>
<p class="sub">${S.chapters.length} चैप्टर · ${S.total} प्रश्न। चैप्टर चुनें और सही उत्तर व व्याख्या पढ़ें।</p>
<a class="btn seo-cta" href="/#home">📝 ऐप में टेस्ट दें</a>
<div class="list">${S.chapters.map(x => row({ c: S.color, i: x.order, t: x.name, s: "MCQ प्रश्न उत्तर", b: x.qs.length + " प्र.", href: `/p/${S.slug}/${x.slug}.html` })).join("")}</div>`;
  put(p.slice(1) + "index.html", shell({ title, desc, path: p, h1: esc(S.name), back: "/p/", body, ld: ldBreadcrumb(bc) }));
  sitemap.push(p);
});

/* ---------- मुख्य हब पेज ---------- */
{
  const total = subjects.reduce((a, s) => a + s.total, 0);
  const title = `Rajasthan GK MCQ प्रश्न उत्तर – सभी विषय चैप्टर वाइज़ | ${SITE}`;
  const desc = clip(`राजस्थान का इतिहास, भूगोल, कला-संस्कृति, सामान्य विज्ञान, राजव्यवस्था आदि ${subjects.length} विषयों के ${total} MCQ प्रश्न-उत्तर व्याख्या सहित। राजस्थान की प्रतियोगी परीक्षाओं की मुफ़्त तैयारी।`, 160);
  const body = `<h2 class="seo-h2">सभी विषय</h2>
<p class="sub">${subjects.length} विषय · ${total} प्रश्न · चैप्टर वाइज़ प्रश्न-उत्तर और व्याख्या।</p>
<a class="btn seo-cta" href="/#home">📝 ऐप खोलें — टेस्ट व प्रैक्टिस</a>
<div class="list">${subjects.map(s => row({ c: s.color, i: s.icon, t: s.name, s: s.chapters.length + " चैप्टर", b: s.total + " प्र.", href: `/p/${s.slug}/` })).join("")}</div>`;
  put("p/index.html", shell({ title, desc, path: "/p/", h1: `<span class="brand">JAKHAR</span>`, back: "/", body, ld: ldBreadcrumb([["होम", "/p/"]]) }));
  sitemap.unshift("/p/");
}

/* ---------- सहायक फ़ाइलें ---------- */
put("p/assets/app.css", css);
put("p/assets/seo.css", `
/* सिर्फ़ स्टैटिक पेजों के लिए छोटे जोड़ — बाकी सब ऐप का अपना CSS है */
a.row,a.btn{text-decoration:none}
a.row{color:inherit}
.btn.seo-cta{display:block;text-align:center;margin:0 0 12px}
.nav .btn{text-align:center;text-decoration:none}
.seo-h2{margin:6px 2px 4px;font-size:18px;line-height:1.4}
.seo-crumb{margin:0 2px 8px;font-size:12.5px;line-height:1.7}
.seo-crumb a{color:var(--main);text-decoration:none}
article.card .crumb{margin-bottom:2px}
.seo-pager{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:14px 0}
.seo-pager a,.seo-pager span{min-width:36px;height:36px;display:grid;place-items:center;border-radius:10px;border:2px solid var(--line);background:#fff;color:var(--main);font-weight:700;text-decoration:none}
.seo-pager .on{background:var(--main);border-color:var(--main);color:#fff}
.seo-more{text-align:center;margin:14px 0}.seo-more a{color:var(--main);font-weight:700;text-decoration:none}
.seo-foot{text-align:center;color:var(--mute);font-size:13px;padding:6px 12px 28px}.seo-foot a{color:var(--main);text-decoration:none}
`);
const today = new Date().toISOString().slice(0, 10);
/* lastmod: पेज की सामग्री बदली हो तभी आज की तारीख, वरना पुरानी (रोज़ चलाने पर बेवजह बदलाव न हों) */
const oldMod = new Map();
try { for (const m of fs.readFileSync(path.join(OUT, "p/sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)) oldMod.set(m[1], m[2]); } catch (e) { }
const fileOf = p => p.endsWith("/") ? p.slice(1) + "index.html" : p.slice(1);
const modFor = p => {
  const u = url(p), old = oldMod.get(u);
  if (!old) return today;
  try { if (fs.readFileSync(path.join(OUT, fileOf(p)), "utf8") === files.get(fileOf(p))) return old; } catch (e) { }
  return today;
};
put("p/sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.map(p => `<url><loc>${url(p)}</loc><lastmod>${modFor(p)}</lastmod></url>`).join("\n")}\n</urlset>\n`);

/* ---------- सुरक्षा जाँच ---------- */
if (subjects.length < 5 || sitemap.length < 50) throw new Error("बहुत कम पेज बने (" + sitemap.length + ") — पुराने पेज नहीं मिटाए");

/* ---------- लिखना ---------- */
fs.rmSync(path.join(OUT, "p"), { recursive: true, force: true });
for (const [p, c] of files) {
  const f = path.join(OUT, p);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, c);
}
const nQ = subjects.reduce((a, s) => a + s.total, 0);
console.log(`पेज बने: ${files.size - 3} | विषय: ${subjects.length} | प्रश्न: ${nQ} | sitemap URL: ${sitemap.length}`);
console.log("छोड़े गए:", JSON.stringify(skipped), "(inactive / SUBJECTS में न मिले चैप्टर / CET Mock Only / डुप्लीकेट)");
}).catch(e => { console.error("त्रुटि:", e.message || e); process.exit(1); });
