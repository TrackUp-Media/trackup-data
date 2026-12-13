import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DIR = "data", UA = "Mozilla/5.0 (compatible; TrackUpBot/1.0)";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ent = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const txt = h => ent(String(h).replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
const day = u => Math.floor(Date.parse(u.replace(/\//g, "-") + "T00:00:00Z") / 864e5);

export function parse(html) {
  const upd = (html.match(/Last updated:\s*([0-9]{4}[\/-][0-9]{2}[\/-][0-9]{2})/i) || [])[1] || null;
  const title = txt((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || "").replace(/ - Spotify Top Songs.*/i, "");
  let dt = 0; const songs = [];
  for (const r of html.split(/<tr[\s>]/i).slice(1)) {
    const cells = [...r.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m => m[1]);
    if (cells.length > 1 && txt(cells[0]) === "Daily" && !dt) { dt = +txt(cells[1]).replace(/\D/g, "") || 0; continue; }
    const m = r.match(/<a[^>]*open\.spotify\.com\/track\/([A-Za-z0-9]+)[^>]*>([\s\S]*?)<\/a>/i);
    if (!m) continue;
    const cell = cells.find(c => c.includes(m[0])) || m[0];
    if (txt(cell).startsWith("*") || txt(m[2]).startsWith("*")) continue;
    const n = cells.map(txt).filter(t => /^\d[\d,\s.]*$/.test(t)).map(t => +t.replace(/\D/g, ""));
    if (!n.length) continue;
    songs.push([txt(m[2]), n.length > 1 ? n[n.length - 2] : n[0], m[1], n.length > 1 ? n[n.length - 1] : 0]);
  }
  return { upd, n: title, dt, songs };
}

async function get(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: { "User-Agent": UA } }); if (r.ok) return await r.text(); } catch (e) {}
    await sleep(1500 * (i + 1));
  }
  throw new Error("téléchargement impossible");
}

export async function main(pause = 700) {
  fs.mkdirSync(DIR, { recursive: true });
  const A = JSON.parse(fs.readFileSync("artists.json", "utf8"));
  let ok = 0, skip = 0, fail = 0; const list = [];
  for (const a of A) {
    const f = path.join(DIR, a.id + ".json"); let old = null;
    try { old = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) {}
    try {
      const p = parse(await get(a.url));
      if (!p.songs.length) throw new Error("page vide");
      if (old && p.upd && old.u === p.upd) { skip++; console.log("pas de refresh :", a.name); list.push({ id: a.id, name: old.n, u: old.u }); await sleep(pause); continue; }
      const h = (old && old.h) || {}, d = p.upd ? day(p.upd) : Math.floor(Date.now() / 864e5);
      const keep = p.songs.filter(x => x[1] >= 3e5).slice(0, 150), ids = new Set(keep.map(x => x[2]));
      for (const x of keep) {
        if (x[3] < 5000) continue;
        const arr = h[x[2]] || (h[x[2]] = []);
        if (!arr.length || arr[arr.length - 1][0] < d) { arr.push([d, x[3]]); if (arr.length > 31) arr.shift(); }
      }
      for (const k of Object.keys(h)) if (!ids.has(k)) delete h[k];
      fs.writeFileSync(f, JSON.stringify({ id: a.id, n: p.n || a.name, u: p.upd, t: new Date().toISOString(), dt: p.dt, s: keep, h }));
      ok++; console.log("mis à jour :", a.name, p.upd); list.push({ id: a.id, name: p.n || a.name, u: p.upd });
    } catch (e) {
      fail++; console.log("échec :", a.name, "-", e.message);
      if (old) list.push({ id: a.id, name: old.n, u: old.u });
    }
    await sleep(pause);
  }
  const idx = path.join(DIR, "index.json");
  if (ok > 0 || !fs.existsSync(idx)) fs.writeFileSync(idx, JSON.stringify({ artists: list }));
  console.log(`terminé : ${ok} mis à jour, ${skip} sans refresh, ${fail} échecs`);
  if (fail > A.length / 2) process.exitCode = 1;
  return { ok, skip, fail };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
