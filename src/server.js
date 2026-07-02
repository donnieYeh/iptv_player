const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { pipeline } = require("node:stream");
const { Readable } = require("node:stream");
const { Transform } = require("node:stream");

const PORT = Number(process.env.PORT || 4173);
const PUBLIC_DIR = __dirname;
const IPTV_PLAYLISTS_URL =
  "https://raw.githubusercontent.com/iptv-org/iptv/master/PLAYLISTS.md";
const streamStats = {
  bytesThisSecond: 0,
  downloadBps: 0,
  activeStreams: 0,
  totalBytes: 0,
  updatedAt: Date.now(),
};
const TEXT_TYPES = new Set([
  "application/vnd.apple.mpegurl",
  "application/x-mpegurl",
  "audio/mpegurl",
  "audio/x-mpegurl",
]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ico": "image/x-icon",
};

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, `http://${req.headers.host}`);

    if (requestUrl.pathname === "/api/playlist") {
      await handlePlaylist(req, res, requestUrl);
      return;
    }

    if (requestUrl.pathname === "/api/stream") {
      await handleStream(req, res, requestUrl);
      return;
    }

    if (requestUrl.pathname === "/api/stats") {
      sendJson(res, 200, {
        downloadBps: streamStats.downloadBps,
        activeStreams: streamStats.activeStreams,
        totalBytes: streamStats.totalBytes,
        updatedAt: streamStats.updatedAt,
      });
      return;
    }

    if (requestUrl.pathname === "/api/source-catalog") {
      await handleSourceCatalog(res);
      return;
    }

    serveStatic(requestUrl.pathname, res);
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Internal server error" });
  }
});

server.listen(PORT, () => {
  console.log(`IPTV player listening on http://0.0.0.0:${PORT}`);
});

setInterval(() => {
  streamStats.downloadBps = streamStats.bytesThisSecond;
  streamStats.bytesThisSecond = 0;
  streamStats.updatedAt = Date.now();
}, 1000).unref();

async function handlePlaylist(_req, res, requestUrl) {
  const target = parseTargetUrl(requestUrl);
  const upstream = await fetch(target, {
    headers: {
      "user-agent": userAgent(),
      accept: "application/vnd.apple.mpegurl, application/x-mpegurl, text/plain, */*",
    },
    redirect: "follow",
  });

  if (!upstream.ok) {
    sendJson(res, upstream.status, { error: `Playlist upstream returned HTTP ${upstream.status}` });
    return;
  }

  const text = await upstream.text();
  sendText(res, 200, text, "application/vnd.apple.mpegurl; charset=utf-8");
}

async function handleSourceCatalog(res) {
  const upstream = await fetch(IPTV_PLAYLISTS_URL, {
    headers: {
      "user-agent": userAgent(),
      accept: "text/markdown, text/plain, */*",
    },
    redirect: "follow",
  });

  if (!upstream.ok) {
    sendJson(res, upstream.status, { error: `Catalog upstream returned HTTP ${upstream.status}` });
    return;
  }

  const markdown = await upstream.text();
  const sources = parseSourceCatalog(markdown);
  sendJson(res, 200, {
    updatedAt: new Date().toISOString(),
    source: IPTV_PLAYLISTS_URL,
    count: sources.length,
    sources,
  });
}

const SECTION_TITLES = {
  category: "Grouped by category",
  language: "Grouped by language",
  area: "Grouped by broadcast area",
};

const PREFIX_BY_TYPE = {
  categories: "分类",
  countries: "国家/地区",
  languages: "语言",
  regions: "地区",
  subdivisions: "省/州",
  cities: "城市",
};

const CATEGORY_NAMES = new Map([
  ["animation", "动画"],
  ["auto", "汽车"],
  ["business", "商业"],
  ["classic", "经典"],
  ["comedy", "喜剧"],
  ["cooking", "烹饪"],
  ["culture", "文化"],
  ["documentary", "纪录片"],
  ["education", "教育"],
  ["entertainment", "娱乐"],
  ["family", "家庭"],
  ["general", "综合"],
  ["interactive", "互动"],
  ["kids", "儿童"],
  ["legislative", "议会"],
  ["lifestyle", "生活方式"],
  ["movies", "电影"],
  ["music", "音乐"],
  ["news", "新闻"],
  ["outdoor", "户外"],
  ["public", "公共"],
  ["relax", "休闲"],
  ["religious", "宗教"],
  ["science", "科学"],
  ["series", "剧集"],
  ["shop", "购物"],
  ["sports", "体育"],
  ["travel", "旅行"],
  ["weather", "天气"],
  ["xxx", "成人"],
  ["undefined", "未分类"],
]);

