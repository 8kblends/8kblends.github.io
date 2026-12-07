// Ty's dashboard (/ty/?d=key): what needs doing, today, this week, next week
// and the latest alerts, read from the Sheet script. Saved to the Home Screen,
// it's the app Ty opens; "Turn on alerts" makes this phone buzz (web push).
// ty.js decides when to show it (no booking in the address, not #kit).
(function () {
  "use strict";

  var card = window.card;
  var $ = function (sel) { return document.querySelector(sel); };
  var STORE = "dashKey";
  var TY_CACHE = "8kb-ty";   // shared with sw.js: what the alerts need to fetch
  var tab = "needs";
  var data = null;
  var timer;
  var wired = false;

  function store(name, value) {
    try {
      if (value === undefined) return localStorage.getItem(name) || "";
      localStorage.setItem(name, value);
    } catch (e) { /* private mode */ }
    return "";
  }

  // The private key comes in the link (?d=…) once, then lives on this phone.
  // A Home Screen app keeps its own storage, so the key also stays in its address.
  function key() {
    var fromLink = new URLSearchParams(location.search).get("d");
    if (fromLink) store(STORE, fromLink);
    return fromLink || store(STORE);
  }

  function show(name) {
    document.querySelectorAll("[data-view]").forEach(function (v) { v.hidden = v.getAttribute("data-view") !== name; });
    document.body.classList.toggle("dash-on", name === "dash");
  }

  // Links from the script are full addresses; keep them inside this app.
  function local(url) {
    var site = (card.config.site || "").replace(/\/$/, "");
    url = String(url || "/ty/");
    return site && url.indexOf(site + "/") === 0 ? url.slice(site.length) : url;
  }

  function esc(text) {
    return String(text == null ? "" : text).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  // ---------- loading ----------
  function load() {
    var k = key();
    return card.ask({ a: "dash", k: k }).then(function (d) {
      if (!d || !d.ok) { show("link"); return; }
      data = d;
      render();
      alertsCard();
    }, function () {
      $("[data-dash-updated]").textContent = "Couldn't reach the Sheet. Pull down or wait a minute.";
    });
  }

  function render() {
    var c = data.counts;
    ["needs", "today", "week", "next"].forEach(function (n) { $('[data-n="' + n + '"]').textContent = c[n]; });
    $('[data-tab="needs"]').classList.toggle("hot", c.needs > 0);
    document.querySelectorAll("[data-tab]").forEach(function (b) {
      b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === tab));
    });
    bell();
    $("[data-dash-heading]").textContent = { needs: "Overdue", today: "Today", week: "This week",
                                              next: "Next week", alerts: "Notifications" }[tab];
    $("[data-dash-list]").innerHTML = tab === "needs" ? needsList()
      : tab === "alerts" ? alertsList()
      : tab === "today" ? dayRows(data.today, "No cuts today.")
      : grouped(data[tab], tab === "week" ? "Nothing booked this week yet." : "Nothing booked next week yet.");
    $("[data-dash-updated]").textContent = "Updated " + new Date(data.now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    cards();
    money();
    if (navigator.setAppBadge) navigator.setAppBadge(c.needs).catch(function () {});
  }

  // New alerts since the bell was last opened: a number (or just a dot, with Settings → Bell number off).
  function bell() {
    var seen = Number(store("alertsSeen")) || 0;
    var fresh = (data.alerts || []).filter(function (a) { return a.t > seen; }).length;
    var dot = $("[data-dash-dot]");
    var number = data.bell !== false;
    dot.hidden = !fresh;
    dot.classList.toggle("num", number);
    dot.textContent = number && fresh ? (fresh > 9 ? "9+" : String(fresh)) : "";
    $('[data-tab="alerts"]').setAttribute("aria-label", fresh ? "Notifications, " + fresh + " new" : "Notifications");
  }

  // Paused, or hardly any open times ahead: say so at the top. (An older Sheet script sends neither.)
  function cards() {
    var known = typeof data.paused === "boolean";
    $("[data-paused-card]").hidden = !data.paused;
    $(".dash-pause").hidden = !known || data.paused;
    // v4: "Taking new clients" off (Book full): a card says so, with the way back on.
    var takingKnown = typeof data.taking === "boolean";
    $("[data-taking-card]").hidden = !takingKnown || data.taking;
    $(".dash-taking").hidden = !takingKnown || !data.taking;
    $("[data-more-none]").hidden = !$(".dash-pause").hidden || !$(".dash-taking").hidden;
    var low = !data.paused && typeof data.openDays === "number" && data.openDays < 3;
    $("[data-open-card]").hidden = !low;
    if (low) {
      $("[data-open-text]").textContent = (data.openDays ? "Only " + data.openDays + (data.openDays === 1 ? " day has" : " days have") : "No days have") +
        " open times in the next " + (data.windowDays || 10) + " days, so people can barely book. Turn on more days or hours in Open times.";
    }
  }
  document.querySelectorAll("[data-pause]").forEach(function (b) {
    b.addEventListener("click", function () {
      var on = b.getAttribute("data-pause") === "1";
      closeMore();
      if (on && !window.confirm("Pause bookings? Nobody can book until you turn them back on.")) return;
      card.send("pause", { k: key(), on: on ? "1" : "0" }).then(function (r) {
        if (!r || !r.ok) throw new Error("not saved");
        data.paused = r.paused;
        cards();
        card.toast(r.paused ? "Bookings paused" : "Bookings are back on ✓");
      }).catch(function () { card.toast("That didn't work. Try again"); });
    });
  });

  document.querySelectorAll("[data-taking]").forEach(function (b) {
    b.addEventListener("click", function () {
      var on = b.getAttribute("data-taking") === "1";
      closeMore();
      if (!on && !window.confirm("Book full? New people will see \"My book's full right now. DM me.\" Regulars can still book.")) return;
      card.send("taking", { k: key(), on: on ? "1" : "0" }).then(function (r) {
        if (!r || !r.ok) throw new Error("not saved");
        data.taking = r.taking;
        cards();
        card.toast(r.taking ? "Taking new clients ✓" : "Book full: no new clients");
      }).catch(function () { card.toast("That didn't work. Try again"); });
    });
  });

  function closeMore() { var m = $("#dash-more"); if (m && m.open) m.close(); }

  // ---------- Money (Paid mode only) ----------
  // Figures stay "••••" until Ty taps Show figures; no real figure is in the page while hidden (the Money block and
  // each booking's price in Today, This week and Next week). Kept in memory only,
  // so a reload or leaving the app hides them again. Built only from what the dashboard already gets (this week's
  // rows and their totals). KBL-8 (group earnings) can swap figures() for its own data.money.
  var figuresShown = false;
  function figures() {
    if (data.paid !== true) return null;
    var done = 0, booked = 0, cuts = 0, any = false;
    (data.week || []).forEach(function (r) {
      var t = Number(r.total);
      if (r.total === "" || r.total == null || isNaN(t)) return;
      any = true;
      if (r.status === "Done") { done += t; cuts++; }
      else if (r.status === "Confirmed") booked += t;
    });
    return any ? { collected: done, booked: booked, cuts: cuts } : null;
  }
  function money() {
    var box = $("[data-money]");
    var m = data && figures();
    box.hidden = !m;
    if (!m) { figuresShown = false; return; }
    var btn = $("[data-money-show]");
    btn.textContent = figuresShown ? "Hide figures" : "Show figures";
    btn.setAttribute("aria-pressed", String(figuresShown));
    $("[data-money-line]").textContent = figuresShown ? "$" + m.collected + " collected" : "••••";
    $("[data-money-sub]").textContent = figuresShown ? "$" + m.booked + " still booked · " + m.cuts + (m.cuts === 1 ? " cut" : " cuts") + " done" : "";
  }
  function hideFigures() { if (figuresShown) { figuresShown = false; if (data) render(); } }
  $("[data-money-show]").addEventListener("click", function () { figuresShown = !figuresShown; if (data) render(); });
  window.addEventListener("pagehide", hideFigures);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") hideFigures(); });

  // ---------- Overdue: Answer (Ty decides) and Send (texts to send), one plain instruction and one button each ----------
  var SEND_BTN = { sendConfirm: "Send", sendReminder: "Remind", notComing: "Nudge", askAddress: "Ask", bookNext: "Text", nextCut: "Ask" };
  function when(sub) {   // "Mon, Oct 26 · 4:30 PM · Haircut" → "Mon 4:30 PM", "Haircut · Oct 26"
    var parts = String(sub || "").split(" · ");
    var day = (parts[0] || "").split(", ");
    return { at: day[0] + (parts[1] ? " " + parts[1] : ""), rest: parts.slice(2).concat(day[1] ? [day[1]] : []).join(" · ") };
  }
  function task(n, i) {
    var url = local(n.url);
    var title = n.title, sub = n.sub, btn = SEND_BTN[n.kind] || "Open", href = url, menu = false;
    if (n.kind === "confirm") {
      var w = when(n.sub), name = String(n.title).replace(/ is waiting$/, "");
      title = "Confirm " + name + "'s cut, " + w.at;
      sub = w.rest;
      btn = "Confirm";
      href = url + "&do=confirm";
      menu = true;
    } else if (n.kind === "timeRequest") {
      btn = "Pick time";
      menu = true;
    }
    return '<div class="dash-task" data-kind="' + esc(n.kind) + '"><a class="dash-row task" href="' + esc(url) + '"><span class="dash-main"><b>' +
      esc(title) + "</b><small>" + esc(sub) + '</small></span></a><a class="btn btn-primary dash-act" href="' + esc(href) + '">' + esc(btn) + "</a>" +
      (menu ? '<button class="dash-more-btn" type="button" data-menu="' + i + '" aria-label="More for ' + esc(title) + '">···</button>' : "") + "</div>";
  }
  function needsList() {
    if (!data.needs.length) return '<p class="dash-empty">All caught up ✓</p>';
    var answer = [], send = [];
    data.needs.forEach(function (n, i) { (SEND_BTN[n.kind] ? send : answer).push(task(n, i)); });
    var group = function (label, aside, rows) {
      return rows.length ? '<p class="dash-group"><b>' + label + " · " + rows.length + "</b><span>" + aside + "</span></p>" + rows.join("") : "";
    };
    return group("Answer", "Waiting on you", answer) + group("Send", "Texts to send", send);
  }
  // ··· on a row: Change time and Can't do it for that booking.
  function openMenu(n) {
    var sheet = $("#dash-row-menu");
    var name = String(n.title).replace(/ is waiting$| asked for a time$/, "");
    var url = local(n.url).replace(/&do=[a-z]+$/, "");
    $("[data-row-title]").textContent = n.kind === "confirm" ? "Confirm " + name + "'s cut, " + when(n.sub).at : n.title;
    $("[data-row-sub]").textContent = n.sub;
    var move = $("[data-row-move]");
    move.hidden = n.kind !== "confirm";
    move.setAttribute("href", url + "&do=move");
    $("[data-row-move-sub]").textContent = "Pick a new time and text " + name;
    $("[data-row-cant]").setAttribute("href", url + "&do=cant");
    $("[data-row-cant-sub]").textContent = "Tell " + name + " you can't make it";
    if (typeof sheet.showModal === "function") sheet.showModal(); else sheet.setAttribute("open", "");
  }

  var STATUS = { Requested: ["wait", "Waiting on you"], Confirmed: ["ok", "Confirmed"], Done: ["done", "Done"], "No-show": ["off", "No-show"] };
  function row(r) {
    var st = r.manual ? ["hand", "Added by hand"] : r.request && r.status === "Requested" ? ["wait", "Time request"] : r.coming && r.status === "Confirmed" ? ["ok", "Coming 👍"] : STATUS[r.status] || ["off", r.status];
    var bits = [r.city || r.where];
    if (r.drive !== "") bits.push((r.far ? "⚠ " : "") + r.drive + " min");
    if (r.ask) bits.push('<span class="dash-ask">ask where to set up</span>');
    else if (r.setup) bits.push(esc(r.setup));
    var inner = '<span class="dash-time">' + esc(r.time) + '</span><span class="dash-main"><b>' + esc(r.name) +
      (r.what ? " · " + esc(r.what) : "") + (figuresShown && r.total !== "" && r.total != null ? " · $" + esc(r.total) : "") + "</b><small>" +
      bits.filter(Boolean).map(function (b, i) { return i === 0 ? esc(b) : b; }).join(" · ") + '</small></span><span class="dash-pill ' +
      st[0] + '">' + esc(st[1]) + "</span>";
    var line = r.url ? '<a class="dash-row" href="' + esc(local(r.url)) + '">' + inner + "</a>" : '<div class="dash-row">' + inner + "</div>";
    // The night before: Remind opens the share sheet with the message; once sent it stops asking.
    // Copied (no share sheet): nothing is logged until Ty taps I sent it.
    if (r.remind) {
      line += r.reminded ? '<p class="dash-reminded">✓ Reminder sent</p>'
        : r.copied ? '<button class="btn btn-soft dash-remind" type="button" data-remind-sent="' + esc(r.id) + '">I sent it</button>'
        : '<button class="btn btn-soft dash-remind" type="button" data-remind="' + esc(r.id) + '">Remind ' + esc(r.name) + "</button>";
    }
    return line;
  }
  $("[data-dash-list]").addEventListener("click", function (event) {
    var more = event.target.closest("[data-menu]");
    if (more && data) { var n = data.needs[Number(more.getAttribute("data-menu"))]; if (n) openMenu(n); return; }
    var button = event.target.closest("[data-remind], [data-remind-sent]");
    if (!button || !data) return;
    var id = button.getAttribute("data-remind") || button.getAttribute("data-remind-sent");
    var rows = ["today", "week", "next"].reduce(function (all, k) { return all.concat(data[k] || []); }, []);
    var r = rows.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    var each = function (fn) { rows.forEach(function (x) { if (x.id === r.id) fn(x); }); };
    // Logged only when it really went out: the share sheet sent it, or Ty taps I sent it after pasting.
    var sent = function () {
      var u = new URL(r.url, location.href).searchParams;
      card.ask({ a: "sent", b: u.get("b"), k: u.get("k"), m: "remind" }).catch(function () {});
      each(function (x) { x.reminded = true; x.copied = false; });
      data.needs = data.needs.filter(function (n) { return !(n.kind === "sendReminder" && n.id === r.id); });
      data.counts.needs = data.needs.length;
      render();
      card.toast("Reminder sent ✓");
    };
    if (button.hasAttribute("data-remind-sent")) { sent(); return; }
    card.shareText(r.remind).then(function (how) {
      if (how === "shared") { sent(); return; }
      if (how === "copy-failed") { card.toast("Couldn't copy. Open the appointment to copy it"); return; }
      each(function (x) { x.copied = true; });
      render();
      card.toast("Copied. Paste it in Messages or Instagram, then tap I sent it");
    }, function () { /* closed without sending */ });
  });
  function dayRows(rows, empty) {
    return rows.length ? rows.map(row).join("") : '<p class="dash-empty">' + empty + "</p>";
  }
  function grouped(rows, empty) {
    if (!rows.length) return '<p class="dash-empty">' + empty + "</p>";
    var out = "", day = "";
    rows.forEach(function (r) {
      if (r.day !== day) {
        day = r.day;
        var n = rows.filter(function (x) { return x.day === day; }).length;
        out += '<p class="dash-day">' + esc(r.dayLabel) + " · " + n + (n === 1 ? " cut" : " cuts") + "</p>";
      }
      out += row(r);
    });
    return out;
  }
  function alertsList() {
    store("alertsSeen", String(Date.now()));
    bell();
    var list = data.alerts || [];
    if (!list.length) return '<p class="dash-empty">No alerts yet.</p>';
    return list.map(function (a) {
      var when = new Date(a.t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
      return '<a class="dash-row note" href="' + esc(local(a.url)) + '"><span class="dash-main"><b>' + esc(a.title) +
             "</b><small>" + esc(a.message) + '</small></span><span class="dash-when">' + esc(when) + "</span></a>";
    }).join("");
  }

  document.querySelectorAll("[data-tab]").forEach(function (b) {
    b.addEventListener("click", function () {
      tab = b.getAttribute("data-tab") === tab && tab === "alerts" ? "needs" : b.getAttribute("data-tab");
      if (data) render();
    });
  });

  // ---------- alerts on this phone ----------
  function isIOS() {
    return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  function installed() {
    return navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  }
  function canPush() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  }
  function roles() {
    return Array.prototype.filter.call(document.querySelectorAll("[data-alerts-roles] input"), function (i) { return i.checked; })
      .map(function (i) { return i.value; });
  }

  // One line ("Alerts are off for this page" · Turn on · ×); Turn on opens the same boxes and button as before.
  // × hides it until the page is opened again.
  var bannerClosed = false;
  function bannerLine(line, button) {
    $("[data-alerts-line]").textContent = line;
    $("[data-alerts-open]").textContent = button;
  }
  $("[data-alerts-open]").addEventListener("click", function () {
    var more = $("[data-alerts-more]");
    more.hidden = !more.hidden;
    this.setAttribute("aria-expanded", String(!more.hidden));
  });
  $("[data-alerts-close]").addEventListener("click", function () { bannerClosed = true; $("[data-alerts-card]").hidden = true; });

  function alertsCard() {
    var box = $("[data-alerts-card]");
    var text = $("[data-alerts-text]");
    var on = store("alertsRoles");
    if (bannerClosed) { box.hidden = true; return; }
    if (!canPush()) {
      bannerLine(isIOS() && !installed() ? "Alerts need the Home Screen app" : "This browser can't show alerts", "How");
      box.hidden = false;
      $("[data-alerts-roles]").hidden = true;
      $("[data-alerts-on]").hidden = true;
      text.textContent = isIOS() && !installed()
        ? "To get alerts on iPhone: tap Share, then Add to Home Screen, then open 8kblends from your Home Screen."
        : "This browser can't show alerts. Open this page in Chrome or Safari.";
      return;
    }
    if (on && Notification.permission === "granted") { box.hidden = true; return; }
    bannerLine(Notification.permission === "denied" ? "Alerts are blocked for this page" : "Alerts are off for this page",
               Notification.permission === "denied" ? "Fix" : "Turn on");
    box.hidden = false;
    $("[data-alerts-roles]").hidden = false;
    $("[data-alerts-on]").hidden = false;
    text.textContent = Notification.permission === "denied"
      ? "Alerts are blocked for this page. Allow them in the phone's Settings, then tap below."
      : "Turn on alerts so this phone buzzes for new requests and reminders.";
  }

  function b64ToBytes(b64) {
    var s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function label() {
    return (isIOS() ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : "Browser") + " · " + roles().join(" + ");
  }

  $("[data-alerts-on]").addEventListener("click", function () {
    var btn = this;
    var picked = roles();
    if (!picked.length) { card.toast("Tick at least one box"); return; }
    btn.textContent = "Turning on…";
    Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") throw new Error("blocked");
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      return reg.pushManager.getSubscription().then(function (old) {
        return old || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(data.vapid) });
      });
    }).then(function (sub) {
      return card.send("device", { k: key(), endpoint: sub.endpoint, roles: picked.join(","), label: label() });
    }).then(function (r) {
      if (!r || !r.ok) throw new Error("not saved");
      store("alertsRoles", picked.join(","));
      return caches.open(TY_CACHE).then(function (c) {
        return c.put("/__ty/config", new Response(JSON.stringify({
          endpoint: card.config.endpoint, key: key(), roles: picked, last: Date.now()
        })));
      });
    }).then(function () {
      card.toast("Alerts are on ✓");
      alertsCard();
    }).catch(function (e) {
      card.toast(e.message === "blocked" ? "Alerts are blocked. Allow them in Settings" : "That didn't work. Try again");
      alertsCard();
    }).then(function () { btn.textContent = "Turn on alerts"; });
  });

  // A push that arrives while the dashboard is open refreshes it.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", function (e) { if (e.data === "refresh") load(); });
  }

  // ---------- Open times: Ty's usual week (Sheet script v5, the Hours tab) ----------
  // Each day on or off with its own hours; starts are 2 hours apart and the whole cut has to fit before the end.
  // Nothing is saved until Save my usual week (or Save this day). An older Sheet script: say so, offer the calendar.
  var DAYS = { Sun: "Sunday", Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday" };
  var hrs = null;          // what the script sent: { week, dates, cap, cut, gap }
  var one = { on: false, start: "4:30 PM", end: "9:00 PM" };
  var picking = null;      // { row, field, chosen }
  var savedOn = {};        // which days were on when last loaded or saved
  function keepSaved() { savedOn = {}; hrs.week.forEach(function (d) { savedOn[d.day] = d.on; }); }
  // Turning a day off never cancels a booking. Say so first: "You have 1 cut booked Tue, Dec 8. It stays booked."
  function stillBooked(list) {
    if (!list.length) return "";
    var n = list.reduce(function (a, x) { return a + x.n; }, 0);
    var days = list.map(function (x) { return x.label; });
    return "You have " + n + (n === 1 ? " cut" : " cuts") + " booked " + (days.length > 2 ? days.slice(0, -1).join(", ") + " and " + days.at(-1)
      : days.join(" and ")) + ". " + (n === 1 ? "It stays" : "They stay") + " booked.";
  }
  function mins(label) {
    var m = String(label || "").match(/^(\d{1,2}):(\d{2})\s*([AP]M)$/i);
    return m ? (Number(m[1]) % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + Number(m[2]) : -1;
  }
  function clock(m) {
    var h = Math.floor(m / 60), mm = m % 60;
    return (h % 12 || 12) + ":" + (mm < 10 ? "0" : "") + mm + " " + (h < 12 ? "AM" : "PM");
  }
  function fit(start, end) {
    var a = mins(start), b = mins(end), starts = [];
    for (var t = a; a >= 0 && t + hrs.cut <= b; t += hrs.gap) starts.push(t);
    if (!starts.length) return { n: 0, text: "No cuts fit. Make the end later." };
    var n = Math.min(starts.length, hrs.cap);
    return { n: n, text: n + (n === 1 ? " cut" : " cuts") + " · last starts " + clock(starts[n - 1]) +
             (starts.length > n ? " (" + starts.length + " would fit)" : "") };
  }
  function times(row, attr, i) {
    return '<div class="hours-times"><button class="hours-chip" type="button" ' + attr + '="' + i + ':start" aria-label="Start time, ' + esc(row.start) + '">' +
      esc(row.start) + '</button><span>to</span><button class="hours-chip" type="button" ' + attr + '="' + i + ':end" aria-label="End time, ' + esc(row.end) + '">' +
      esc(row.end) + "</button></div>";
  }
  function renderHours() {
    $("[data-hours-week]").innerHTML = hrs.week.map(function (d, i) {
      var name = DAYS[d.day] || d.day;
      return '<div class="hours-day' + (d.on ? " on" : "") + '"><div class="hours-day-main"><b>' + name + "</b>" +
        (d.on ? times(d, "data-hours-time", i) + '<p class="hours-fit">' + esc(fit(d.start, d.end).text) + "</p>" : '<p class="hours-closed">Closed</p>') +
        '</div><button class="hours-switch" type="button" role="switch" aria-checked="' + d.on + '" aria-label="' + name + ' open" data-hours-on="' + i + '"><i></i></button></div>';
    }).join("");
    $("[data-one-times]").hidden = !one.on;
    $("[data-one-time=start]").textContent = one.start;
    $("[data-one-time=end]").textContent = one.end;
    $("[data-one-fit]").textContent = fit(one.start, one.end).text;
    document.querySelectorAll("[data-one-mode]").forEach(function (b) {
      b.setAttribute("aria-checked", String((b.getAttribute("data-one-mode") === "open") === one.on));
    });
    $("[data-one-list]").innerHTML = hrs.dates.map(function (x) {
      return '<li><span><b>' + esc(x.label) + "</b> · " + (x.on ? "Open " + esc(x.start) + "–" + esc(x.end) : "Closed") +
        '</span><button class="hours-remove" type="button" data-one-remove="' + esc(x.date) + '" aria-label="Remove ' + esc(x.label) + '">Remove</button></li>';
    }).join("");
  }
  function hoursMsg(text, calendar) {
    var m = $("[data-hours-msg]");
    m.hidden = !text;
    m.textContent = text || "";
    $("[data-hours-cal]").hidden = !calendar;
    $("[data-hours-body]").hidden = !!text;
  }
  function ymd(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function openHours() {
    if (!key()) { show("link"); return; }
    show("hours");
    hoursMsg("Loading…");
    var date = $("[data-one-date]");
    date.min = ymd(Date.now() + 864e5);
    date.max = ymd(Date.now() + 60 * 864e5);
    card.ask({ a: "hours", k: key() }).then(function (r) {
      if (!r || !r.ok || !(r.v >= 5) || !r.week) throw new Error("old");
      hrs = r;
      hrs.booked = hrs.booked || [];
      keepSaved();
      hoursMsg("");
      renderHours();
    }).catch(function () {
      hoursMsg("Open times needs the new Sheet script. Until then, add \"Open\" on the 8kblends Google Calendar.", true);
    });
  }
  function hoursSaved(r, toast) {
    if (r && r.ok && r.week) { hrs = r; hrs.booked = hrs.booked || []; keepSaved(); renderHours(); card.toast(toast); return; }
    var name = r && r.day ? (DAYS[r.day] || r.day) + ": " : "";
    card.toast(r && r.reason === "none-on" ? "Turn at least one day on. For a break, use Pause bookings under More"
      : r && r.reason === "hours" ? name + "no cuts fit those hours. Make the end later"
      : r && r.reason === "date" ? "Pick a day from tomorrow to 60 days out"
      : "That didn't save. Try again");
  }

  $("[data-hours-week]").addEventListener("click", function (e) {
    var sw = e.target.closest("[data-hours-on]");
    if (sw) {
      var d = hrs.week[Number(sw.getAttribute("data-hours-on"))];
      d.on = !d.on;
      if (d.on && (mins(d.start) < 0 || mins(d.end) < 0)) { d.start = "4:30 PM"; d.end = "9:00 PM"; }
      renderHours();
      return;
    }
    var chip = e.target.closest("[data-hours-time]");
    if (chip) {
      var parts = chip.getAttribute("data-hours-time").split(":");
      var row = hrs.week[Number(parts[0])];
      openPicker(row, parts[1], DAYS[row.day]);
    }
  });
  document.querySelectorAll("[data-one-time]").forEach(function (b) {
    b.addEventListener("click", function () { openPicker(one, b.getAttribute("data-one-time"), "Just one day"); });
  });
  document.querySelectorAll("[data-one-mode]").forEach(function (b) {
    b.addEventListener("click", function () { one.on = b.getAttribute("data-one-mode") === "open"; renderHours(); });
  });

  // The picker: every 30 minutes, 6:00 AM to 11:30 PM. Done keeps the one tapped.
  function openPicker(row, field, dayName) {
    picking = { row: row, field: field, chosen: row[field] };
    $("[data-hp-title]").textContent = field === "start" ? "Start time" : "End time";
    $("[data-hp-day]").textContent = dayName;
    var out = "";
    for (var m = 6 * 60; m <= 23 * 60 + 30; m += 30) {
      var label = clock(m);
      out += '<button class="hours-opt" type="button" data-hp="' + label + '" aria-pressed="' + (label === row[field]) + '">' + label + "</button>";
    }
    $("[data-hp-chips]").innerHTML = out;
    var sheet = $("#hours-pick");
    if (typeof sheet.showModal === "function") sheet.showModal(); else sheet.setAttribute("open", "");
    var on = $('[data-hp-chips] [aria-pressed="true"]');
    if (on) { on.focus(); if (on.scrollIntoView) on.scrollIntoView({ block: "center" }); }
  }
  $("[data-hp-chips]").addEventListener("click", function (e) {
    var b = e.target.closest("[data-hp]");
    if (!b || !picking) return;
    picking.chosen = b.getAttribute("data-hp");
    document.querySelectorAll("[data-hp]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
  });
  $("[data-hp-done]").addEventListener("click", function () {
    if (picking) picking.row[picking.field] = picking.chosen;
    picking = null;
    $("#hours-pick").close();
    renderHours();
  });

  $("[data-hours-save]").addEventListener("click", function () {
    var on = hrs.week.filter(function (d) { return d.on; });
    if (!on.length) { card.toast("Turn at least one day on. For a break, use Pause bookings under More"); return; }
    var bad = on.filter(function (d) { return !fit(d.start, d.end).n; })[0];
    if (bad) { card.toast(DAYS[bad.day] + ": no cuts fit those hours. Make the end later"); return; }
    var opened = hrs.dates.filter(function (x) { return x.on; }).map(function (x) { return x.date; });
    var warn = stillBooked(hrs.booked.filter(function (x) {
      var d = hrs.week.filter(function (w) { return w.day === x.dow; })[0];
      return d && savedOn[d.day] && !d.on && opened.indexOf(x.date) < 0;
    }));
    if (warn && !window.confirm(warn + "\n\nSave your usual week?")) return;
    var btn = this;
    btn.disabled = true;
    card.send("hours", { k: key(), week: JSON.stringify(hrs.week.map(function (d) { return { day: d.day, on: d.on, start: d.start, end: d.end }; })) })
      .then(function (r) { hoursSaved(r, "Saved ✓ Friends see these hours now"); }, function () { hoursSaved(null); })
      .then(function () { btn.disabled = false; });
  });
  $("[data-one-save]").addEventListener("click", function () {
    var date = $("[data-one-date]").value;
    if (!date) { card.toast("Pick the day first"); return; }
    if (one.on && !fit(one.start, one.end).n) { card.toast("No cuts fit those hours. Make the end later"); return; }
    var warn = one.on ? "" : stillBooked(hrs.booked.filter(function (x) { return x.date === date; }));
    if (warn && !window.confirm(warn + "\n\nClose that day?")) return;
    card.send("hours-day", { k: key(), date: date, on: one.on ? "1" : "0", start: one.start, end: one.end })
      .then(function (r) { hoursSaved(r, one.on ? "Saved ✓ That day is open" : "Saved ✓ That day is closed"); }, function () { hoursSaved(null); });
  });
  $("[data-one-list]").addEventListener("click", function (e) {
    var b = e.target.closest("[data-one-remove]");
    if (!b) return;
    card.send("hours-day", { k: key(), date: b.getAttribute("data-one-remove"), remove: "1" })
      .then(function (r) { hoursSaved(r, "Removed ✓ That day is back to your usual week"); }, function () { hoursSaved(null); });
  });
  // The bottom bar's Open times and the gold "Add open times" card both open the screen in place.
  document.querySelectorAll("[data-open-hours]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      history.pushState(null, "", "#hours");
      openHours();
    });
  });
  $("[data-hours-back]").addEventListener("click", function (e) {
    e.preventDefault();
    history.replaceState(null, "", location.pathname + location.search);
    window.TyDash.open();
  });

  // ---------- the link screen (no key on this phone yet) ----------
  $("[data-link-form]").addEventListener("submit", function (e) {
    e.preventDefault();
    var m = String(e.target.elements.link.value).match(/[?&]d=([A-Za-z0-9]+)/);
    if (!m) { card.toast("That isn't the dashboard link"); return; }
    location.href = "/ty/?d=" + m[1];
  });

  window.TyDash = {
    // Ty's page: show the dashboard (or the link screen) and keep it fresh.
    open: function () {
      if (!key()) { show("link"); return; }
      show("dash");
      load();
      clearInterval(timer);
      timer = setInterval(function () { if (document.visibilityState === "visible") load(); }, 60000);
      if (!wired) document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && !$('[data-view="dash"]').hidden) load(); });
      wired = true;   // back from Open times calls open() again: one listener is enough
    },
    // The appointment page's way back, when this phone has a dashboard.
    hours: openHours,
    backLink: function () { return key() ? "/ty/?d=" + key() : ""; },
    local: local
  };
})();
