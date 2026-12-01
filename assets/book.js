// Booking in 4 steps: 1 Name, 2 Haircut, 3 Address, 4 Book (a Tue–Fri day and
// an open time straight from Ty's calendar, then Book this cut).
// The Sheet script holds the time and alerts Ty (the same type=booking write
// as before). No prices on this page. A day with no open times offers a
// window instead, and Request this time only opens Ty's Instagram DMs.
// Views (body data-at): name, service, where (steps 1–3); loading, open, empty,
// request, error (step 4, depending on the times); booked, sent (done).
(function () {
  "use strict";

  var card = window.card;
  var rules = window.BookingRules;
  var form = document.querySelector("[data-book-form]");
  var stepped = document.querySelectorAll("[data-step]");
  var note = form.querySelector("[data-service-note]");
  var dayGrid = form.querySelector("[data-day-grid]");
  var timeRow = form.querySelector("[data-time-row]");
  var bookBtn = form.querySelector("[data-book]");
  var requestBtn = form.querySelector("[data-request-send]");
  var errorEl = form.querySelector("[data-error]");
  var nextBtn = form.querySelector("[data-next]");
  var backLink = form.querySelector("[data-back]");
  var STEPS = ["name", "service", "where", "book"];
  var STEP_NAMES = ["Name", "Haircut", "Address", "Book"];
  var WORK = [2, 3, 4, 5];               // Tue–Fri
  var FIRST_HOUR = 15, LAST_HOUR = 19;   // 3–7 PM, Pacific: a cut starts by 6:30 PM
  var state = { ids: [], day: null, time: null, cfg: null, phone: false, view: "name", step: 0, times: "loading", done: "", weeks: [], week: 0 };

  // ---------- views ----------
  // show(view) records where the times are (or that we're done); paint() shows
  // the current step, or step 4's times view once the client gets there.
  function show(view) {
    if (view === "booked" || view === "sent") state.done = view;
    else state.times = view;
    paint();
  }
  function paint() {
    var view = state.done || (state.step < 3 ? STEPS[state.step] : state.times);
    state.view = view;
    document.body.setAttribute("data-at", view);
    stepped.forEach(function (el) {
      el.hidden = el.getAttribute("data-step").split(" ").indexOf(view) < 0;
    });
    var bar = document.querySelector("[data-progress]");
    bar.querySelector("[data-progress-name]").textContent = STEP_NAMES[state.step];
    bar.querySelector("[data-progress-count]").textContent = "Step " + (state.step + 1) + " of 4";
    bar.querySelectorAll("li").forEach(function (li, i) { li.className = i <= state.step ? "on" : ""; });
    ready();
  }

  // ---------- steps ----------
  function stepDone(i) {
    var y = you();
    if (i === 0) return !!(y.first && (state.phone ? y.phone : y.handle));
    if (i === 1) return state.ids.length > 0;
    if (i === 2) return !!(y.address && y.city);
    return true;
  }
  function go(step) {
    state.step = step;
    errorEl.textContent = "";
    paint();
    window.scrollTo(0, 0);
  }
  function next() {
    if (state.step < 3 && stepDone(state.step)) go(state.step + 1);
  }
  nextBtn.addEventListener("click", next);
  // Enter in a field on steps 1–3 means Next (Book this cut is the form's submit, and it's hidden there).
  form.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" || state.step > 2 || event.target.tagName !== "INPUT") return;
    event.preventDefault();
    next();
  });
  backLink.addEventListener("click", function (event) {
    if (state.step === 0) return;  // step 1: Back goes to the card
    event.preventDefault();
    go(state.step - 1);
  });

  // ---------- services ----------
  var chips = form.querySelectorAll('input[name="service"]');
  function showServices() {
    var blocked = rules.blocked(state.ids);
    chips.forEach(function (input) {
      input.checked = state.ids.indexOf(input.value) >= 0;
      input.disabled = !!blocked[input.value];
      var why = input.parentNode.querySelector("[data-why]");
      if (why) why.textContent = blocked[input.value] || "";
    });
    ready();
  }
  chips.forEach(function (input) {
    input.addEventListener("change", function () {
      var t = rules.toggle(state.ids, input.value);
      state.ids = t.ids;
      note.textContent = t.note;
      showServices();
    });
  });

  // ---------- days: Tue–Fri only, a week at a time ----------
  var hourFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" });
  function weekday(key) { return new Date(key + "T12:00:00Z").getUTCDay(); }
  function inHours(z) {
    var h = Number(hourFmt.format(new Date(z.t)));
    return h >= FIRST_HOUR && h < LAST_HOUR;
  }
  function workDays(days) {
    return (days || []).filter(function (d) { return WORK.indexOf(weekday(d.key)) >= 0; }).map(function (d) {
      return { key: d.key, dow: d.dow, date: d.date, label: d.label, status: d.status, slots: (d.slots || []).filter(inHours) };
    });
  }
  // Group into weeks: [{Tue..Fri}], keyed by that week's Tuesday.
  function toWeeks(days) {
    var weeks = [], byTue = {};
    days.forEach(function (d) {
      var ms = Date.parse(d.key + "T12:00:00Z") - (weekday(d.key) - 2) * 86400000;
      var tue = new Date(ms).toISOString().slice(0, 10);
      if (!byTue[tue]) { byTue[tue] = { tue: ms, cells: [null, null, null, null] }; weeks.push(byTue[tue]); }
      byTue[tue].cells[weekday(d.key) - 2] = d;
    });
    return weeks;
  }
  function showWeek() {
    var w = state.weeks[state.week];
    dayGrid.innerHTML = "";
    w.cells.forEach(function (d, i) {
      if (!d) {
        var gap = document.createElement("span");
        gap.className = "v2-day v2-day-gap";
        var at = new Date(w.tue + i * 86400000);
        gap.innerHTML = "<span>" + ["TUE", "WED", "THU", "FRI"][i] + "</span><b>" + at.getUTCDate() + "</b>";
        gap.setAttribute("aria-hidden", "true");
        dayGrid.appendChild(gap);
        return;
      }
      var b = document.createElement("button");
      b.type = "button";
      b.className = "v2-day" + (d.slots.length ? "" : " v2-day-none");
      b.setAttribute("data-key", d.key);
      b.setAttribute("aria-pressed", String(d.key === state.day));
      b.setAttribute("aria-label", d.label + (d.slots.length ? "" : ", nothing open"));
      b.innerHTML = "<span>" + esc(d.dow) + "</span><b>" + esc(d.date) + "</b>";
      b.addEventListener("click", function () { pickDay(d); });
      dayGrid.appendChild(b);
    });
    form.querySelector('[data-week="-1"]').disabled = state.week <= 0;
    form.querySelector('[data-week="1"]').disabled = state.week >= state.weeks.length - 1;
  }
  form.querySelectorAll("[data-week]").forEach(function (b) {
    b.addEventListener("click", function () {
      state.week = Math.max(0, Math.min(state.weeks.length - 1, state.week + Number(b.getAttribute("data-week"))));
      showWeek();
    });
  });

  function pickDay(d) {
    state.day = d.key;
    state.dayLabel = d.label;
    state.time = null;
    dayGrid.querySelectorAll("button.v2-day").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-key") === d.key));
    });
    timeRow.innerHTML = "";
    d.slots.forEach(function (z) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "v2-time";
      b.textContent = z.label;
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", function () {
        state.time = z.t;
        state.timeLabel = z.label;
        timeRow.querySelectorAll(".v2-time").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        ready();
      });
      timeRow.appendChild(b);
    });
    form.querySelector("[data-times-label]").textContent = "Open · " + d.label;
    show(d.slots.length ? "open" : "empty");
  }

  function loadTimes() {
    show("loading");
    return card.loadConfig(true).then(function (cfg) {
      state.cfg = cfg;
      setupCities(cfg.cities || []);
      // Ty paused bookings: every day is empty, so say why.
      var why = form.querySelector('[data-step="empty"]');
      if (why) why.textContent = cfg.paused ? "Booking is paused for now. " : "Nothing open this day. ";
      var days = workDays(cfg.days);
      if (!days.length) return show("error");
      state.weeks = toWeeks(days);
      var keep = days.filter(function (d) { return d.key === state.day; })[0];
      var first = keep || days.filter(function (d) { return d.slots.length; })[0] || days[0];
      state.week = state.weeks.findIndex(function (w) { return w.cells.indexOf(first) >= 0; });
      state.day = first.key;
      showWeek();
      pickDay(first);
    }, function () {
      show("error");
    });
  }
  form.querySelector("[data-retry]").addEventListener("click", loadTimes);
  form.querySelector("[data-request]").addEventListener("click", function () { show("request"); });

  // ---------- you ----------
  var swap = form.querySelector("[data-swap]");
  function usePhone(on) {
    state.phone = on;
    form.querySelector("[data-handle-field]").hidden = on;
    form.querySelector("[data-phone-field]").hidden = !on;
    swap.textContent = on ? "Have Instagram? I'll DM you instead" : "No Instagram? I can text you instead";
  }
  swap.addEventListener("click", function () {
    usePhone(!state.phone);
    (state.phone ? form.elements.phone : form.elements.handle).focus();
    ready();
  });
  var citySelect = form.querySelector("[data-city-select]");
  var cityText = form.querySelector("[data-city-text]");
  function setupCities(cities) {
    if (!cities.length || citySelect.options.length) return;
    citySelect.innerHTML = '<option value="">Pick your city</option>' + cities.map(function (c) {
      return "<option>" + c.replace(/[<&"]/g, "") + "</option>";
    }).join("");
    var want = cityText.value.trim();
    if (want && cities.indexOf(want) >= 0) citySelect.value = want;
    citySelect.hidden = false;
    cityText.hidden = true;
    ready();
  }
  function city() { return (citySelect.hidden ? cityText.value : citySelect.value).trim(); }
  function setupSpot() {
    var s = form.querySelector('input[name="setup"]:checked');
    return s ? s.value : "";
  }
  function you() {
    return {
      first: card.cleanName(form.elements.first.value),
      handle: state.phone ? "" : rules.cleanHandle(form.elements.handle.value),
      phone: state.phone ? rules.cleanPhone(form.elements.phone.value) : "",
      address: form.elements.address.value.trim(),
      city: city()
    };
  }
  function youDone(y) { return !!(y.first && (state.phone ? y.phone : y.handle) && y.address && y.city); }
  function whereLine(y) {
    var spot = setupSpot();
    return [y.address, y.city].filter(Boolean).join(", ") + (spot && !rules.unsure(spot) ? " · " + spot : "");
  }
  form.addEventListener("input", ready);
  form.addEventListener("change", ready);

  // ---------- the buttons ----------
  function windowPick() {
    var w = form.querySelector('input[name="window"]:checked');
    return w ? w.value : "";
  }
  function ready() {
    if (!bookBtn) return;
    var y = you();
    nextBtn.disabled = state.step > 2 || !stepDone(state.step);
    bookBtn.disabled = state.view !== "open" || !(state.ids.length && state.time && youDone(y));
    requestBtn.disabled = ["empty", "request"].indexOf(state.view) < 0 || !(state.ids.length && windowPick());
  }

  function fields(via) {
    var y = you();
    return {
      start: String(state.time),
      services: state.ids.join(","),
      first: y.first,
      handle: y.handle,
      phone: y.phone,
      address: y.address.slice(0, 120),
      city: y.city.slice(0, 40),
      setup: setupSpot(),
      notes: form.elements.notes.value.trim().slice(0, 200),
      ref: card.cleanName(form.elements.ref.value),
      via: via,
      website: form.elements.website.value
    };
  }

  var sending = false;
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (state.step < 3) return next();
    if (form.elements.website.value || sending || bookBtn.disabled) return;  // hidden field only bots fill in
    sending = true;
    var f = fields("form");
    bookBtn.textContent = "Sending…";
    bookBtn.disabled = true;
    errorEl.textContent = "";
    var finish = function () { sending = false; bookBtn.textContent = "Book this cut"; ready(); };
    card.send("booking", f).then(function (r) {
      finish();
      if (r && r.ok) return booked(f);
      if (r && r.reason === "taken") {
        state.time = null;
        loadTimes().then(function () { errorEl.textContent = "That time just got taken. Pick another one."; });
        return;
      }
      if (r && r.reason === "paused") return loadTimes();
      if (r && r.reason === "area") return (errorEl.textContent = "That one's outside my usual area. DM me and we'll figure it out.");
      errorEl.textContent = "That didn't go through. Check the details and try again.";
    }, function () {
      finish();
      errorEl.textContent = "No connection. Try again in a moment.";
    });
  });

  // Request this time: nothing is saved. The note is copied and Ty's DMs open.
  requestBtn.addEventListener("click", function () {
    if (requestBtn.disabled) return;
    var y = you();
    var win = windowPick();
    var what = names(state.ids);
    var where = whereLine(y);
    var message = "Hey " + card.config.nickname + "!" + (y.first ? " It's " + y.first + "." : "") +
      " Can you fit me in " + state.dayLabel + ", " + win + "? " + what + (where ? " at " + where : "") + " 💈";
    card.copyText(message);
    form.querySelector("[data-sent-what]").textContent = what;
    form.querySelector("[data-sent-when]").textContent = state.dayLabel + " · " + win;
    form.querySelector("[data-sent-where]").textContent = where;
    if (y.first || y.address) remember(fields("dm"));
    card.count("book-request");
    show("sent");
    window.scrollTo(0, 0);
    setTimeout(function () { location.href = card.config.dm; }, 900);
  });

  // ---------- You're booked ----------
  function booked(f) {
    remember(f);
    card.count("book-sent");
    form.querySelector("[data-appt-what]").textContent = names(state.ids);
    form.querySelector("[data-appt-when]").textContent = state.dayLabel + " · " + state.timeLabel;
    form.querySelector("[data-appt-where]").textContent = whereLine(you());
    form.querySelector("[data-ics]").href = ics(f);
    show("booked");
    window.scrollTo(0, 0);
  }

  function ics(f) {
    var stamp = function (ms) { return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"); };
    var cut = 90 * 60000;
    var text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//8kblends//booking//EN", "BEGIN:VEVENT",
      "UID:" + f.start + "-" + (f.handle || f.phone) + "@8kblends",
      "DTSTAMP:" + stamp(Date.now()), "DTSTART:" + stamp(Number(f.start)), "DTEND:" + stamp(Number(f.start) + cut),
      "SUMMARY:" + names(state.ids) + " with " + card.config.nickname + " (8kblends)",
      "LOCATION:" + [f.address, f.city].filter(Boolean).join("\\, "),
      "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Fresh cut in 2 hours", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    return "data:text/calendar;charset=utf-8," + encodeURIComponent(text);
  }

  // ---------- helpers ----------
  function names(ids) {
    var services = (state.cfg && state.cfg.services) || [];
    return services.filter(function (s) { return rules.normalize(ids).indexOf(s.id) >= 0; })
      .map(function (s) { return s.name; }).join(" + ");
  }
  function esc(text) {
    return String(text).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }
  function remember(f) {
    try {
      localStorage.setItem("booker", JSON.stringify({ first: f.first, handle: f.handle, phone: f.phone,
        address: f.address, city: f.city, setup: f.setup, viaPhone: state.phone }));
      if (f.handle) localStorage.setItem("bookedHandle", f.handle);
      if (f.first) localStorage.setItem("myName", f.first);
    } catch (e) { /* private mode */ }
  }
  function restore() {
    var b = null;
    try { b = JSON.parse(localStorage.getItem("booker") || "null"); } catch (e) { b = null; }
    if (card.referredBy()) form.elements.ref.value = card.referredBy();
    if (!b) return;
    form.elements.first.value = b.first || "";
    form.elements.handle.value = b.handle ? "@" + b.handle : "";
    form.elements.phone.value = b.phone ? rules.showPhone(b.phone) : "";
    form.elements.address.value = b.address || "";
    cityText.value = b.city || "";
    var setup = form.querySelector('input[name="setup"][value="' + (b.setup || "") + '"]');
    if (setup) setup.checked = true;
    usePhone(!!b.viaPhone);
  }

  restore();
  showServices();
  loadTimes();
})();
