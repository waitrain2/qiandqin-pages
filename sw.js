/* qiandqin gallery 鈥?offline shell and image cache */
"use strict";

var VERSION = "qiandqin-v13";
var SHELL_CACHE = VERSION + "-shell";
var IMAGE_CACHE = VERSION + "-images";

var CORE = [
  "./",
  "./index.html",
  "./assets/css/style.css",
  "./assets/js/placeholders.js",
  "./assets/js/photos.js",
  "./assets/js/remote.js",
  "./assets/js/app.js",
  "./assets/js/manage.js"
];

function isGalleryManifest(url) {
  return /\/gallery\.json$/.test(url.pathname);
}

function cacheFirst(request, cacheName) {
  return caches.match(request).then(function (hit) {
    if (hit) return hit;
    return fetch(request).then(function (response) {
      var contentType = response && response.headers ? response.headers.get("content-type") || "" : "";
      var cacheable = response && response.ok && (contentType.indexOf("image/") === 0 || response.type === "opaque");
      if (cacheable) {
        var copy = response.clone();
        caches.open(cacheName).then(function (cache) {
          cache.put(request, copy).catch(function () {});
        }).catch(function () {});
      }
      return response;
    });
  });
}

function networkFirstManifest(request) {
  return fetch(request)
    .then(function (response) {
      if (response && response.ok) {
        var copy = response.clone();
        caches.open(SHELL_CACHE).then(function (cache) {
          cache.put("./gallery.json", copy).catch(function () {});
        }).catch(function () {});
      }
      return response;
    })
    .catch(function () {
      return caches.match("./gallery.json");
    });
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      return Promise.all(
        CORE.map(function (url) {
          return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key.indexOf("qiandqin-") === 0 && key !== SHELL_CACHE && key !== IMAGE_CACHE) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;

  var url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (isGalleryManifest(url)) {
    event.respondWith(networkFirstManifest(request));
    return;
  }

  if (request.mode === "navigate") {
    var isDocument = /\/$/.test(url.pathname) || /\/index\.html$/.test(url.pathname);
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (response && response.ok && isDocument) {
            var copy = response.clone();
            caches.open(SHELL_CACHE).then(function (cache) {
              cache.put("./index.html", copy).catch(function () {});
            }).catch(function () {});
          }
          return response;
        })
        .catch(function () {
          if (!isDocument) return Response.error();
          return caches.match("./index.html").then(function (hit) {
            return hit || caches.match("./");
          });
        })
    );
    return;
  }

  if (request.destination === "image" || /\.(?:jpe?g|png|webp|gif|svg)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request, IMAGE_CACHE));
    return;
  }

  /* Reuse shell assets immediately, refresh them for the next visit. */
  event.respondWith(
    caches.match(request).then(function (hit) {
      var network = fetch(request)
        .then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(SHELL_CACHE).then(function (cache) {
              cache.put(request, copy).catch(function () {});
            }).catch(function () {});
          }
          return response;
        })
        .catch(function () {
          return hit;
        });
      return hit || network;
    })
  );
});

