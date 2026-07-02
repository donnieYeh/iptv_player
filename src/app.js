(function () {
  const CATEGORY_SOURCES = [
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
    ["kids", "儿童"],
    ["legislative", "议会"],
    ["lifestyle", "生活方式"],
    ["movies", "电影"],
    ["music", "音乐"],
    ["news", "新闻"],
    ["outdoor", "户外"],
    ["public", "公共"],
    ["relax", "放松"],
    ["religious", "宗教"],
    ["science", "科学"],
    ["series", "剧集"],
    ["shop", "购物"],
    ["sports", "体育"],
    ["travel", "旅行"],
    ["weather", "天气"],
    ["xxx", "成人"],
    ["undefined", "未分类"],
  ];

  const COUNTRY_SOURCES = [
    ["cn", "中国大陆"],
    ["hk", "中国香港"],
    ["mo", "中国澳门"],
    ["tw", "中国台湾"],
    ["us", "美国"],
    ["ca", "加拿大"],
    ["gb", "英国"],
    ["jp", "日本"],
    ["kr", "韩国"],
    ["sg", "新加坡"],
    ["my", "马来西亚"],
    ["th", "泰国"],
    ["in", "印度"],
    ["au", "澳大利亚"],
    ["de", "德国"],
    ["fr", "法国"],
    ["it", "意大利"],
    ["es", "西班牙"],
    ["br", "巴西"],
    ["mx", "墨西哥"],
    ["ru", "俄罗斯"],
  ];

  const LANGUAGE_SOURCES = [
    ["zho", "中文"],
    ["eng", "英语"],
    ["jpn", "日语"],
    ["kor", "韩语"],
    ["spa", "西班牙语"],
    ["fra", "法语"],
    ["deu", "德语"],
    ["ita", "意大利语"],
    ["por", "葡萄牙语"],
    ["rus", "俄语"],
    ["ara", "阿拉伯语"],
    ["hin", "印地语"],
  ];

  const DEFAULT_SOURCES = [
    source("iptv-org-index", "iptv-org 全量源", "https://iptv-org.github.io/iptv/index.m3u"),
    ...CATEGORY_SOURCES.map(([slug, label]) =>
      source(`iptv-org-category-${slug}`, `分类 · ${label}`, `https://iptv-org.github.io/iptv/categories/${slug}.m3u`),
    ),
    ...COUNTRY_SOURCES.map(([code, label]) =>
      source(`iptv-org-country-${code}`, `国家/地区 · ${label}`, `https://iptv-org.github.io/iptv/countries/${code}.m3u`),
    ),
    ...LANGUAGE_SOURCES.map(([code, label]) =>
      source(`iptv-org-language-${code}`, `语言 · ${label}`, `https://iptv-org.github.io/iptv/languages/${code}.m3u`),
    ),
  ];

  const CURATED_NAME_BY_URL = new Map([
    ...CATEGORY_SOURCES.map(([slug, label]) => [`https://iptv-org.github.io/iptv/categories/${slug}.m3u`, `分类 · ${label}`]),
    ...COUNTRY_SOURCES.map(([code, label]) => [`https://iptv-org.github.io/iptv/countries/${code}.m3u`, `国家/地区 · ${label}`]),
    ...LANGUAGE_SOURCES.map(([code, label]) => [`https://iptv-org.github.io/iptv/languages/${code}.m3u`, `语言 · ${label}`]),
  ]);

  function decorateCatalogSources(sources) {
    return sources.map((sourceItem) => {
      const curated = CURATED_NAME_BY_URL.get(sourceItem.url);
      return curated ? { ...sourceItem, name: curated } : sourceItem;
    });
  }

  const STORAGE_KEY = "pulse-iptv-state-v1";
  const MAX_RENDERED_CHANNELS = 600;

  const state = {
    sources: [],
    currentSourceId: "",
    channels: [],
    filteredChannels: [],
    activeChannel: null,
    favorites: new Set(),
    cache: {},
    hls: null,
    eventLog: [],
  };

  const els = {
    sourceSelect: document.querySelector("#sourceSelect"),
    refreshSources: document.querySelector("#refreshSources"),
    updateAllSources: document.querySelector("#updateAllSources"),
    updateSourceCatalog: document.querySelector("#updateSourceCatalog"),
    removeSource: document.querySelector("#removeSource"),
    sourceForm: document.querySelector("#sourceForm"),
    sourceName: document.querySelector("#sourceName"),
    sourceUrl: document.querySelector("#sourceUrl"),
    channelCount: document.querySelector("#channelCount"),
    favoriteCount: document.querySelector("#favoriteCount"),
    lastUpdated: document.querySelector("#lastUpdated"),
    hlsSupport: document.querySelector("#hlsSupport"),
    downloadSpeed: document.querySelector("#downloadSpeed"),
    activeStreams: document.querySelector("#activeStreams"),
    healthDot: document.querySelector("#healthDot"),
    video: document.querySelector("#video"),
    videoEmpty: document.querySelector("#videoEmpty"),
    playbackToast: document.querySelector("#playbackToast"),
    channelArt: document.querySelector("#channelArt"),
    nowGroup: document.querySelector("#nowGroup"),
    nowTitle: document.querySelector("#nowTitle"),
    nowUrl: document.querySelector("#nowUrl"),
    favoriteToggle: document.querySelector("#favoriteToggle"),
    copyStream: document.querySelector("#copyStream"),
    openStream: document.querySelector("#openStream"),
    searchInput: document.querySelector("#searchInput"),
    groupFilter: document.querySelector("#groupFilter"),
    qualityFilter: document.querySelector("#qualityFilter"),
    favoritesOnly: document.querySelector("#favoritesOnly"),
    channelList: document.querySelector("#channelList"),
    detailsList: document.querySelector("#detailsList"),
    codecGrid: document.querySelector("#codecGrid"),
    eventLog: document.querySelector("#eventLog"),
    tabs: document.querySelectorAll(".tab"),
    panels: {
      details: document.querySelector("#detailsPanel"),
      diagnostics: document.querySelector("#diagnosticsPanel"),
    },
  };

  function boot() {
    loadState();
    bindEvents();
    renderSources();
    renderCodecSupport();
    setHlsSupport();
    const cached = state.cache[state.currentSourceId];
    if (cached) {
      state.channels = cached.channels;
      logEvent(`已载入缓存源：${currentSource().name}`);
      applyFilters();
      updateStatus();
    } else {
      updateCurrentSource();
    }
    startStatsPolling();
  }

  function loadState() {
    const stored = readStorage();
    state.sources = normalizeSources(stored.sources);
    state.currentSourceId = stored.currentSourceId || state.sources[0].id;
    state.favorites = new Set(stored.favorites || []);
    state.cache = stored.cache || {};
  }

  function readStorage() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
      return {};
    }
  }

  function normalizeSources(sources) {
    const stored = Array.isArray(sources) ? sources.filter((source) => source && source.url) : [];
    const storedCustom = stored.filter((source) => !source.readonly);
    return mergeSources(DEFAULT_SOURCES, storedCustom);
  }

  function source(id, name, url) {
    return {
      id,
      name,
      url,
      readonly: true,
    };
  }

  function persist() {
    const payload = {
      sources: state.sources,
      currentSourceId: state.currentSourceId,
      favorites: [...state.favorites],
      cache: state.cache,
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (error) {
      const currentCache = state.cache[state.currentSourceId]
        ? { [state.currentSourceId]: state.cache[state.currentSourceId] }
        : {};
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...payload, cache: currentCache }));
        state.cache = currentCache;
        logEvent("本地缓存空间不足，已仅保留当前源缓存");
      } catch {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...payload, cache: {} }));
        state.cache = {};
        logEvent(`本地缓存不可用：${error.message}`);
      }
    }
  }

  function bindEvents() {
    els.sourceSelect.addEventListener("change", () => {
      state.currentSourceId = els.sourceSelect.value;
      const cached = state.cache[state.currentSourceId];
      if (cached) {
        state.channels = cached.channels;
        applyFilters();
        updateStatus();
        logEvent(`切换到缓存源：${currentSource().name}`);
      } else {
        updateCurrentSource();
      }
      persist();
    });

    els.refreshSources.addEventListener("click", updateCurrentSource);
    els.updateAllSources.addEventListener("click", updateAllSources);
    els.updateSourceCatalog.addEventListener("click", updateSourceCatalog);
    els.removeSource.addEventListener("click", removeCurrentSource);
    els.sourceForm.addEventListener("submit", addSource);
    els.searchInput.addEventListener("input", applyFilters);
    els.groupFilter.addEventListener("change", applyFilters);
    els.qualityFilter.addEventListener("change", applyFilters);
    els.favoritesOnly.addEventListener("change", applyFilters);
    els.favoriteToggle.addEventListener("click", toggleFavorite);
    els.copyStream.addEventListener("click", copyActiveStream);
    els.openStream.addEventListener("click", openActiveStream);
    els.tabs.forEach((tab) => tab.addEventListener("click", () => activateTab(tab.dataset.tab)));

    ["loadstart", "loadedmetadata", "canplay", "playing", "waiting", "stalled", "error"].forEach((eventName) => {
      els.video.addEventListener(eventName, () => {
        const suffix = eventName === "error" ? videoErrorText() : "";
        logEvent(`video:${eventName}${suffix ? ` - ${suffix}` : ""}`);
      });
    });
  }

  const SOURCE_GROUP_ORDER = ["分类", "国家/地区", "语言", "地区"];

  function renderSources() {
    const indexSources = [];
    const grouped = new Map();
    const customSources = [];

    for (const source of state.sources) {
      if (!source.readonly) {
        customSources.push(source);
        continue;
      }
      if (source.id === "iptv-org-index") {
        indexSources.push(source);
        continue;
      }
      const prefix = source.name.split(" · ")[0];
      if (!grouped.has(prefix)) grouped.set(prefix, []);
      grouped.get(prefix).push(source);
    }

    const sortByName = (a, b) => a.name.localeCompare(b.name, "zh-CN");
    const option = (source) => `<option value="${escapeHtml(source.id)}">${escapeHtml(source.name)}</option>`;
    const optgroup = (label, items) =>
      `<optgroup label="${escapeHtml(label)}">${items.sort(sortByName).map(option).join("")}</optgroup>`;

    els.sourceSelect.innerHTML = [
      indexSources.map(option).join(""),
      ...SOURCE_GROUP_ORDER.filter((label) => grouped.has(label)).map((label) => optgroup(label, grouped.get(label))),
      customSources.length ? optgroup("自定义", customSources) : "",
    ].join("");
    els.sourceSelect.value = state.currentSourceId;
  }

  async function updateCurrentSource() {
    const source = currentSource();
    if (!source) return;

    setBusy(true, `正在更新：${source.name}`);
    try {
      const channels = await fetchPlaylist(source);
      state.channels = channels;
      state.cache[source.id] = {
        channels,
        updatedAt: new Date().toISOString(),
      };
      applyFilters();
      updateStatus("good");
      persist();
      logEvent(`更新完成：${source.name}，${channels.length} 个频道`);
      toast(`已更新 ${channels.length} 个频道`);
    } catch (error) {
      updateStatus("bad");
      logEvent(`更新失败：${error.message}`);
      toast(`更新失败：${error.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function updateAllSources() {
    setBusy(true, "正在更新全部源");
    let updated = 0;
    for (const source of state.sources) {
      try {
        const channels = await fetchPlaylist(source);
        state.cache[source.id] = {
          channels,
          updatedAt: new Date().toISOString(),
        };
        updated += 1;
        logEvent(`已更新：${source.name}`);
      } catch (error) {
        logEvent(`${source.name} 更新失败：${error.message}`);
      }
    }
    const cached = state.cache[state.currentSourceId];
    state.channels = cached ? cached.channels : [];
    applyFilters();
    updateStatus(updated > 0 ? "good" : "bad");
    persist();
    setBusy(false);
    toast(`完成 ${updated}/${state.sources.length} 个源更新`);
  }

  async function updateSourceCatalog() {
    setBusy(true, "正在从 GitHub 更新源目录");
    els.updateSourceCatalog.disabled = true;
    try {
      const response = await fetch("/api/source-catalog", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const catalog = await response.json();
      if (!Array.isArray(catalog.sources) || !catalog.sources.length) {
        throw new Error("GitHub 源目录为空");
      }

      const customSources = state.sources.filter((sourceItem) => !sourceItem.readonly);
      const previousSourceId = state.currentSourceId;
      state.sources = mergeSources(decorateCatalogSources(catalog.sources), customSources);
      if (!state.sources.some((sourceItem) => sourceItem.id === previousSourceId)) {
        state.currentSourceId = state.sources[0].id;
        state.channels = state.cache[state.currentSourceId]?.channels || [];
      }

      renderSources();
      applyFilters();
      updateStatus("good");
      persist();
      logEvent(`已从 GitHub 更新源目录：${catalog.count} 个官方源`);
      toast(`已更新 ${catalog.count} 个官方源目录`);
    } catch (error) {
      updateStatus("bad");
      logEvent(`GitHub 源目录更新失败：${error.message}`);
      toast(`源目录更新失败：${error.message}`);
    } finally {
      els.updateSourceCatalog.disabled = false;
      setBusy(false);
    }
  }

  function mergeSources(readonlySources, customSources) {
    const merged = [];
    [...readonlySources, ...customSources].forEach((sourceItem) => {
      if (!sourceItem || !sourceItem.url) return;
      if (merged.some((item) => item.url === sourceItem.url)) return;
      merged.push(sourceItem);
    });
    return merged;
  }

  async function fetchPlaylist(source) {
    const response = await fetch(playlistProxyUrl(source.url), { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    const channels = parseM3U(text, source);
    if (!channels.length) {
      throw new Error("未解析到频道");
    }
    return channels;
  }

  function parseM3U(text, source) {
    const lines = text.split(/\r?\n/);
    const channels = [];
    let meta = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith("#EXTINF")) {
        meta = parseExtInf(line);
      } else if (meta && !line.startsWith("#")) {
        const idSeed = `${source.id}:${meta.name}:${line}`;
        channels.push({
          ...meta,
          id: stableId(idSeed),
          url: line,
          sourceId: source.id,
          sourceName: source.name,
          format: inferFormat(line),
          quality: inferQuality(meta.name, line),
        });
        meta = null;
      }
    }

    return channels;
  }

  function parseExtInf(line) {
    const attrs = {};
    const attrPattern = /([\w-]+)="([^"]*)"/g;
    let match;
    while ((match = attrPattern.exec(line)) !== null) {
      attrs[match[1]] = match[2];
    }

    const commaIndex = line.lastIndexOf(",");
    const name = commaIndex >= 0 ? line.slice(commaIndex + 1).trim() : attrs["tvg-name"] || "未命名频道";

    return {
      name: attrs["tvg-name"] || name || "未命名频道",
      displayName: name || attrs["tvg-name"] || "未命名频道",
      logo: attrs["tvg-logo"] || "",
      group: attrs["group-title"] || "未分组",
      tvgId: attrs["tvg-id"] || "",
      language: attrs["tvg-language"] || "",
      country: attrs["tvg-country"] || "",
    };
  }

  function stableId(value) {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
      hash = (hash << 5) - hash + value.charCodeAt(index);
      hash |= 0;
    }
    return `ch-${Math.abs(hash)}`;
  }

  function inferFormat(url) {
    const cleanUrl = url.split("?")[0].toLowerCase();
    if (cleanUrl.endsWith(".m3u8")) return "HLS / m3u8";
    if (cleanUrl.endsWith(".mpd")) return "MPEG-DASH";
    if (cleanUrl.endsWith(".ts")) return "MPEG-TS";
    if (cleanUrl.endsWith(".mp4")) return "MP4";
    return "流媒体";
  }

  function inferQuality(name, url) {
    const value = `${name} ${url}`.toLowerCase();
    return /(1080|720|fhd|hd|4k|uhd)/.test(value) ? "hd" : "sd";
  }

  function applyFilters() {
    const query = els.searchInput.value.trim().toLowerCase();
    const group = els.groupFilter.value;
    const quality = els.qualityFilter.value;
    const favoritesOnly = els.favoritesOnly.checked;

    state.filteredChannels = state.channels.filter((channel) => {
      const haystack = [
        channel.displayName,
        channel.name,
        channel.group,
        channel.country,
        channel.language,
        channel.sourceName,
        channel.format,
      ]
        .join(" ")
        .toLowerCase();
      return (
        (!query || haystack.includes(query)) &&
        (!group || channel.group === group) &&
        (!quality || channel.quality === quality) &&
        (!favoritesOnly || state.favorites.has(channel.id))
      );
    });

    renderGroupOptions();
    renderChannels();
    updateStatus();
  }

  function renderGroupOptions() {
    const selected = els.groupFilter.value;
    const groups = [...new Set(state.channels.map((channel) => channel.group || "未分组"))].sort((a, b) =>
      a.localeCompare(b, "zh-CN"),
    );
    els.groupFilter.innerHTML = `<option value="">全部分组</option>${groups
      .map((group) => `<option value="${escapeHtml(group)}">${escapeHtml(group)}</option>`)
      .join("")}`;
    els.groupFilter.value = groups.includes(selected) ? selected : "";
  }

  function renderChannels() {
    const channels = state.filteredChannels.slice(0, MAX_RENDERED_CHANNELS);
    if (!channels.length) {
      els.channelList.innerHTML = `<div class="empty-state">没有匹配的频道。更新源或调整筛选条件。</div>`;
      return;
    }

    const moreCount = state.filteredChannels.length - channels.length;
    els.channelList.innerHTML =
      channels.map(channelCardTemplate).join("") +
      (moreCount > 0 ? `<div class="empty-state">还有 ${moreCount} 个频道未显示，请继续搜索缩小范围。</div>` : "");

    els.channelList.querySelectorAll(".channel-card").forEach((card) => {
      card.addEventListener("click", () => {
        const channel = state.channels.find((item) => item.id === card.dataset.id);
        if (channel) playChannel(channel);
      });
    });
  }

  function channelCardTemplate(channel) {
    const active = state.activeChannel && state.activeChannel.id === channel.id ? " active" : "";
    return `
      <button class="channel-card${active}" type="button" role="listitem" data-id="${escapeHtml(channel.id)}">
        ${artTemplate(channel)}
        <span>
          <strong>${escapeHtml(channel.displayName)}</strong>
          <span>${escapeHtml(channel.group)} · ${escapeHtml(channel.format)}</span>
        </span>
      </button>
    `;
  }

  function artTemplate(channel) {
    if (channel.logo) {
      return `<span class="channel-art"><img src="${escapeHtml(channel.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" /></span>`;
    }
    return `<span class="channel-art">${escapeHtml(initials(channel.displayName))}</span>`;
  }

  function playChannel(channel) {
    state.activeChannel = channel;
    detachHls();
    els.videoEmpty.classList.add("hidden");
    const streamUrl = streamProxyUrl(channel.url);

    if (channel.format === "HLS / m3u8" && window.Hls && window.Hls.isSupported()) {
      state.hls = new window.Hls({
        lowLatencyMode: true,
        backBufferLength: 90,
      });
      state.hls.on(window.Hls.Events.ERROR, (_event, data) => {
        logEvent(`hls:${data.type} - ${data.details}`);
      });
      state.hls.loadSource(streamUrl);
      state.hls.attachMedia(els.video);
      logEvent(`使用 HLS.js 解码：${channel.displayName}`);
    } else {
      els.video.src = streamUrl;
      logEvent(`使用浏览器原生播放：${channel.displayName}`);
    }

    els.video.play().catch((error) => {
      logEvent(`自动播放被阻止：${error.message}`);
      toast("浏览器阻止了自动播放，请点击播放器播放");
    });

    renderNowPlaying();
    renderDetails();
    renderChannels();
    persist();
  }

  function detachHls() {
    if (state.hls) {
      state.hls.destroy();
      state.hls = null;
    }
    els.video.removeAttribute("src");
    els.video.load();
  }

  function renderNowPlaying() {
    const channel = state.activeChannel;
    if (!channel) return;
    els.nowGroup.textContent = `${channel.group} · ${channel.sourceName}`;
    els.nowTitle.textContent = channel.displayName;
    els.nowUrl.textContent = channel.url;
    els.channelArt.innerHTML = channel.logo
      ? `<img src="${escapeHtml(channel.logo)}" alt="" referrerpolicy="no-referrer" />`
      : escapeHtml(initials(channel.displayName));
    els.favoriteToggle.textContent = state.favorites.has(channel.id) ? "★" : "☆";
    els.favoriteToggle.setAttribute("aria-label", state.favorites.has(channel.id) ? "取消收藏频道" : "收藏频道");
  }

  function renderDetails() {
    const channel = state.activeChannel;
    if (!channel) return;
    els.detailsList.innerHTML = `
      <div><dt>名称</dt><dd>${escapeHtml(channel.displayName)}</dd></div>
      <div><dt>分组</dt><dd>${escapeHtml(channel.group)}</dd></div>
      <div><dt>来源</dt><dd>${escapeHtml(channel.sourceName)}</dd></div>
      <div><dt>格式</dt><dd>${escapeHtml(channel.format)}</dd></div>
      <div><dt>国家 / 语言</dt><dd>${escapeHtml(channel.country || "未标注")} / ${escapeHtml(channel.language || "未标注")}</dd></div>
      <div><dt>流地址</dt><dd>${escapeHtml(channel.url)}</dd></div>
    `;
  }

  function addSource(event) {
    event.preventDefault();
    const name = els.sourceName.value.trim();
    const url = els.sourceUrl.value.trim();
    if (!name || !url) {
      toast("请填写源名称和 M3U 地址");
      return;
    }

    const source = {
      id: `custom-${Date.now()}`,
      name,
      url,
      readonly: false,
    };
    state.sources.push(source);
    state.currentSourceId = source.id;
    els.sourceForm.reset();
    renderSources();
    persist();
    updateCurrentSource();
  }

  function removeCurrentSource() {
    const source = currentSource();
    if (!source || source.readonly) {
      toast("内置 iptv-org 源不可删除");
      return;
    }
    state.sources = state.sources.filter((item) => item.id !== source.id);
    delete state.cache[source.id];
    state.currentSourceId = state.sources[0].id;
    state.channels = state.cache[state.currentSourceId]?.channels || [];
    renderSources();
    applyFilters();
    updateStatus();
    persist();
    toast("已删除当前源");
  }

  function toggleFavorite() {
    const channel = state.activeChannel;
    if (!channel) return;
    if (state.favorites.has(channel.id)) {
      state.favorites.delete(channel.id);
    } else {
      state.favorites.add(channel.id);
    }
    renderNowPlaying();
    applyFilters();
    persist();
  }

  async function copyActiveStream() {
    if (!state.activeChannel) return;
    try {
      await navigator.clipboard.writeText(state.activeChannel.url);
      toast("已复制流地址");
    } catch {
      toast("复制失败，浏览器未授权剪贴板");
    }
  }

  function openActiveStream() {
    if (!state.activeChannel) return;
    window.open(streamProxyUrl(state.activeChannel.url), "_blank", "noopener,noreferrer");
  }

  function playlistProxyUrl(url) {
    return `/api/playlist?url=${encodeURIComponent(url)}`;
  }

  function streamProxyUrl(url) {
    return `/api/stream?url=${encodeURIComponent(url)}`;
  }

  function currentSource() {
    return state.sources.find((source) => source.id === state.currentSourceId) || state.sources[0];
  }

  function updateStatus(forcedHealth) {
    const cached = state.cache[state.currentSourceId];
    els.channelCount.textContent = state.channels.length.toLocaleString("zh-CN");
    els.favoriteCount.textContent = state.favorites.size.toLocaleString("zh-CN");
    els.lastUpdated.textContent = cached ? formatDate(cached.updatedAt) : "未更新";
    els.healthDot.className = `status-dot ${forcedHealth || (state.channels.length ? "good" : "")}`;
  }

  function setBusy(isBusy, label) {
    [els.refreshSources, els.updateAllSources, els.sourceSelect].forEach((element) => {
      element.disabled = isBusy;
    });
    if (label) toast(label);
  }

  function setHlsSupport() {
    const nativeHls = els.video.canPlayType("application/vnd.apple.mpegurl");
    const hlsJsReady = Boolean(window.Hls && window.Hls.isSupported());
    els.hlsSupport.textContent = nativeHls ? "原生" : hlsJsReady ? "HLS.js" : "受限";
    if (!window.Hls) {
      window.addEventListener("load", () => {
        const ready = Boolean(window.Hls && window.Hls.isSupported());
        els.hlsSupport.textContent = nativeHls ? "原生" : ready ? "HLS.js" : "受限";
      });
    }
  }

  function startStatsPolling() {
    updateStreamStats();
    window.setInterval(updateStreamStats, 1000);
  }

  async function updateStreamStats() {
    try {
      const response = await fetch("/api/stats", { cache: "no-store" });
      if (!response.ok) return;
      const stats = await response.json();
      els.downloadSpeed.textContent = `${formatBytes(stats.downloadBps || 0)}/s`;
      els.activeStreams.textContent = String(stats.activeStreams || 0);
    } catch {
      els.downloadSpeed.textContent = "不可用";
      els.activeStreams.textContent = "0";
    }
  }

  function renderCodecSupport() {
    const video = document.createElement("video");
    const codecs = [
      ["H.264 / MP4", 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"'],
      ["H.265 / HEVC", 'video/mp4; codecs="hev1.1.6.L93.B0"'],
      ["VP9 / WebM", 'video/webm; codecs="vp9"'],
      ["AV1 / MP4", 'video/mp4; codecs="av01.0.05M.08"'],
      ["HLS", "application/vnd.apple.mpegurl"],
    ];
    els.codecGrid.innerHTML = codecs
      .map(([label, mime]) => {
        const support = video.canPlayType(mime);
        return `<div class="codec-item"><span>${escapeHtml(label)}</span><span>${support || "需回退"}</span></div>`;
      })
      .join("");
  }

  function logEvent(message) {
    const stamp = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    state.eventLog.unshift(`${stamp} ${message}`);
    state.eventLog = state.eventLog.slice(0, 60);
    els.eventLog.innerHTML = state.eventLog.map((entry) => `<li>${escapeHtml(entry)}</li>`).join("");
  }

  function activateTab(name) {
    els.tabs.forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    Object.entries(els.panels).forEach(([key, panel]) => {
      panel.classList.toggle("active", key === name);
    });
  }

  function toast(message) {
    els.playbackToast.textContent = message;
    els.playbackToast.classList.add("show");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => els.playbackToast.classList.remove("show"), 2600);
  }

  function videoErrorText() {
    const error = els.video.error;
    if (!error) return "";
    const labels = {
      1: "用户终止",
      2: "网络错误",
      3: "解码错误",
      4: "格式不支持",
    };
    return labels[error.code] || `错误码 ${error.code}`;
  }

  function initials(name) {
    return (name || "TV").trim().slice(0, 2).toUpperCase();
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  }

  function formatBytes(bytes) {
    const units = ["B", "KB", "MB", "GB"];
    let value = Number(bytes) || 0;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex += 1;
    }
    return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  boot();
})();