const regionNames = new Intl.DisplayNames("zh", { type: "region" });
const languageNames = new Intl.DisplayNames("zh", { type: "language" });

const EXCLUDED_AREA_TYPES = new Set(["subdivisions", "cities"]);

function parseSourceCatalog(markdown) {
  const seen = new Set();
  const sources = [
    {
      id: "iptv-org-index",
      name: "iptv-org 全量源",
      url: "https://iptv-org.github.io/iptv/index.m3u",
      readonly: true,
    },
  ];
  seen.add("https://iptv-org.github.io/iptv/index.m3u");

  const sections = splitSections(markdown);
  parseTableSection(sections.get(SECTION_TITLES.category), "categories", sources, seen);
  parseTableSection(sections.get(SECTION_TITLES.language), "languages", sources, seen);
  parseAreaListSection(sections.get(SECTION_TITLES.area), sources, seen);

  return sources;
}

function splitSections(markdown) {
  const sections = new Map();
  let title = "";
  let body = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith("### ")) {
      if (title) sections.set(title, body.join("\n"));
      title = line.slice(4).trim();
      body = [];
    } else if (title) {
      body.push(line);
    }
  }
  if (title) sections.set(title, body.join("\n"));
  return sections;
}

const TABLE_ROW_PATTERN =
  /<tr><td[^>]*>([^<]+)<\/td><td[^>]*>([^<]*)<\/td><td[^>]*><code>(https:\/\/iptv-org\.github\.io\/iptv\/[^<]+\.m3u)<\/code><\/td><\/tr>/gi;

function parseTableSection(body, type, sources, seen) {
  if (!body) return;
  let match;
  while ((match = TABLE_ROW_PATTERN.exec(body)) !== null) {
    const rawName = decodeHtml(match[1].trim());
    const count = Number.parseInt(match[2].replace(/[^\d]/g, ""), 10);
    const url = match[3].trim();
    if (Number.isNaN(count) || count === 0) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    sources.push({
      id: catalogId(type, url),
      name: labeled(type, rawName, url),
      url,
      readonly: true,
    });
  }
}

const LIST_ITEM_PATTERN = /^\s*-\s+(.*?)\s*<code>(https:\/\/iptv-org\.github\.io\/iptv\/[^<]+\.m3u)<\/code>\s*$/i;

function parseAreaListSection(body, sources, seen) {
  if (!body) return;
  for (const line of body.split(/\r?\n/)) {
    const match = LIST_ITEM_PATTERN.exec(line);
    if (!match) continue;

    const url = match[2].trim();
    const type = new URL(url).pathname.split("/").at(-2);
    if (EXCLUDED_AREA_TYPES.has(type)) {
      seen.add(url);
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);

    const rawName = stripFlags(match[1]).trim();
    sources.push({
      id: catalogId(type, url),
      name: labeled(type, rawName, url),
      url,
      readonly: true,
    });
  }
}

function labeled(type, rawName, url) {
  const prefix = PREFIX_BY_TYPE[type];
  const slug = slugFromUrl(url);

  let name = rawName;
  try {
    if (type === "categories") {
      const translated = CATEGORY_NAMES.get(slug);
      if (translated) name = translated;
    } else if (type === "countries") {
      const translated = regionNames.of(slug.toUpperCase());
      if (translated && translated !== slug.toUpperCase()) name = translated;
    } else if (type === "languages") {
      const translated = languageNames.of(slug);
      if (translated && translated !== slug) name = translated;
    }
  } catch {
    // 使用原始名称
  }

  return prefix ? `${prefix} · ${name}` : name;
}

function stripFlags(text) {
  return text.replace(/[\u{1F1E6}-\u{1F1FF}]{2}/gu, "").replace(/^[\s\W]+/u, "").trim();
}

function catalogId(type, url) {
  const singular = { categories: "category", countries: "country", languages: "language", regions: "region" }[type] || type;
  return `iptv-org-${singular}-${slugFromUrl(url)}`;
}

function slugFromUrl(url) {
  return new URL(url).pathname.split("/").pop().replace(/\.m3u$/i, "");
}

function decodeHtml(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'");
}

