// Booking in 4 steps, city first (Corey, Dec 2): 1 City, 2 Day and time (a Tue–Fri day and one of the two fixed
// starts, 4:30 or 6:30 PM, when Ty's calendar has it open; a taken one shows but can't be tapped), 3 Before you
// book (one tap, "I agree"), 4 Your info (name, contact, address, + Beard, then an optional Who sent you?). Book this cut holds the time
// and alerts Ty (type=booking); the friend then waits for Ty to confirm. A haircut is the default; the toggle adds
// the beard. The street address is optional on step 4 ("Add it later" skips it in one tap; Ty's confirmation then
// asks for it), with an unticked "Save my info for next time". "Request a time" (a small link under
// the times, and where "Somewhere else" goes) picks a day and window instead; step 4 then says Request this time,
// which sends it to Ty's dashboard (type=window, no time held) and shows "Sent to Ty"; if that fails, DM me instead.
// Views (body data-at): city; loading, open, empty, request, error (step 2); check; you; booked, sent (done).
(function () {
  "use strict";

  var card = window.card;
  var rules = window.BookingRules;
  var form = document.querySelector("[data-book-form]");
  var stepped = document.querySelectorAll("[data-step]");
  var dayGrid = form.querySelector("[data-day-grid]");
  var timeRow = form.querySelector("[data-time-row]");
  var bookBtn = form.querySelector("[data-book]");
  var requestBtn = form.querySelector("[data-request-send]");
  var errorEl = form.querySelector("[data-error]");
  var nextBtn = form.querySelector("[data-next]");
  var backLink = form.querySelector("[data-back]");
  var STEP_NAMES = ["City", "Day and time", "Before you book", "Your info"];
  var WORK = [2, 3, 4, 5];                     // Tue–Fri (no Mondays)
  var DOW = ["TUE", "WED", "THU", "FRI"];
  var STARTS = ["4:30 PM", "6:30 PM"];         // the only times a friend can book (the script sends just these)
  // The city step's price line and the + Beard toggle (Paid mode only): a $65 haircut, $75 with the beard,
  // travel included in every city (Corey, Dec 5 4:24 PM: one all-in price).
  var HAIRCUT_CASH = 65;
  var BEARD_CASH = 10;
  function cashAmount() { return "$" + (HAIRCUT_CASH + (beard() ? BEARD_CASH : 0)); }
  var check = form.querySelector("[data-check]");
  var gotit = form.querySelector("[data-gotit]");
  var hint = form.querySelector("[data-check-hint]");
  var beardBox = form.querySelector("[data-beard]");
  var cityText = form.querySelector("[data-city-text]");
  var dmLink = form.querySelector("[data-request-dm]");
  var dmNote = "";
  var state = { day: null, time: null, cfg: null, phone: false, view: "city", step: 0, times: "loading", done: "",
                weeks: [], week: 0, request: false, filling: false, saved: "", returning: false, addrLater: false };

  // ---------- views ----------
  // show(view) records where the times are (or that we're done); paint() shows the current step, or on step 2
  // the times view (or the Request a time window picker).
  function show(view) {
    if (view === "booked" || view === "sent") state.done = view;
    else state.times = view;
    paint();
  }
  function timesView() {
    if (state.request && (state.times === "open" || state.times === "empty")) return "request";
    return state.times;
  }
  function paint() {
    var view = state.done || [null, null, "check", "you"][state.step] || (state.step === 0 ? "city" : timesView());
    state.view = view;
    document.body.setAttribute("data-at", view);
    stepped.forEach(function (el) {
      el.hidden = el.getAttribute("data-step").split(" ").indexOf(view) < 0;
    });
    dmLink.hidden = view !== "you" || !dmNote;   // DM me shows only after a request fails to send
    if (view === "you") {
      bookBtn.hidden = state.request;
      requestBtn.hidden = !state.request;
    }
    form.querySelector("[data-else-field]").hidden = !elsewhere();
    form.querySelector("[data-times-back]").hidden = elsewhere();
    var bar = document.querySelector("[data-progress]");
    bar.querySelector("[data-progress-name]").textContent = STEP_NAMES[state.step];
    bar.querySelector("[data-progress-count]").textContent = "Step " + (state.step + 1) + " of 4";
    bar.querySelectorAll("li").forEach(function (li, i) { li.className = i <= state.step ? "on" : ""; });
    ready();
  }

  // ---------- steps ----------
  function gotIt() { return gotit.getAttribute("aria-pressed") === "true"; }
  // One tap confirms all 4 lines; a second tap takes it back (it's a toggle, aria-pressed).
  // I agree (Corey, Dec 7): the 4 checks fill one after another (v2.css: FILL_MS each, STAGGER_MS apart, in the
  // Book this cut red); only when the last one is done does Next turn solid and take focus. Reduced motion: instant.
  var FILL_MS = 420, STAGGER_MS = 380, fillTimer = null;
  function reduced() { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
  function setGotIt(on) {
    clearTimeout(fillTimer);
    gotit.setAttribute("aria-pressed", String(on));
    gotit.querySelector("[data-gotit-label]").textContent = "I agree";   // after the tap the CSS adds the ✓: "✓ I agree"
    check.classList.toggle("v2-ok", on);
    state.filling = on && !reduced();
    if (!on) return;
    var filled = function () {
      state.filling = false;
      ready();
      if (state.step === 2 && gotIt()) nextBtn.focus();
    };
    if (state.filling) fillTimer = setTimeout(filled, 3 * STAGGER_MS + FILL_MS + 60); else filled();   // 1,620ms: just after the last fill ends
  }
  function cityPick() {
    var c = form.querySelector('input[name="city"]:checked');
    return c ? c.value : "";
  }
  function elsewhere() { return cityPick() === "else"; }
  function city() { return (elsewhere() ? cityText.value : cityPick()).trim(); }
  function windowPick() {
    var w = form.querySelector('input[name="window"]:checked');
    return w ? w.value : "";
  }
  function beard() { return !!beardBox.checked; }
  function services() { return beard() ? ["haircut", "beard"] : ["haircut"]; }
  // The first thing still missing on the step, in page order. Step 3: I agree. Step 4: name, Instagram (or phone).
  // Who sent you? is optional (Ty's test, Dec 6): it never locks Book this cut.
  function firstGap() {
    var y = you();
    if (state.step === 2) return gotIt() ? null : gotit;
    if (state.step !== 3) return null;
    if (!y.first) return form.elements.first;
    if (!(state.phone ? y.phone : y.handle)) return state.phone ? form.elements.phone : form.elements.handle;
    return null;
  }
  function gapHint(gap) {
    if (gap === gotit) return "Tap I agree to keep going.";
    return state.phone ? "Add your name and phone." : "Add your name and Instagram or phone.";
  }
  // Tapping a locked button: scroll to the first gap, outline it, one line under the button. No modal, no shake.
  function showGap() {
    var gap = firstGap();
    if (!gap) return;
    hint.textContent = gapHint(gap);
    hint.hidden = false;
    form.querySelectorAll(".v2-gap").forEach(function (g) { g.classList.remove("v2-gap"); });
    gap.classList.add("v2-gap");
    gap.scrollIntoView({ block: "center", behavior: "smooth" });
    if (gap.tagName === "INPUT" || gap.tagName === "BUTTON") gap.focus({ preventScroll: true });
  }
  function stepDone(i) {
    if (i === 0) return !!cityPick();
    if (i === 1) {
      if (state.view === "request") return !!(state.day && windowPick() && city());
      return state.view === "open" && !!state.time;
    }
    if (i === 2) return gotIt() && !state.filling;   // Next unlocks once the last check has filled
    return !firstGap();
  }
  function go(step) {
    state.step = step;
    hint.hidden = true;
    resetFallback();
    paint();
    window.scrollTo(0, 0);
  }
  function next() {
    if (state.step === 2 && !stepDone(2)) return showGap();
    if (state.step < 3 && stepDone(state.step)) go(state.step + 1);
  }
  nextBtn.addEventListener("click", next);
  // Enter in a field means Next; on step 4 it never sends (Book this cut is a tap).
  form.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" || event.target.tagName !== "INPUT") return;
    event.preventDefault();
    if (state.step < 3) next();
  });
  backLink.addEventListener("click", function (event) {
    if (state.step === 0) return;  // step 1: Back goes to the card
    event.preventDefault();
    go(state.step - 1);
  });

  // ---------- city ----------
  form.querySelectorAll('input[name="city"]').forEach(function (input) {
    input.addEventListener("change", function () {
      // Somewhere else skips the open times and goes to Request a time.
      state.request = elsewhere();
      if (state.request) state.time = null;
      paint();
    });
  });

  // ---------- days: Tue–Fri only, a week at a time ----------
  function weekday(key) { return new Date(key + "T12:00:00Z").getUTCDay(); }
  function fixed(list) { return (list || []).filter(function (z) { return STARTS.indexOf(z.label) >= 0; }); }
  // Spots left (Corey, Dec 7): a line only when exactly 1 open start is left ("1 spot left"); 2 open shows no line.
  // A day that has Ty's hours but no open start left is booked: crossed out in red and can't be tapped. A day with
  // no hours at all (or paused) shows no line. Booked comes from the script's own `taken` list (no script change).
  function isFull(d) { return !d.slots.length && (d.status === "full" || d.taken.length > 0); }
  function spotsLine(d) { return d.slots.length === 1 ? "1 spot left" : ""; }
  function dayAria(d) {
    if (isFull(d)) return d.label + ", booked";
    if (!d.slots.length) return d.label + ", nothing open";
    return d.label + (d.slots.length === 1 ? ", 1 spot left" : ", open");
  }
  // A time the script just turned down stays booked here, even while the script's own list (cached up to a minute)
  // still shows it open. Without this the same time came back as open and the next tap bounced to step 2 again.
  var refused = {};
  function workDays(days) {
    return (days || []).filter(function (d) { return WORK.indexOf(weekday(d.key)) >= 0; }).map(function (d) {
      var open = fixed(d.slots).filter(function (z) { return !refused[z.t]; });
      var gone = fixed(d.slots).filter(function (z) { return refused[z.t]; });
      return { key: d.key, dow: d.dow, date: d.date, label: d.label, status: d.status, slots: open, taken: fixed(d.taken).concat(gone) };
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
        gap.innerHTML = "<span>" + DOW[i] + "</span><b>" + at.getUTCDate() + "</b>";
        gap.setAttribute("aria-hidden", "true");
        dayGrid.appendChild(gap);
        return;
      }
      var b = document.createElement("button");
      b.type = "button";
      var left = spotsLine(d);
      b.className = "v2-day" + (d.slots.length ? "" : " v2-day-none") + (isFull(d) ? " v2-day-full" : "");
      b.setAttribute("data-key", d.key);
      b.setAttribute("aria-pressed", String(d.key === state.day));
      b.setAttribute("aria-label", dayAria(d));
      b.disabled = isFull(d);
      b.innerHTML = "<span>" + esc(d.dow) + "</span><b>" + esc(d.date) + "</b>" +
        (left ? '<small class="v2-day-left" data-spots aria-hidden="true">' + left.replace(" left", "<br>left") + "</small>" : "") +
        (isFull(d) ? '<i class="v2-day-x" aria-hidden="true"></i>' : "");   // the red strike on a booked day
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
    resetFallback();
    state.day = d.key;
    state.dayLabel = d.label;
    state.time = null;
    if (!elsewhere()) state.request = false;   // a new day shows its open times again (Somewhere else stays on Request)
    dayGrid.querySelectorAll("button.v2-day").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-key") === d.key));
    });
    timeRow.innerHTML = "";
    // Both fixed starts in time order; a booked one stays visible, crossed out in red, and can't be tapped.
    var all = d.slots.map(function (z) { return { z: z, open: true }; })
      .concat(d.taken.map(function (z) { return { z: z, open: false }; }))
      .sort(function (a, b) { return a.z.t - b.z.t; });
    all.forEach(function (x) {
      var z = x.z;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "v2-time";
      b.innerHTML = "<span>" + esc(z.label) + "</span>";
      b.disabled = !x.open;
      b.setAttribute("aria-pressed", "false");
      if (!x.open) { b.setAttribute("aria-label", z.label + ", booked"); timeRow.appendChild(b); return; }
      b.addEventListener("click", function () {
        state.time = z.t;
        state.timeLabel = z.label;
        timeRow.querySelectorAll(".v2-time").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        ready();
      });
      timeRow.appendChild(b);
    });
    form.querySelector("[data-times-label]").textContent = "Open · " + d.label;
    show(all.length ? "open" : "empty");
  }

  function loadTimes() {
    show("loading");
    return card.loadConfig(true).then(function (cfg) {
      state.cfg = cfg;
      // Ty paused bookings: every day is empty, so say why.
      form.querySelector("[data-empty-why]").textContent = cfg.paused ? "Booking is paused for now." : "Nothing open this day.";
      // v4: Ty's book is full. New people see "My book's full right now. DM me."; someone who booked on this phone
      // (or came from a rebook link) still sees the times, and the script checks again.
      if (cfg.taking === false && !state.returning) return show("closed");
      var days = workDays(cfg.days);
      if (!days.length) return show("error");
      state.weeks = toWeeks(days);
      var keep = days.filter(function (d) { return d.key === state.day; })[0];
      var first = keep || days.filter(function (d) { return d.slots.length; })[0] ||
        days.filter(function (d) { return !isFull(d); })[0] || days[0];
      state.week = state.weeks.findIndex(function (w) { return w.cells.indexOf(first) >= 0; });
      state.day = first.key;
      showWeek();
      pickDay(first);
    }, function () {
      // No availability, no count: a failed reload drops any count from before.
      dayGrid.querySelectorAll("[data-spots]").forEach(function (el) { el.remove(); });
      show("error");
    });
  }
  form.querySelector("[data-retry]").addEventListener("click", loadTimes);
  form.querySelector("[data-request]").addEventListener("click", function () {
    state.request = true;
    state.time = null;
    paint();
  });
  form.querySelector("[data-times-back]").addEventListener("click", function () {
    state.request = false;
    paint();
  });

  // ---------- you ----------
  // How should I reach you? Instagram | Text (contact A, Dec 7): the same Instagram-or-phone swap as before.
  var reach = form.querySelectorAll("[data-reach]");
  function usePhone(on) {
    state.phone = on;
    form.querySelector("[data-handle-field]").hidden = on;
    form.querySelector("[data-phone-field]").hidden = !on;
    reach.forEach(function (b) { b.setAttribute("aria-checked", String((b.getAttribute("data-reach") === "text") === on)); });
  }
  reach.forEach(function (b) {
    b.addEventListener("click", function () {
      usePhone(b.getAttribute("data-reach") === "text");
      (state.phone ? form.elements.phone : form.elements.handle).focus();
      ready();
    });
    // Arrow keys move between the two, like any radio group.
    b.addEventListener("keydown", function (event) {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].indexOf(event.key) < 0) return;
      event.preventDefault();
      var other = reach[reach[0] === b ? 1 : 0];
      other.click();
      other.focus();
    });
  });
  function you() {
    return {
      first: card.cleanName(form.elements.first.value),
      handle: state.phone ? "" : rules.cleanHandle(form.elements.handle.value),
      phone: state.phone ? rules.cleanPhone(form.elements.phone.value) : "",
      city: city()
    };
  }
  // The address is optional: "Add it later" skips it in one tap (and never blocks booking); "Add it now" brings it back.
  var addrBox = form.querySelector("[data-addr]"), addrSkipped = form.querySelector("[data-addr-skipped]");
  function addrLater(on) {
    state.addrLater = on;
    addrBox.hidden = on;
    addrSkipped.hidden = !on;
    if (on) { form.elements.address.value = ""; form.elements.save.checked = false; }
  }
  form.querySelector("[data-addr-later]").addEventListener("click", function () {
    addrLater(true);
    form.querySelector("[data-addr-now]").focus();
  });
  form.querySelector("[data-addr-now]").addEventListener("click", function () {
    addrLater(false);
    form.elements.address.focus();
  });
  function address() { return state.addrLater ? "" : form.elements.address.value.replace(/\s+/g, " ").trim().slice(0, 120); }
  form.addEventListener("input", ready);
  form.addEventListener("change", function (event) {
    if (event.target.name === "window") resetFallback();
    if (event.target.name === "beard") showCash();
    ready();
  });

  // ---------- the buttons ----------
  // Next on step 3 and the send button on step 4 look locked but still take a tap, so they can point at the gap.
  function lock(btn, locked) {
    btn.setAttribute("aria-disabled", String(locked));
    btn.classList.toggle("v2-locked", locked);
  }
  function ready() {
    if (!bookBtn) return;
    var nextLocked = state.step === 2 && !stepDone(2);
    nextBtn.disabled = state.step > 2 || (state.step !== 2 && !stepDone(state.step));
    lock(nextBtn, nextLocked);
    nextBtn.classList.toggle("v2-ready", state.step === 2 && stepDone(2));   // solid, like Book this cut
    var sendLocked = state.step === 3 && !stepDone(3);
    lock(bookBtn, sendLocked);
    lock(requestBtn, sendLocked);
    bookBtn.disabled = sending || state.step !== 3 || state.request || !state.time;
    requestBtn.disabled = sending || state.step !== 3 || !state.request || !(state.day && windowPick());
    if (!nextLocked && !sendLocked) hint.hidden = true;
    if (state.step === 2 && gotIt()) hint.hidden = true;   // tapped: the hint goes while the checks fill
    form.querySelectorAll(".v2-gap").forEach(function (g) {
      if (g === gotit ? gotIt() : !!g.value.trim()) g.classList.remove("v2-gap");
    });
  }

  function fields(via) {
    var y = you();
    return {
      start: String(state.time),
      services: services().join(","),
      first: y.first,
      handle: y.handle,
      phone: y.phone,
      address: address(),
      save: address() && form.elements.save.checked ? "1" : "",   // unticked: Ty clears it 7 days after the cut
      city: y.city.slice(0, 40),
      setup: "",
      notes: "",
      ref: card.cleanName(form.elements.ref.value),
      saved: state.saved,   // v4: a rebook link's private code, so the script fills in the saved address
      via: via,
      website: form.elements.website.value
    };
  }

  var sending = false;
  var AREA = "That one's outside my usual area. DM me and we'll figure it out.";
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (state.step < 3) return next();
    if (state.request) return;
    if (firstGap()) return showGap();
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
        refused[state.time] = true;
        state.time = null;
        go(1);
        loadTimes().then(function () { errorEl.textContent = "That time just got taken. Pick another one."; });
        return;
      }
      if (r && r.reason === "paused") { go(1); return loadTimes(); }
      if (r && r.reason === "area") return (errorEl.textContent = AREA);
      if (r && r.reason === "full") { state.returning = false; go(1); return show("closed"); }
      errorEl.textContent = "That didn't go through. Check the details and try again.";
    }, function () {
      finish();
      errorEl.textContent = "No connection. Try again in a moment.";
    });
  });

  // Request this time: the day and window go to Ty's dashboard (no time is held),
  // then "Sent to Ty". If the send fails, DM me copies the note for Ty's DMs.
  function requestNote(y, win, what) {
    return "Hey " + card.config.nickname + "!" + (y.first ? " It's " + y.first + "." : "") +
      " Can you fit me in " + state.dayLabel + ", " + win + "? " + what + (y.city ? " in " + y.city : "") + " 💈";
  }
  dmLink.addEventListener("click", function () { if (dmNote) card.copyText(dmNote); });
  // A new day, window or send means the old fallback note is stale.
  function resetFallback() {
    dmNote = "";
    if (dmLink) dmLink.hidden = true;
    errorEl.textContent = "";
  }
  requestBtn.addEventListener("click", function () {
    if (firstGap()) return showGap();
    if (requestBtn.disabled || sending) return;
    var y = you();
    var win = windowPick();
    var what = names(services());
    var f = fields("form");
    delete f.start;
    f.day = state.day;
    f.window = win;
    resetFallback();
    sending = true;
    requestBtn.textContent = "Sending…";
    requestBtn.disabled = true;
    var finish = function () { sending = false; requestBtn.textContent = "Request this time"; ready(); };
    var fallback = function (why) {
      dmNote = requestNote(y, win, what);
      dmLink.hidden = false;
      errorEl.textContent = why || "That didn't send. Tap DM me and paste the note it copies.";
    };
    card.send("window", f).then(function (r) {
      finish();
      if (r && r.reason === "full") { state.returning = false; go(1); return show("closed"); }
      if (!(r && r.ok)) return fallback(r && r.reason === "area" ? AREA : "");
      form.querySelector("[data-sent-what]").textContent = what;
      form.querySelector("[data-sent-when]").textContent = state.dayLabel + " · " + win;
      form.querySelector("[data-sent-where]").textContent = y.city;
      remember(f);
      card.count("book-request");
      show("sent");
      window.scrollTo(0, 0);
    }, function () { finish(); fallback(""); });
  });

  // ---------- Waiting for Ty to confirm (the time is held; no calendar file until Ty confirms) ----------
  function booked(f) {
    remember(f);
    card.count("book-sent");
    form.querySelector("[data-appt-what]").textContent = names(services());
    form.querySelector("[data-appt-when]").textContent = state.dayLabel + " · " + state.timeLabel;
    form.querySelector("[data-appt-where]").textContent = [f.address, f.city].filter(Boolean).join(", ");
    show("booked");
    window.scrollTo(0, 0);
  }

  // ---------- helpers ----------
  // "Haircut" or "Haircut + Beard" (the script files haircut + beard as the Full package on Ty's side).
  function names(ids) { return ids.indexOf("beard") >= 0 ? "Haircut + Beard" : "Haircut"; }
  function esc(text) {
    return String(text).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }
  function remember(f) {
    try {
      // Name, contact, city and Who sent you? come back next time. The I agree tap and the address never do.
      localStorage.setItem("booker", JSON.stringify({ first: f.first, handle: f.handle, phone: f.phone,
        city: f.city, ref: f.ref, viaPhone: state.phone }));
      if (f.handle) localStorage.setItem("bookedHandle", f.handle);
      if (f.first) localStorage.setItem("myName", f.first);
    } catch (e) { /* private mode */ }
  }
  function restore() {
    var b = null;
    try { b = JSON.parse(localStorage.getItem("booker") || "null"); } catch (e) { b = null; }
    if (card.referredBy()) form.elements.ref.value = card.referredBy();
    if (!b) return;
    state.returning = true;
    if (!form.elements.ref.value && b.ref) form.elements.ref.value = b.ref;
    form.elements.first.value = b.first || "";
    form.elements.handle.value = b.handle || "";   // the @ is fixed in the field
    form.elements.phone.value = b.phone ? rules.showPhone(b.phone) : "";
    var chip = b.city && form.querySelector('input[name="city"][value="' + String(b.city).replace(/["\\]/g, "") + '"]');
    if (chip) chip.checked = true;
    else if (b.city) { form.querySelector('input[name="city"][value="else"]').checked = true; cityText.value = b.city; state.request = true; }
    usePhone(!!b.viaPhone);
  }

  // The cash line and the beard price (Paid mode shows them; CSS hides data-paid="on" otherwise).
  function showCash() {
    form.querySelectorAll("[data-cash-amount]").forEach(function (el) { el.textContent = cashAmount() + " "; el.hidden = false; });
    form.querySelectorAll("[data-beard-price]").forEach(function (el) { el.textContent = " $" + BEARD_CASH; el.hidden = false; });
    form.querySelectorAll("[data-price-line]").forEach(function (el) {
      el.textContent = "$" + HAIRCUT_CASH + " cut · $" + (HAIRCUT_CASH + BEARD_CASH) + " cut + beard · Cash · Travel included in all 9 cities.";
      el.hidden = false;
    });
  }
  gotit.addEventListener("click", function () { setGotIt(!gotIt()); ready(); });
  // I agree starts untapped, even when the browser brings the page back from its cache.
  function clearTicks() { setGotIt(false); ready(); }
  clearTicks();
  // Back from the cache (say after DM me): I agree is untapped again, so step 3 comes back with the hint.
  window.addEventListener("pageshow", function (event) {
    if (!event.persisted || state.done) return;
    clearTicks();
    if (state.step > 2) { go(2); showGap(); }
  });
  // v4: a rebook link (?r=code, from "Ready for a cut this week?") fills in the saved name, contact and city.
  function useSaved(code) {
    return card.ask({ a: "saved", r: code }).then(function (r) {
      if (!r || !r.ok) return;
      state.saved = code;
      state.returning = true;
      form.elements.first.value = r.first || "";
      usePhone(!r.handle && !!r.phone);
      form.elements.handle.value = r.handle || "";
      form.elements.phone.value = r.phone ? rules.showPhone(r.phone) : "";
      var chip = r.city && form.querySelector('input[name="city"][value="' + String(r.city).replace(/["\\]/g, "") + '"]');
      if (chip) { chip.checked = true; state.request = false; }
      paint();
    }, function () {});
  }
  restore();
  showCash();
  paint();
  var savedCode = (new URLSearchParams(location.search).get("r") || "").replace(/[^0-9a-f]/g, "");
  (savedCode ? useSaved(savedCode) : Promise.resolve()).then(loadTimes);
})();
