(function () {
  "use strict";

  var manifestUrl = "gallery.json";
  var CACHE_KEY = "qiandqin_gallery_cache_v3";

  function normalize(entry) {
    if (!entry) return null;
    var full = entry.full || entry.url;
    if (typeof full !== "string" || !full) return null;
    /* Only allow same-site relative files or HTTPS URLs. */
    if (full.indexOf("http://") === 0) return null;
    var width = Number(entry.width);
    var height = Number(entry.height);
    if (!isFinite(width) || width <= 0) width = 1200;
    if (!isFinite(height) || height <= 0) height = 1600;
    var thumb = typeof entry.thumb === "string" && entry.thumb ? entry.thumb : full;
    return {
      full: full,
      thumb: thumb,
      width: width,
      height: height,
      title: entry.title || "照片",
      date: entry.date || "",
      alt: entry.alt || entry.title || "照片",
      lqip: typeof entry.lqip === "string" ? entry.lqip : "",
      uploaded: true,
      id: entry.id || ""
    };
  }

  function normalizeList(entries) {
    if (!Array.isArray(entries)) return [];
    return entries.map(normalize).filter(Boolean);
  }

  function readCache() {
    try {
      var raw = window.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.photos)) return null;
      var list = normalizeList(data.photos);
      return list.length ? list : null;
    } catch (error) {
      return null;
    }
  }

  function writeCache(entries) {
    try {
      var list = normalizeList(entries);
      if (!list.length) {
        window.localStorage.removeItem(CACHE_KEY);
        return [];
      }
      window.localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ v: 3, savedAt: Date.now(), photos: list })
      );
      return list;
    } catch (error) {
      return [];
    }
  }

  function clearCache() {
    try {
      window.localStorage.removeItem(CACHE_KEY);
    } catch (error) {
      /* localStorage can be unavailable in private browsing. */
    }
  }

  function load() {
    if (!window.fetch) return Promise.resolve(null);
    var timeout = new Promise(function (resolve) {
      window.setTimeout(function () {
        resolve(null);
      }, 7000);
    });

    var request = fetch(manifestUrl + "?t=" + Date.now(), {
      cache: "no-store",
      credentials: "omit"
    })
      .then(function (response) {
        if (!response.ok) throw new Error("manifest " + response.status);
        return response.json();
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.photos)) return [];
        var list = normalizeList(data.photos);
        if (list.length) writeCache(data.photos);
        else clearCache();
        return list;
      })
      .catch(function () {
        return null;
      });

    return Promise.race([request, timeout]);
  }

  window.QIANDQIN_REMOTE = {
    manifestUrl: manifestUrl,
    load: load,
    cached: readCache,
    cache: function (entries) {
      return writeCache(entries);
    },
    clear: clearCache
  };
})();
