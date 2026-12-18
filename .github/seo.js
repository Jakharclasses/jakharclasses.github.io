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
      --per=15                                 (एक पेज पर कितने प्रश्न)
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
const PER = +opt.per || 15, MIN = +opt.min || 5;
const SITE = "Jakhar Academy";

const src = fs.readFileSync(HTML_FILE, "utf8");

async function getData() {
  if (!opt.fetch) return JSON.parse(fs.readFileSync(JSON_FILE, "utf8"));
  const m = src.match(/SM_BASE\s*=\s*"(https:\/\/[^"]+)"\s*,\s*SM_KEY\s*=\s*"([^"]+)"/);
  const SB = process.env.SUPABASE_URL || (m && m[1]), KEY = process.env.SUPABASE_KEY || (m && m[2]);
  if (!SB || !KEY) throw new Error("index.html में SM_BASE / SM_KEY नहीं मिला");
  const MIN_ROWS = +process.env.MIN_ROWS || 1000, STEP = 1000;
  const FIELDS = "id,subject,chapter,question,options,answer,explanation,exams,is_active,created_at,q_type,difficulty";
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

/* ---------- 2b) चैप्टर मर्ज का नक्शा (CHAPTER_ALIAS) और प्रश्नों का क्रम (sortList) — ऐप से ही ---------- */
const aI = src.indexOf("const CHAPTER_ALIAS="), aE = src.indexOf("\n", aI);
const CHAPTER_ALIAS = aI < 0 ? {} : vm.runInNewContext("(" + src.slice(aI, aE).replace("const CHAPTER_ALIAS=", "").replace(/;\s*$/, "") + ")");
const chAlias = c => CHAPTER_ALIAS[c] || c;
const oA = src.indexOf("const examYear="), oB = src.indexOf("/* Part 2A", oA);
if (oA < 0 || oB < 0) throw new Error("sortList कोड नहीं मिला");
const sctx = {}; vm.createContext(sctx);
vm.runInContext(src.slice(oA, oB) + "\nthis.sortList=sortList;", sctx);
const sortList = sctx.sortList;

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
const ordered = DATA.slice().sort((x, y) => String(x.created_at || "").localeCompare(String(y.created_at || "")) || String(x.id || "").localeCompare(String(y.id || "")));   /* ऐप की sync जैसा: created_at, फिर id */
ordered.forEach(q0 => {
  const q = Object.assign({}, q0, { chapter: chAlias(q0.chapter), exams: Array.isArray(q0.exams) ? q0.exams : [] });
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
for (const [k, list] of bucket) bucket.set(k, sortList(list, "new"));   /* ऐप का डिफ़ॉल्ट क्रम: नई परीक्षा ऊपर, एक परीक्षा के प्रश्न साथ-साथ */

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

/* ---------- ब्रांडिंग / संपर्क (ऐप के CONTACT से, बदलना हो तो यहीं) ---------- */
const cm = src.match(/const CONTACT=\{yt:"([^"]*)",tg:"([^"]*)",mail:"([^"]*)"\}/);
const CONTACT = cm ? { yt: cm[1], tg: cm[2], mail: cm[3] } : {};
const YEAR = new Date().getFullYear();
const TAGLINE = "प्रतियोगी परीक्षाओं की मुफ़्त तैयारी — चैप्टर वाइज़ प्रश्न, टेस्ट व व्याख्या";
const APP = "/#home";

/* ---------- पेज के छोटे JavaScript (इंस्टॉल बैनर + उत्तर खोलना) ---------- */
const INSTALL_JS = String.raw`(function(){
try{if("serviceWorker" in navigator)addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})})}catch(e){}
var KEY="jk_inst_later",DAY=864e5,deferred=null,bn=null,shown=false;
var ua=navigator.userAgent||"";
var standalone=function(){try{return matchMedia("(display-mode: standalone)").matches||navigator.standalone===true}catch(e){return false}};
var isIOS=/iPad|iPhone|iPod/.test(ua)&&!window.MSStream,isAnd=/Android/i.test(ua);
var inApp=/FBAN|FBAV|Instagram|Line\/|; wv\)|YouTube|GSA\/|Twitter|Snapchat|WhatsApp|Telegram/i.test(ua)||(isAnd&&/Version\/[\d.]+ Chrome/.test(ua));
var iosSafari=isIOS&&/Safari/.test(ua)&&!/CriOS|FxiOS|EdgiOS|FBAN|FBAV|Instagram/.test(ua);
function cooling(){try{var t=+localStorage.getItem(KEY)||0;return t&&Date.now()-t<7*DAY}catch(e){return false}}
function later(){try{localStorage.setItem(KEY,String(Date.now()))}catch(e){}}
function hide(){if(!bn)return;bn.style.transform="translateY(-120%)";var b=bn;bn=null;setTimeout(function(){b.remove()},350)}
function mode(){if(deferred)return"native";if(isIOS)return iosSafari?"ios":"";if(isAnd&&inApp)return"inapp";return""}
function show(){
  if(shown||standalone()||cooling())return;
  var m=mode();if(!m)return;shown=true;
  var msg,btn="";
  if(m==="native"){msg="बेहतर प्रैक्टिस के लिए ऐप Install करें";btn='<button id="jkiI" style="background:#fff;color:#1457d9;border:0;font-weight:800;padding:11px 18px;border-radius:12px;font-size:15px">Install</button>'}
  else if(m==="ios"){msg="Install के लिए Share (⬆️) → \u201cAdd to Home Screen\u201d दबाएँ"}
  else{msg="ऐप Install करने के लिए ऊपर ⋮ → \u201cChrome में खोलें\u201d चुनें"}
  bn=document.createElement("div");bn.setAttribute("role","dialog");
  bn.style.cssText="position:fixed;left:10px;right:10px;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:99999;background:linear-gradient(135deg,#0b3a8c,#1457d9);color:#fff;border-radius:20px;padding:16px;display:flex;align-items:center;gap:12px;box-shadow:0 8px 24px rgba(0,0,0,.35);transform:translateY(-120%);transition:transform .35s ease;font-family:inherit;max-width:500px;margin:0 auto";
  bn.innerHTML='<span style="font-size:32px">📲</span><span style="flex:1;font-size:15px;font-weight:800;line-height:1.4">'+msg+'</span>'+btn+'<button id="jkiL" style="background:rgba(255,255,255,.2);color:#fff;border:0;padding:10px 12px;border-radius:12px;font-size:13.5px">बाद में</button>';
  document.body.appendChild(bn);
  requestAnimationFrame(function(){requestAnimationFrame(function(){if(bn)bn.style.transform="translateY(0)"})});
  var L=document.getElementById("jkiL");if(L)L.onclick=function(){later();hide()};
  var I=document.getElementById("jkiI");
  if(I)I.onclick=function(){var d=deferred;if(!d){hide();return}deferred=null;hide();try{d.prompt();d.userChoice.then(function(c){if(!c||c.outcome!=="accepted")later()}).catch(function(){})}catch(e){}};
}
addEventListener("beforeinstallprompt",function(e){e.preventDefault();deferred=e;setTimeout(show,1200)});
addEventListener("appinstalled",function(){deferred=null;hide();try{localStorage.setItem(KEY,String(Date.now()+3650*DAY))}catch(e){}});
setTimeout(show,2500);
})();`;

const QUIZ_JS = String.raw`(function(){
var sc=document.getElementById("seoScore");if(!sc)return;
var K="jkp1:"+sc.getAttribute("data-k"),ids=sc.getAttribute("data-ids").split(","),total=ids.length;
var cards=[].slice.call(document.querySelectorAll("article.card[data-id]"));
var store={};try{store=JSON.parse(localStorage.getItem(K)||"{}")||{}}catch(e){store={}}
function save(){try{localStorage.setItem(K,JSON.stringify(store))}catch(e){}}
function $(i){return document.getElementById(i)}
function put(i,v){var e=$(i);if(e)e.textContent=v}
function paint(card,v){
  card.classList.add("done");
  var a=+card.getAttribute("data-a"),pick=v.length>1?+v.slice(1):-1,opts=card.querySelectorAll(".opt");
  for(var i=0;i<opts.length;i++){opts[i].disabled=true;if(i===a)opts[i].classList.add("correct");else if(i===pick)opts[i].classList.add("wrong")}
  var e=card.querySelector(".exp");if(e)e.style.display="block";
}
function stats(list){var ok=0,bad=0,sk=0;for(var i=0;i<list.length;i++){var v=store[list[i]];if(!v)continue;var c=v.charAt(0);if(c==="c")ok++;else if(c==="w")bad++;else sk++}return{ok:ok,bad:bad,sk:sk}}
function upd(){
  var s=stats(ids),left=total-s.ok-s.bad-s.sk;
  put("seoOk",s.ok);put("seoBad",s.bad);put("seoSkip",s.sk);put("seoLeft",left);
  var b=$("seoBarI");if(b)b.style.width=Math.round((total-left)*100/total)+"%";
  var pids=cards.map(function(c){return c.getAttribute("data-id")}),p=stats(pids);
  if(p.ok+p.bad+p.sk>=pids.length){
    put("seoResN",p.ok+" / "+pids.length);
    put("seoResC","✅ "+s.ok+" सही · ❌ "+s.bad+" गलत · ⏭ "+s.sk+" छोड़े · ⏳ "+left+" बाकी (कुल "+total+")");
    var r=$("seoRes");if(r)r.hidden=false;
  }
}
cards.forEach(function(c){var v=store[c.getAttribute("data-id")];if(v)paint(c,v)});
upd();
document.addEventListener("click",function(ev){
  var t=ev.target;if(!t.closest)return;
  if(t.closest("#seoReset")){if(confirm("इस चैप्टर का पूरा हिसाब (सही/गलत/छोड़े) मिटाकर नए सिरे से शुरू करें?")){try{localStorage.removeItem(K)}catch(e){}location.reload()}return}
  var c=t.closest("article.card[data-id]");if(!c||c.classList.contains("done"))return;
  var o=t.closest(".opt"),pick=-1;
  if(o){var list=c.querySelectorAll(".opt");for(var i=0;i<list.length;i++)if(list[i]===o)pick=i}
  else if(!t.closest(".seo-reveal"))return;
  var a=+c.getAttribute("data-a"),v=pick<0?"s":((pick===a?"c":"w")+pick);
  store[c.getAttribute("data-id")]=v;save();paint(c,v);upd();
});
})();`;

/* ---------- HTML ढाँचा ---------- */
const BACK = href => `<a class="ib" href="${href}" aria-label="वापस"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H5M11.5 5.5L5 12l6.5 6.5"/></svg></a>`;
const url = p => BASE + p;

const footerHtml = () => `<footer class="seo-foot"><div class="sx-fb">JAKHAR ACADEMY</div><p class="sx-ft">${esc(TAGLINE)}</p><div class="sx-fs">${CONTACT.yt ? `<a href="${esc(CONTACT.yt)}" target="_blank" rel="noopener">▶️ YouTube</a>` : ""}${CONTACT.tg ? `<a href="${esc(CONTACT.tg)}" target="_blank" rel="noopener">✈️ Telegram</a>` : ""}${CONTACT.mail ? `<a href="mailto:${esc(CONTACT.mail)}">✉️ Email</a>` : ""}</div><div class="sx-fl"><a href="/">होम / ऐप</a><a href="/p/">सभी विषय</a></div><div class="sx-fc">© ${YEAR} Jakhar Academy. सर्वाधिकार सुरक्षित (All rights reserved).</div></footer>`;

function shell({ title, desc, path: pth, h1, back, body, robots, prev, next, ld, quiz }) {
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
<meta property="og:image" content="${BASE}/icon-512.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<link rel="stylesheet" href="/p/assets/app.css">
<link rel="stylesheet" href="/p/assets/seo.css">
<noscript><style>.exp{display:block!important}.seo-reveal,.seo-prog{display:none!important}</style></noscript>
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n` : ""}</head>
<body>
<div class="wrap" id="app">
<header class="hd">${back ? BACK(back) : '<span class="ib"></span>'}<h1${plain(h1).length > 30 ? ' style="font-size:15px"' : ""}>${h1}</h1><span class="ib"></span></header>
<main class="pg">
${body}
</main>
${footerHtml()}
</div>
<script>${INSTALL_JS}</script>
${quiz ? `<script>${QUIZ_JS}</script>\n` : ""}</body>
</html>
`;
}

const crumbs = (items) => `<nav class="crumb seo-crumb" aria-label="breadcrumb">${items.map(([t, h]) => h ? `<a href="${h}">${esc(t)}</a>` : `<span>${esc(t)}</span>`).join(" › ")}</nav>`;
const ldBreadcrumb = items => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map(([t, h], i) => ({ "@type": "ListItem", position: i + 1, name: t, item: url(h) }))
});
const row = o => `<a class="row" style="--c:${o.c}" href="${o.href}"><span class="ic">${o.i}</span><span class="tx"><b>${esc(o.t)}</b><small>${esc(o.s || "")}</small></span>${o.b ? `<span class="bg">${esc(o.b)}</span>` : ""}<i>›</i></a>`;

/* प्रमोशन / ऐप तक लाने वाले हिस्से */
const promoTop = t => `<a class="sx-promo" href="${APP}"><span class="sx-pi">📱</span><span class="sx-pt"><b>${esc(t)}</b><small>फ्री टेस्ट · टाइमर · व्याख्या — ऐप में</small></span><span class="sx-pb">खोलें ›</span></a>`;
const promoBottom = () => `<section class="sx-promo sx-big"><h3>📱 Jakhar Academy ऐप में प्रैक्टिस करें</h3><ul><li>✔ चैप्टर वाइज़ फ्री टेस्ट</li><li>✔ टाइमर वाले टेस्ट व रिज़ल्ट</li><li>✔ हर प्रश्न की व्याख्या</li><li>✔ पिछले वर्षों के प्रश्न, परीक्षा-वार</li></ul><a class="btn" href="${APP}">ऐप में प्रैक्टिस शुरू करें</a></section>`;
const chipsHtml = cur => `<h3 class="seo-h3">सभी विषय</h3><div class="seo-chips">${subjects.map(s => `<a class="${s.slug === cur ? "sx-on" : ""}" href="/p/${s.slug}/">${s.icon} ${esc(s.name)}</a>`).join("")}</div>`;
const shareHtml = (title, pth) => { const u = encodeURIComponent(url(pth)), t = encodeURIComponent(title); return `<div class="seo-share"><b>📤 दोस्तों को शेयर करें</b><a href="https://wa.me/?text=${t}%0A${u}" target="_blank" rel="noopener">💬 WhatsApp</a><a href="https://t.me/share/url?url=${u}&amp;text=${t}" target="_blank" rel="noopener">✈️ Telegram</a></div>`; };
let _pop = null;
const popular = (excl) => {
  if (!_pop) _pop = subjects.flatMap(S => S.chapters.map(C => ({ S, C }))).filter(x => x.C.qs.length >= MIN).sort((a, b) => b.C.qs.length - a.C.qs.length).slice(0, 10);
  return _pop.filter(x => x.C !== excl).slice(0, 6);
};
const popularHtml = excl => `<h3 class="seo-h3">🔥 ज़्यादा प्रश्न वाले चैप्टर</h3><div class="list">${popular(excl).map(x => row({ c: x.S.color, i: x.S.icon, t: x.C.name, s: x.S.name, b: x.C.qs.length + " प्र.", href: `/p/${x.S.slug}/${x.C.slug}.html` })).join("")}</div>`;

function pagerHtml(pg, pages, pathFor) {
  if (pages < 2) return "";
  const set = new Set([1, pages, pg - 1, pg, pg + 1]);
  if (pg <= 3) [2, 3, 4].forEach(x => set.add(x));
  if (pg >= pages - 2) [pages - 1, pages - 2, pages - 3].forEach(x => set.add(x));
  const list = [...set].filter(x => x >= 1 && x <= pages).sort((a, b) => a - b);
  let out = "", prev = 0;
  for (const p of list) {
    if (p - prev > 1) out += `<span class="sx-gap">…</span>`;
    out += p === pg ? `<span class="sx-on" aria-current="page">${p}</span>` : `<a href="${pathFor(p)}" aria-label="पेज ${p}">${p}</a>`;
    prev = p;
  }
  const pv = pg > 1 ? `<a class="sx-pn" href="${pathFor(pg - 1)}" aria-label="पिछला पेज">‹</a>` : `<span class="sx-pn sx-off">‹</span>`;
  const nx = pg < pages ? `<a class="sx-pn" href="${pathFor(pg + 1)}" aria-label="अगला पेज">›</a>` : `<span class="sx-pn sx-off">›</span>`;
  return `<div class="seo-pagebox"><div class="seo-pgcap">पेज ${pg} / ${pages}</div><nav class="seo-pager" aria-label="पेज नंबर">${pv}${out}${nx}</nav></div>`;
}

const hashStr = t => { let h = 5381; for (const c of String(t)) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return h.toString(36); };
const shortId = q => String(q.id || "").replace(/[^0-9a-zA-Z]/g, "").slice(0, 8) || ("h" + hashStr(q.question));
function qCard(q, n) {
  const ans = Number.isInteger(q.answer) ? q.answer : 0;
  const tags = (q.exams || []).filter(e => e && e !== "Authentic Practice").map(e => `<span class="tag" style="background:${colorFor(e)}">${esc(e)}</span>`).join("");
  const opts = (q.options || []).map((o, i) => `<button type="button" class="opt"><span class="l">${"ABCD"[i]}</span><span class="t">${safe(fmtQ(o, 1))}</span><span class="r"></span></button>`).join("");
  const exp = `<div class="exp"><div class="exh"><h4>सही उत्तर</h4></div><div class="exr"><b>${"ABCD"[ans]}. ${safe(fmtQ((q.options || [])[ans], 1))}</b></div>${q.explanation && String(q.explanation).trim() ? `<p>${safe(fmtQ(q.explanation, 1))}</p>` : ""}</div>`;
  return `<article class="card" id="q${n}" data-a="${ans}" data-id="${shortId(q)}"><div class="crumb">प्रश्न ${n}</div><p class="q">${safe(fmtQ(q.question))}</p>${tags ? `<div class="tags">${tags}</div>` : ""}${opts}<button type="button" class="seo-reveal">👁 उत्तर देखें</button>${exp}</article>`;
}

function chunk(qs) {
  const out = [];
  for (let i = 0; i < qs.length; i += PER) out.push(qs.slice(i, i + PER));
  if (out.length > 1 && out[out.length - 1].length < Math.ceil(PER / 3)) { const l = out.pop(); out[out.length - 1] = out[out.length - 1].concat(l); }
  return out;
}

const files = new Map();
const sitemap = [];
const put = (p, content) => { if (files.has(p)) throw new Error("duplicate file path: " + p); files.set(p, content); };

/* ---------- चैप्टर पेज ---------- */
subjects.forEach(S => {
  S.chapters.forEach((C, ci) => {
    const parts = chunk(C.qs), pages = parts.length;
    const idList = C.qs.map(shortId).join(",");
    const thin = C.qs.length < MIN;
    const pathFor = pg => `/p/${S.slug}/${C.slug}${pg > 1 ? "-" + pg : ""}.html`;
    let start = 0;
    for (let pg = 1; pg <= pages; pg++) {
      const slice = parts[pg - 1];
      const ttlBase = `${C.name} – ${S.name} MCQ प्रश्न उत्तर`;
      const title = `${ttlBase}${pages > 1 ? ` (पेज ${pg})` : ""} | ${SITE}`;
      const desc = clip(`${C.name} (${S.name}) के ${C.qs.length} महत्त्वपूर्ण MCQ प्रश्न-उत्तर सही उत्तर और व्याख्या के साथ। परीक्षा-वार टैग सहित पिछले वर्षों के प्रश्न, मुफ़्त प्रैक्टिस और टेस्ट।${pages > 1 ? ` पेज ${pg}/${pages}।` : ""}`, 160);
      const bc = [["होम", "/p/"], [S.name, `/p/${S.slug}/`], [C.name, pathFor(1)]];
      const related = S.chapters.filter(x => x !== C).slice(Math.max(0, ci - 3), ci + 4);
      const nav = pages > 1 ? `<div class="nav">${pg > 1 ? `<a class="btn ghost" href="${pathFor(pg - 1)}">← पिछले प्रश्न</a>` : ""}${pg < pages ? `<a class="btn" href="${pathFor(pg + 1)}">अगले प्रश्न →</a>` : ""}</div>` : "";
      const nextBtn = pg < pages ? `<a class="btn sx-line" href="${pathFor(pg + 1)}">अगला पेज →</a>` : "";
      const body = `${crumbs(bc)}
<h2 class="seo-h2">${esc(C.name)} — ${esc(S.name)}</h2>
<p class="sub">कुल ${C.qs.length} प्रश्न${pages > 1 ? ` · पेज ${pg}/${pages} (प्रश्न ${start + 1}–${start + slice.length})` : ""} · विकल्प पर टैप करें, सही उत्तर व व्याख्या खुल जाएगी</p>
${promoTop("इस चैप्टर का फ्री टेस्ट ऐप में दें")}
<div class="seo-prog"><div class="seo-score" id="seoScore" data-k="${S.slug}/${C.slug}" data-ids="${idList}"><span>✅ सही <b id="seoOk">0</b></span><span>❌ गलत <b id="seoBad">0</b></span><span>⏭ छोड़े <b id="seoSkip">0</b></span><span>⏳ बाकी <b id="seoLeft">${C.qs.length}</b></span></div><div class="seo-bar"><i id="seoBarI"></i></div><p class="seo-note">पूरे चैप्टर के ${C.qs.length} प्रश्नों का हिसाब (सभी पेज मिलाकर) · <button type="button" id="seoReset">🔄 रीसेट</button></p></div>
${slice.map((q, i) => qCard(q, start + i + 1)).join("\n")}
<section class="sx-promo sx-big seo-res" id="seoRes" hidden><h3>🎯 इस पेज का स्कोर: <b id="seoResN"></b></h3><p>पूरे चैप्टर में अब तक: <span id="seoResC"></span></p><div class="nav"><a class="btn" href="${APP}">ऐप में टेस्ट दें</a>${nextBtn}</div></section>
${nav}${pagerHtml(pg, pages, pathFor)}
${promoBottom()}
${shareHtml(title, pathFor(pg))}
<h3 class="seo-h3">${esc(S.name)} के अन्य चैप्टर</h3>
<div class="list">${related.map(x => row({ c: S.color, i: x.order, t: x.name, s: "MCQ प्रश्न उत्तर", b: x.qs.length + " प्र.", href: `/p/${S.slug}/${x.slug}.html` })).join("")}</div>
<p class="seo-more"><a href="/p/${S.slug}/">${esc(S.name)} के सभी चैप्टर देखें →</a></p>
${popularHtml(C)}
${chipsHtml(S.slug)}`;
      const ld = [ldBreadcrumb(bc), { "@context": "https://schema.org", "@type": "WebPage", name: ttlBase, inLanguage: "hi", url: url(pathFor(pg)), isPartOf: { "@type": "WebSite", name: SITE, url: BASE + "/" } }];
      put(pathFor(pg).slice(1), shell({
        title, desc, path: pathFor(pg), h1: esc(C.name), back: `/p/${S.slug}/`, body, ld, quiz: true,
        robots: thin ? "noindex,follow" : undefined,
        prev: pg > 1 ? pathFor(pg - 1) : null, next: pg < pages ? pathFor(pg + 1) : null
      }));
      if (!thin) sitemap.push(pathFor(pg));
      start += slice.length;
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
<p class="sub">${S.chapters.length} चैप्टर · ${S.total} प्रश्न। चैप्टर चुनें और प्रश्न हल करें।</p>
${promoTop("ऐप में फ्री टेस्ट दें")}
<div class="list">${S.chapters.map(x => row({ c: S.color, i: x.order, t: x.name, s: "MCQ प्रश्न उत्तर", b: x.qs.length + " प्र.", href: `/p/${S.slug}/${x.slug}.html` })).join("")}</div>
${promoBottom()}
${shareHtml(title, p)}
${chipsHtml(S.slug)}`;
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
${promoTop("ऐप खोलें — फ्री टेस्ट व प्रैक्टिस")}
<div class="list">${subjects.map(s => row({ c: s.color, i: s.icon, t: s.name, s: s.chapters.length + " चैप्टर", b: s.total + " प्र.", href: `/p/${s.slug}/` })).join("")}</div>
${popularHtml(null)}
${promoBottom()}
${shareHtml(title, "/p/")}`;
  put("p/index.html", shell({ title, desc, path: "/p/", h1: `<span class="brand">JAKHAR</span>`, back: "/", body, ld: ldBreadcrumb([["होम", "/p/"]]) }));
  sitemap.unshift("/p/");
}

/* ---------- सहायक फ़ाइलें ---------- */
put("p/assets/app.css", css);
put("p/assets/seo.css", `
/* सिर्फ़ स्टैटिक पेजों के लिए जोड़ — बाकी सब ऐप का अपना CSS है */
a.row,a.btn{text-decoration:none}
a.row{color:inherit}
[hidden]{display:none!important}
.btn.sx-line{background:transparent;color:#fff;border:2px solid #fff;text-align:center}
.nav .btn{text-align:center;text-decoration:none}
.seo-h2{margin:6px 2px 4px;font-size:18px;line-height:1.4}
.seo-h3{margin:22px 2px 10px;font-size:16px}
.seo-crumb{margin:0 2px 8px;font-size:12.5px;line-height:1.7}
.seo-crumb a{color:var(--main);text-decoration:none}
article.card .crumb{margin-bottom:2px}
article.card .exp{margin-top:10px}
.sx-promo{display:flex;align-items:center;gap:12px;background:linear-gradient(135deg,#0b3a8c,#1457d9);color:#fff;border-radius:18px;padding:13px 14px;margin:0 0 14px;box-shadow:0 6px 16px rgba(20,87,217,.25);text-decoration:none}
.sx-promo .sx-pi{flex:none;font-size:28px}
.sx-promo .sx-pt{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.35}
.sx-promo .sx-pt b{font-size:15px}
.sx-promo .sx-pt small{opacity:.85;font-size:12px}
.sx-promo .sx-pb{flex:none;background:#fff;color:var(--main);font-weight:800;font-size:13px;padding:8px 12px;border-radius:12px;white-space:nowrap}
.sx-promo.sx-big{display:block;padding:18px 16px;margin:20px 0}
.sx-promo.sx-big h3{margin:0 0 8px;font-size:18px;color:#fff}
.sx-promo.sx-big p{margin:0 0 12px;font-size:14px}
.sx-promo.sx-big ul{margin:0 0 14px;padding:0;list-style:none;display:grid;gap:6px;font-size:14px}
.sx-promo.sx-big .btn{display:block;background:#fff;color:var(--main);text-align:center;text-decoration:none}
.sx-promo.sx-big .nav{margin-top:0}
.sx-promo.sx-big .nav .btn.sx-line{background:transparent;color:#fff}
.seo-score{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:0 0 8px}
.seo-score span{text-align:center;background:#fff;border:2px solid var(--line);border-radius:12px;padding:7px 2px;font-size:12px;font-weight:700;line-height:1.4}
.seo-score b{display:block;font-size:17px;color:var(--navy)}
.seo-bar{height:8px;border-radius:8px;background:#dbe6f7;overflow:hidden;margin:0 0 6px}
.seo-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#16a34a,#22c55e);border-radius:8px;transition:width .3s}
.seo-note{margin:0 2px 12px;font-size:12px;color:var(--mute)}
.seo-note button{border:0;background:none;color:var(--main);font-weight:700;font-size:12px;font-family:inherit;cursor:pointer;padding:0}
.seo-reveal{display:block;margin:6px auto 2px;border:2px dashed var(--main);background:#fff;color:var(--main);font-weight:700;font-size:13.5px;border-radius:20px;padding:7px 16px;cursor:pointer;font-family:inherit}
article.card.done .seo-reveal{display:none}
.seo-pagebox{margin:18px 0 6px;text-align:center}
.seo-pgcap{font-size:13px;color:var(--mute);font-weight:700;margin-bottom:8px}
.seo-pager{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;align-items:center}
.seo-pager a,.seo-pager .sx-on,.seo-pager .sx-pn{min-width:40px;height:40px;padding:0 6px;box-sizing:border-box;display:grid;place-items:center;border-radius:12px;border:2px solid var(--line);background:#fff;color:var(--main);font-weight:800;font-size:15px;text-decoration:none}
.seo-pager .sx-on{background:var(--main);border-color:var(--main);color:#fff;box-shadow:0 4px 10px rgba(20,87,217,.3)}
.seo-pager .sx-pn{font-size:22px;line-height:1}
.seo-pager .sx-off{opacity:.35}
.seo-pager .sx-gap{color:var(--mute);font-weight:800;padding:0 2px}
.seo-chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 6px}
.seo-chips a{background:#fff;border:2px solid var(--line);border-radius:20px;padding:7px 12px;font-size:13px;font-weight:700;color:var(--ink);text-decoration:none}
.seo-chips a.sx-on{background:var(--main);border-color:var(--main);color:#fff}
.seo-share{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:18px 0 4px;font-size:14px}
.seo-share b{flex:1 1 100%}
.seo-share a{flex:1;text-align:center;background:#fff;border:2px solid var(--line);border-radius:12px;padding:9px 6px;font-weight:700;color:var(--ink);text-decoration:none}
.seo-more{text-align:center;margin:14px 0}.seo-more a{color:var(--main);font-weight:700;text-decoration:none}
.seo-foot{margin-top:28px;background:linear-gradient(135deg,#0b3a8c,#1457d9);color:#fff;border-radius:24px 24px 0 0;padding:24px 18px calc(22px + env(safe-area-inset-bottom,0px));text-align:center}
.seo-foot .sx-fb{font-size:22px;font-weight:800;letter-spacing:3px}
.seo-foot .sx-ft{margin:4px 0 14px;opacity:.9;font-size:13.5px;line-height:1.5}
.seo-foot .sx-fs{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-bottom:14px}
.seo-foot .sx-fs a{background:rgba(255,255,255,.16);color:#fff;border-radius:20px;padding:8px 14px;font-weight:700;font-size:13.5px;text-decoration:none}
.seo-foot .sx-fl{display:flex;gap:18px;justify-content:center;margin-bottom:12px;font-size:13.5px}
.seo-foot .sx-fl a{color:#fff;opacity:.9;text-decoration:underline}
.seo-foot .sx-fc{font-size:12px;opacity:.75}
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