async function handleStream(req, res, requestUrl) {
  const target = parseTargetUrl(requestUrl);
  const upstream = await fetch(target, {
    headers: buildProxyHeaders(req),
    redirect: "follow",
  });

  if (!upstream.ok && upstream.status !== 206) {
    sendJson(res, upstream.status, { error: `Stream upstream returned HTTP ${upstream.status}` });
    return;
  }

  const contentType = upstream.headers.get("content-type") || inferStreamContentType(target);
  if (isPlaylist(target, contentType)) {
    const text = await upstream.text();
    const rewritten = rewriteM3u8(text, upstream.url || target, req);
    sendText(res, upstream.status, rewritten, "application/vnd.apple.mpegurl; charset=utf-8");
    return;
  }

  const headers = {
    "content-type": contentType,
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
  };

  copyHeader(upstream, headers, "content-length");
  copyHeader(upstream, headers, "content-range");
  copyHeader(upstream, headers, "accept-ranges");

  res.writeHead(upstream.status, headers);
  if (!upstream.body) {
    res.end();
    return;
  }
  streamStats.activeStreams += 1;
  pipeline(Readable.fromWeb(upstream.body), byteCounter(), res, (error) => {
    streamStats.activeStreams = Math.max(0, streamStats.activeStreams - 1);
    if (error && !res.destroyed) {
      res.destroy(error);
    }
  });
}

function byteCounter() {
  return new Transform({
    transform(chunk, _encoding, callback) {
      streamStats.bytesThisSecond += chunk.length;
      streamStats.totalBytes += chunk.length;
      callback(null, chunk);
    },
  });
}

function parseTargetUrl(requestUrl) {
  const value = requestUrl.searchParams.get("url");
  if (!value) {
    throw new Error("Missing url parameter");
  }

  let target;
  try {
    target = new URL(value);
  } catch {
    throw new Error("Invalid url parameter");
  }

  if (!["http:", "https:"].includes(target.protocol)) {
    throw new Error("Only http and https URLs are allowed");
  }

  return target.toString();
}

function buildProxyHeaders(req) {
  const headers = {
    "user-agent": userAgent(),
    accept: req.headers.accept || "*/*",
  };

  if (req.headers.range) {
    headers.range = req.headers.range;
  }

  return headers;
}

function rewriteM3u8(text, playlistUrl, req) {
  const base = new URL(playlistUrl);
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#EXT-X-KEY")) {
        return rewriteAttributeUri(line, base, req);
      }
      if (trimmed.startsWith("#")) {
        return line;
      }
      return proxiedStreamUrl(new URL(trimmed, base).toString(), req);
    })
    .join("\n");
}

function rewriteAttributeUri(line, base, req) {
  return line.replace(/URI="([^"]+)"/g, (_match, uri) => {
    const absolute = new URL(uri, base).toString();
    return `URI="${proxiedStreamUrl(absolute, req)}"`;
  });
}

function proxiedStreamUrl(target, req) {
  const origin = `${req.headers["x-forwarded-proto"] || "http"}://${req.headers.host}`;
  return `${origin}/api/stream?url=${encodeURIComponent(target)}`;
}

function isPlaylist(target, contentType) {
  const pathname = new URL(target).pathname.toLowerCase();
  const cleanType = contentType.split(";")[0].trim().toLowerCase();
  return pathname.endsWith(".m3u8") || TEXT_TYPES.has(cleanType);
}

function inferStreamContentType(target) {
  const pathname = new URL(target).pathname.toLowerCase();
  if (pathname.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
  if (pathname.endsWith(".ts")) return "video/mp2t";
  if (pathname.endsWith(".mp4")) return "video/mp4";
  if (pathname.endsWith(".m4s")) return "video/iso.segment";
  if (pathname.endsWith(".aac")) return "audio/aac";
  return "application/octet-stream";
}

function serveStatic(requestPath, res) {
  const safePath = decodeURIComponent(requestPath).replace(/^\/+/, "") || "index.html";
  const resolved = path.resolve(PUBLIC_DIR, safePath);

  if (!resolved.startsWith(PUBLIC_DIR) || !isPublicFile(resolved)) {
    sendText(res, 404, "Not found", "text/plain; charset=utf-8");
    return;
  }

  const filePath = fs.statSync(resolved).isDirectory() ? path.join(resolved, "index.html") : resolved;
  if (!fs.existsSync(filePath)) {
    sendText(res, 404, "Not found", "text/plain; charset=utf-8");
    return;
  }

  const ext = path.extname(filePath);
  res.writeHead(200, {
    "content-type": MIME_TYPES[ext] || "application/octet-stream",
    "cache-control": "no-store",
  });
  fs.createReadStream(filePath).pipe(res);
}

function isPublicFile(filePath) {
  const basename = path.basename(filePath);
  return ["index.html", "styles.css", "app.js"].includes(basename);
}

function sendJson(res, status, payload) {
  sendText(res, status, JSON.stringify(payload), "application/json; charset=utf-8");
}

function sendText(res, status, text, contentType) {
  res.writeHead(status, {
    "content-type": contentType,
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
  });
  res.end(text);
}

function copyHeader(upstream, headers, name) {
  const value = upstream.headers.get(name);
  if (value) {
    headers[name] = value;
  }
}

function userAgent() {
  return "Pulse-IPTV-Studio/1.0";
}
