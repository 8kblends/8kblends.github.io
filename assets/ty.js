// Ty's page (/ty/?b=…&k=…), opened from the dashboard and the alerts. It confirms,
// declines or closes out a booking and shows the message that goes with it as the
// confirm card (design L2). Send opens the phone's share sheet with the text filled
// in; a real send logs it. With no share sheet the text is copied and nothing is
// logged until Ty taps I sent it. No phone number is ever shown or put in a link.
// It also says who the client is, offers other times
// with a decline, moves a booking, has quick cut-day messages, offers the next cut
// after Done, and once a message is out, opens the next Overdue task.
// #kit shows the house-call checklist; #hours the Open times screen (dash.js); /ty/ on its own is the dashboard (dash.js).
(function () {
  "use strict";

  var card = window.card;
  var rules = window.BookingRules;
  var q = new URLSearchParams(location.search);
  var views = {};
  document.querySelectorAll("[data-view]").forEach(function (v) { views[v.getAttribute("data-view")] = v; });
  var $ = function (sel) { return document.querySelector(sel); };
  var message = $("[data-message]");        // the text that goes out (the Edit sheet edits it)
  var sendBtn = $("[data-send-msg]");
  var section = views.message;
  var logAs = "";
  var current = null;     // the script's last answer for this booking
  var defaultText = "";   // the message as the script wrote it (Reset brings it back)
  var state = "ready";    // ready · sent · copied · copyfail · closed (share sheet closed, nothing sent)
  var sentAt = null;      // { first, last } send times on this phone (ms)

  function show(name) {
    Object.keys(views).forEach(function (k) { views[k].hidden = k !== name; });
    document.body.classList.toggle("l2-on", name === "message");
    // Back to the dashboard (a Home Screen app has no browser back button).
    var back = window.TyDash && window.TyDash.backLink();
    document.querySelectorAll("[data-dash-back]").forEach(function (a) {
      a.hidden = !back;
      if (back) a.href = back;
    });
  }

  // This booking's page with an action: link("move"), link("again", t).
  function link(d, t) {
    return "?b=" + encodeURIComponent(q.get("b")) + "&k=" + encodeURIComponent(q.get("k")) +
           (d ? "&do=" + d : "") + (t ? "&t=" + t : "");
  }

  var KICKER = { confirm: "Message ready", remind: "Reminder ready", nudge: "Nudge ready", cant: "Message ready",
                 done: "Thank-you ready", moved: "Message ready", rebook: "Rebook", address: "Address ask ready",
                 nextcut: "Rebook ready", anotherday: "Message ready" };
  var LOG = { confirm: "confirm", moved: "moved", remind: "remind", nudge: "nudge", address: "address", nextcut: "nextcut" };   // what a send logs
  var CHIP = { Requested: ["Waiting", "warn"], Confirmed: ["✓ Confirmed", "good"], Declined: ["Declined", "off"],
               Cancelled: ["Cancelled", "off"], Done: ["✓ Done", "good"], "No-show": ["No-show", "bad"] };

  function showBooking(r) {
    current = r;
    var b = r.booking;
    var view = r.view;
    var m = r.messages;
    var text = { confirm: m.confirm, remind: m.remind, nudge: m.nudge, cant: m.decline, done: m.thanks, moved: m.moved,
                 address: m.address, nextcut: m.nextCut, anotherday: m.anotherDay }[view] || "";
    $("[data-kicker]").textContent = KICKER[view] || (b.request && b.status === "Requested" ? "Time request" : "Booking");
    status(statusLine(b, view), CHIP[b.status] || null);
    who(b.first, b.handle, b.text);
    details(b);
    client(r.client, b, r.referral);
    referral(r.referral, b);
    logAs = LOG[view] || "";
    sentAt = view ? remember(view) : null;
    if (!sentAt && ((view === "confirm" || view === "moved") && b.confirmSent || view === "remind" && b.reminderSent)) sentAt = { first: 0, last: 0 };
    var tag = $("[data-other-area]");   // v4: another cut that day in the other zone
    tag.textContent = b.otherArea ? "Other area: " + b.otherArea : "";
    tag.hidden = !b.otherArea;
    state = sentAt ? "sent" : "ready";
    setMessage(text);
    quick(r, view);
    actions(b, view, r);
    nextUp(r, view === "noshow" ? "✓ Marked" : sentAt ? "✓ Sent" : "");
    show("message");
  }

  var baseChip = null;
  function status(line, chip) {
    baseChip = chip;
    var p = $("[data-status]");
    p.textContent = line;
    p.hidden = !line || !!(chip && chip[0] === line);
  }
  function who(first, handle, byText) {
    $("[data-name]").textContent = first;
    $("[data-contact-label]").textContent = handle ? "Instagram" : "Contact";
    $("[data-contact]").textContent = handle ? "@" + handle : byText ? "By text" : "None";
    $("[data-msg-label]").textContent = "Message to " + first;
    $("[data-edit-label]").textContent = "Message to " + first;
  }

  // Appointment rows: When, What, Price (Paid mode only), Where (with the spot and the drive).
  function details(b) {
    var where = [b.address, b.city].filter(Boolean).join(", ");
    var sub = where ? [rules.unsure(b.setup) ? '<span class="ty-ask">Ask where to set up</span>' : esc(b.setup),
      b.drive !== "" && b.drive !== undefined ? (Number(b.drive) > (b.maxDrive || 30) ? "⚠ " : "") + esc(b.drive) + " min away" : ""]
      .filter(Boolean).join(" · ") : "";
    var coming = !b.address && b.city && (b.status === "Requested" || b.status === "Confirmed");   // they tapped Add it later
    $("[data-details]").innerHTML = [
      ["When", esc(b.day + " · " + b.time)],
      ["What", esc(b.services + (b.firstVisit ? " · first visit" : "") + (!b.credit ? "" : b.reward === "friend" ? " · $" + b.credit + " off, sent by a friend"
                   : b.reward === "half" ? " · half off for sending 2 friends" : " · $" + b.credit + " off for sending a friend"))],
      ["Price", b.total !== "" && b.total !== undefined ? esc("$" + b.total + " cash") : ""],
      ["Where", coming ? esc(b.city) + " · address coming" :
                where ? '<a href="https://maps.google.com/?q=' + encodeURIComponent(where) + '">' + esc(where) + "</a>" +
                        (sub ? "<small>" + sub + "</small>" : "") : ""]
    ].filter(function (x) { return x[1]; }).map(function (x) {
      return '<div class="l2-row"><span>' + x[0] + '</span><b class="l2-val">' + x[1] + "</b></div>";
    }).join("");
    var bn = $("[data-booking-note]");
    bn.textContent = b.notes || "";
    bn.hidden = !b.notes;
    $("[data-appt]").hidden = false;
  }

  // On this phone: when this message went out (first and last). Send again never erases the first.
  function remember(view, at) {
    var k = "sent:" + q.get("b") + ":" + view;
    try {
      var was = JSON.parse(localStorage.getItem(k) || "null");
      if (at) {
        was = { first: was && was.first || at, last: at };
        localStorage.setItem(k, JSON.stringify(was));
      }
      return was;
    } catch (e) { return at ? { first: at, last: at } : null; }
  }

  // The day and time sit in the When row, so the status line skips them.
  function statusLine(b, view) {
    if (b.status === "Declined") return "Declined · the time is open again";
    if (b.status === "Cancelled") return "Cancelled by " + b.first;
    if (b.status === "Done") return "✓ Done · visit counted";
    if (b.status === "No-show") return "No-show";
    if (b.status === "Requested") return b.request ? "Asked for a time · pick one or say no" : "New request";
    if (b.coming) return "✓ Confirmed · " + b.first + " tapped 👍";
    if (view === "moved") return b.request ? "✓ Booked · confirmed" : "✓ Moved · confirmed";
    if (view === "nudge") return "Reminder sent · no 👍 yet";
    return view === "remind" ? "✓ Confirmed · tomorrow" : "✓ Confirmed";
  }

  // New or a regular: visits, the last cut, what they usually get, who sent them; and Ty's own note.
  function client(c, b, ref) {
    var row = $("[data-client]");
    row.hidden = !c;
    $("[data-note-edit]").hidden = !c;
    if (c) {
      $("[data-client-label]").textContent = c.visits ? "History" : "Referral";
      $("[data-client-line]").textContent = (c.visits
        ? c.visits + (c.visits === 1 ? " cut" : " cuts") + " so far" + (c.last ? " · last " + c.last : "") + (c.usual ? " · usually " + c.usual : "")
        : "New client") + (b.ref && !ref ? " · sent by " + b.ref : "");
      note(c.notes);
    } else {
      $("[data-note-text]").hidden = true;
      $("[data-note-form]").hidden = true;
    }
    $("[data-notes-row]").hidden = !c && !b.notes;
  }
  // "Sent by Jay. Jay Lopez (@jaylopez)?" OK / Not a client. Several Jays: one button each.
  function referral(r, b) {
    var row = $("[data-ref]");
    row.hidden = !r;
    if (!r) return;
    var line, btns = [];
    if (r.ok) line = "✓ " + r.ok + (b.reward === "friend" && b.credit ? " · $" + b.credit + " off this cut" : "");
    else if (r.no) line = r.ref + " · not a client";
    else if (r.matches.length === 1) {
      line = r.ref + ". " + r.matches[0].label + "?";
      btns = [[r.matches[0].key, "OK"]];
    } else if (r.matches.length) {
      line = r.ref + ". Which one?";
      btns = r.matches.map(function (m) { return [m.key, m.label]; });
    } else line = r.ref + " · no client by that name";
    if (!r.ok && !r.no) btns.push(["no", "Not a client"]);
    $("[data-ref-line]").textContent = line;
    $("[data-ref-btns]").innerHTML = btns.map(function (x) {
      return '<button class="l2-ref-btn' + (x[0] === "no" ? " no" : "") + '" type="button" data-ref-key="' + esc(x[0]) + '">' + esc(x[1]) + "</button>";
    }).join("");
  }
  $("[data-ref-btns]").addEventListener("click", function (event) {
    var btn = event.target.closest("[data-ref-key]");
    if (!btn) return;
    var key = btn.getAttribute("data-ref-key");
    this.querySelectorAll("button").forEach(function (x) { x.disabled = true; });
    load(key === "no" ? "refno" : "refok", "", key === "no" ? "" : key);
  });
  function note(text) {
    var p = $("[data-note-text]");
    p.textContent = text ? "Note: " + text : "";
    p.hidden = !text;
    var edit = $("[data-note-edit]");
    edit.textContent = text ? "Edit note" : "Add a note";
    edit.classList.toggle("empty", !text && $("[data-booking-note]").hidden);
    edit.hidden = false;
    $("[data-note-form]").hidden = true;
  }
  // Edits right in the Notes row: no new page.
  $("[data-note-edit]").addEventListener("click", function () {
    var form = $("[data-note-form]");
    form.elements.note.value = (current && current.client && current.client.notes) || "";
    form.hidden = false;
    this.hidden = true;
    $("[data-note-text]").hidden = true;
    form.elements.note.focus();
  });
  $("[data-note-form]").addEventListener("submit", function (event) {
    event.preventDefault();
    card.send("ty-note", { b: q.get("b"), k: q.get("k"), note: this.elements.note.value.trim() }).then(function (r) {
      if (!r || !r.ok) throw new Error("not saved");
      current.client.notes = r.notes;
      note(r.notes);
      card.toast("Note saved");
    }).catch(function () { card.toast("That didn't save. Try again"); });
  });

  // Chips above the message: other times to offer with a decline, quick
  // messages on the day of the cut, and the next cut with a thank-you.
  function quick(r, view) {
    var box = $("[data-quick]");
    box.querySelectorAll(".chip").forEach(function (c) { c.remove(); });
    var m = r.messages;
    var b = r.booking;
    var label = "";
    var items = [];
    var build = null;
    if (view === "cant" && r.offers && r.offers.length) {
      label = "Offer instead";
      items = r.offers.map(function (o, i) { return { type: "checkbox", text: o.day.split(",")[0] + " " + o.time, value: String(o.t), on: i < 1 }; });
      build = function (on) {
        var picked = r.offers.filter(function (o) { return on.indexOf(String(o.t)) >= 0; });
        return picked.length ? m.declineIntro + " I have " + rules.listTimes(picked.map(function (o) { return o.short || o.label; })) +
                               " open if that works. - Ty" : m.declineIntro + " - Ty";
      };
    } else if (r.today && !view) {
      label = "Quick message";
      items = [
        { type: "radio", text: b.drive !== "" && b.drive !== undefined ? "Heading your way · ~" + b.drive + " min" : "Heading your way", value: "onMyWay" },
        { type: "radio", text: "Running 10 min late", value: "late" },
        { type: "radio", text: "I'm outside", value: "outside" }
      ];
      build = function (on) { return on.length ? m[on[0]] : ""; };
    } else if (view === "done" && r.rebook) {
      label = "Next cut";
      items = [{ type: "checkbox", text: "Offer " + r.rebook.day + " · " + r.rebook.time, value: "rebook", on: true }];
      build = function (on) { return on.length ? m.rebook : m.thanks; };
    }
    box.hidden = !items.length;
    if (!items.length) return;
    $("[data-quick-label]").textContent = label;
    items.forEach(function (it) {
      var chip = document.createElement("label");
      chip.className = "chip";
      chip.innerHTML = '<input type="' + it.type + '" name="quick" value="' + esc(it.value) + '"' + (it.on ? " checked" : "") +
                       "><span>" + esc(it.text) + "</span>";
      box.appendChild(chip);
    });
    var update = function () {
      var on = Array.prototype.map.call(box.querySelectorAll("input:checked"), function (i) { return i.value; });
      if (!view) { state = "ready"; sentAt = null; }   // a new cut-day message can go out too
      setMessage(build(on));
      if (view === "cant") actions(b, view, r);   // "Book it" follows the first time ticked
    };
    box.querySelectorAll("input").forEach(function (i) { i.addEventListener("change", update); });
    update();
  }

  // What comes next with this booking. Up to 4 cells in the strip; "Book it ›" sits above it, full width.
  function actions(b, view, r) {
    var next = [];
    // A time request has no time yet: Ty answers with a real time (Change time) or a no, never a plain Confirm.
    if (b.status === "Requested" && b.request) next = [["Change time", link("move")], ["Can't do it", link("cant")]];
    else if (b.status === "Requested" && b.otherArea) next = [["Confirm", link("confirm")], ["Another day", link("anotherday")], ["Can't do it", link("cant")]];
    else if (b.status === "Requested") next = [["Confirm", link("confirm")], ["Change time", link("move")], ["Can't do it", link("cant")]];
    else if (b.status === "Confirmed" && (r.today || r.started)) {
      // The day of the cut: the quick messages above, then Done or No-show, and the QR for the review (or pay).
      next = [["Done", link("done")], ["No-show", link("noshow")], ["Show QR", b.total !== "" ? "/qr/#pay" : "/qr/#review"]];
    } else if (b.status === "Confirmed") {
      // Until the confirmation is out, it takes the Reminder cell (you confirm before you remind).
      if (!b.confirmSent && view !== "confirm" && view !== "moved") next.push(["Confirmation", link("confirm")]);
      else if (view !== "remind" && view !== "nudge") next.push(["Reminder", link("remind")]);
      next.push(["Change time", link("move")], ["Done", link("done")], ["No-show", link("noshow")]);
    } else if (b.status === "Declined") {
      var picked = $("[data-quick] input:checked");
      next.push([picked ? b.first + " picked one? Book it ›" : "Book another time ›", link("move", picked ? picked.value : ""), "wide"]);
    } else if (b.status === "Done") {
      next.push([r.rebook ? b.first + " said yes? Book it ›" : "Book " + b.first + " again ›", link("again", r.rebook ? r.rebook.t : ""), "wide"]);
    }
    var cell = function (x) {
      var bad = x[0] === "No-show";
      var ask = x[0] === "Done" ? "done" : x[0] === "No-show" ? "noshow" : "";
      return '<a class="' + (x[2] ? "l2-wide-btn wide" : "l2-cell" + (bad ? " bad" : "")) + '" href="' + x[1] + '"' +
             (ask ? ' data-ask="' + ask + '"' : "") + ">" + esc(x[0]) + "</a>";
    };
    var wide = next.filter(function (x) { return x[2]; });
    var cells = next.filter(function (x) { return !x[2]; });
    $("[data-actions]").innerHTML = wide.map(cell).join("") +
      (cells.length ? '<div class="l2-cells" style="--n:' + cells.length + '">' + cells.map(cell).join("") + "</div>" : "");
  }
  // Done and No-show are hard to undo: ask first.
  $("[data-actions]").addEventListener("click", function (event) {
    var a = event.target.closest("[data-ask]");
    if (!a) return;
    var name = (current && current.booking && current.booking.first) || "them";
    var ok = window.confirm(a.getAttribute("data-ask") === "done"
      ? "Are you sure? This marks " + name + "'s cut as Done."
      : "Are you sure? This marks " + name + " as a no-show.");
    if (!ok) event.preventDefault();
  });

  // Once the message is out (or there's nothing to send): the next Overdue task, one tap away, under the strip.
  function nextUp(r, done) {
    var box = $("[data-next]");
    box.hidden = !done || !r;
    if (!done || !r) return;
    $("[data-next-left]").textContent = done + " · " + (r.left ? r.left + " more overdue" : "nothing else overdue");
    var a = $("[data-next-link]");
    a.hidden = !r.next;
    if (r.next) {
      $("[data-next-title]").textContent = "Next: " + r.next.title + " ›";
      $("[data-next-sub]").textContent = r.next.sub;
      a.href = window.TyDash ? window.TyDash.local(r.next.url) : r.next.url;
    }
  }

  // The send button: "Send confirmation" after Confirm, Change time or Can't do it; "Remind Jay" the night before.
  var SEND = { confirm: "Send confirmation", moved: "Send confirmation", cant: "Send confirmation", address: "Ask for the address" };
  function setMessage(text) {
    message.value = text;
    defaultText = text;
    closeSheet();
    paint();
  }
  function firstName() { return $("[data-name]").textContent || "them"; }

  // The message as Ty's client will read it; the prep line is muted.
  function paintMessage() {
    var prep = current && current.prep;
    $("[data-message-view]").innerHTML = message.value.split(/\n\n+/).map(function (part) {
      return "<p" + (prep && part.trim() === prep ? ' class="l2-prep"' : "") + ">" + esc(part).replace(/\n/g, "<br>") + "</p>";
    }).join("");
  }

  var hm = function (ms) { return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
  var dayHm = function (ms) {
    return new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).replace(",", "") + ", " + hm(ms);
  };

  // Everything that depends on the send state: chip, banner, Send, the line under it, the message label.
  function paint() {
    var has = !!message.value;
    var view = current && current.view;
    var sent = state === "sent";
    var pasted = state === "copied" || state === "copyfail";
    paintMessage();
    $("[data-msg-block]").hidden = !has;
    $("[data-edit]").hidden = sent;
    $("[data-msg-label]").textContent = sent ? "Message sent" : "Message to " + firstName();
    $("[data-message-view]").classList.toggle("selectable", state === "copyfail");

    var chip = sentAt ? ["✓ Sent", "good"] : (pasted || state === "closed") && has ? ["Not sent", "warn"] : baseChip;
    var c = $("[data-chip]");
    c.hidden = !chip;
    if (chip) { c.textContent = chip[0]; c.className = "l2-chip " + chip[1]; }

    var banner = $("[data-banner]");
    var msg = sent && sentAt && sentAt.first
      ? ["good", "Sent to " + firstName() + " · " + dayHm(sentAt.first) + (sentAt.last !== sentAt.first ? " · last sent " + hm(sentAt.last) : "")]
      : sent ? ["good", "Sent to " + firstName()]
      : state === "copied" ? ["info", "Copied. Paste it in Messages or Instagram"]
      : state === "copyfail" ? ["warn", "Couldn't copy. Press and hold the message to copy it."]
      : state === "closed" ? ["warn", "Share sheet closed. Not sent and not logged. Tap Send when you're ready."] : null;
    banner.hidden = !msg || !has;
    if (msg) { banner.className = "l2-banner " + msg[0]; banner.textContent = msg[1]; }

    sendBtn.hidden = !has;
    sendBtn.disabled = sent;
    sendBtn.classList.toggle("sent", sent);
    $("[data-send-label]").textContent = sent ? "✓ Sent" + (sentAt && sentAt.first ? " " + hm(sentAt.first) : "")
      : pasted ? "I sent it"
      : SEND[view] || (view === "remind" || q.get("do") === "remind" ? "Remind " + firstName() : "Send message");
    var track = $("[data-track]");
    track.hidden = !has || sent;
    track.classList.toggle("done", sent);
    $("[data-send-sub]").textContent = pasted ? "Tap only after you paste and send. Nothing is logged until you do."
      : navigator.share ? "Opens Messages or Instagram. Logged as sent when you tap send"
      : "Copies the message to paste in Messages or Instagram";
    var again = $("[data-again]");
    again.hidden = !has || !(sent || pasted);
    again.textContent = pasted ? "Copy again" : "Send again";
  }

  // Logged only here: the share sheet sent it, or Ty tapped I sent it after pasting.
  function markSent() {
    var now = Date.now();
    var view = current && current.view;
    if (logAs && q.get("b")) card.ask({ a: "sent", b: q.get("b"), k: q.get("k"), m: logAs }).catch(function () {});
    sentAt = view ? remember(view, now) : { first: sentAt && sentAt.first || now, last: now };
    state = "sent";
    paint();
    if (view) nextUp(current, "✓ Sent");   // not after a quick cut-day message: Done and No-show stay put
  }
  function share() {
    card.shareText(message.value).then(function (how) {
      if (how === "shared") { markSent(); return; }
      state = how === "copied" ? "copied" : "copyfail";
      paint();
    }, function () {   // share sheet closed: nothing went out, nothing logged
      if (state !== "sent") state = "closed";
      paint();
    });
  }
  sendBtn.addEventListener("click", function () {
    if (state === "sent") return;
    if (state === "copied" || state === "copyfail") markSent(); else share();
  });
  $("[data-again]").addEventListener("click", function () {
    if (state === "sent") { share(); return; }
    card.copyText(message.value).then(function (ok) { state = ok ? "copied" : "copyfail"; paint(); });
  });

  // Edit: a sheet over the card. Changes stay on this page; Reset brings back the script's text.
  function closeSheet() {
    $("[data-sheet]").hidden = true;
    section.classList.remove("editing");
  }
  $("[data-edit]").addEventListener("click", function () {
    $("[data-sheet]").hidden = false;
    section.classList.add("editing");
    fit();
    message.focus();
  });
  document.querySelectorAll("[data-save]").forEach(function (b) {
    b.addEventListener("click", function () { closeSheet(); paint(); });
  });
  document.querySelectorAll("[data-reset]").forEach(function (b) {
    b.addEventListener("click", function () { message.value = defaultText; fit(); });
  });
  function fit() {
    message.style.height = "auto";
    message.style.height = Math.min(message.scrollHeight + 4, 320) + "px";
  }
  message.addEventListener("input", fit);

  // Pick an open time: move this booking there, or book the next cut after this one.
  function showPick(r) {
    current = r;
    var b = r.booking;
    var again = r.view === "again";
    var asked = b.request && b.status === "Requested";   // a time request: pick the real time
    var book = again || asked || b.status === "Declined";
    $("[data-pick-kicker]").textContent = again ? "Book " + b.first + " again" : book ? "Book " + b.first : "Change time";
    $("[data-pick-status]").textContent = again ? "Last cut: " + b.day + " · " + b.services
      : (asked ? "Asked for " : book ? "Was " : "Now: ") + b.day + " · " + b.time;
    $("[data-pick-back]").href = link(again ? "done" : b.status === "Declined" ? "cant" : "");
    var days = (r.days || []).filter(function (d) { return d.slots.length; });
    var grid = $("[data-pick-days]");
    var row = $("[data-pick-times]");
    var go = $("[data-pick-go]");
    var chosen = 0;
    grid.innerHTML = "";
    row.innerHTML = "";
    go.disabled = true;
    go.textContent = "Pick a time";
    $("[data-pick-note]").textContent = days.length ? "" : "No open times " + (again ? "in the next 4 weeks" : "coming up") + ". Add Open blocks to the calendar.";
    function pickTime(d, z, button) {
      chosen = z.t;
      row.querySelectorAll(".time").forEach(function (x) { x.setAttribute("aria-pressed", String(x === button)); });
      go.textContent = (book ? "Book " : "Move to ") + d.label + " · " + z.label;
      go.disabled = false;
    }
    function pickDay(d, t) {
      grid.querySelectorAll(".day").forEach(function (x) { x.setAttribute("aria-pressed", String(x.getAttribute("data-key") === d.key)); });
      $("[data-pick-times-label]").textContent = "Open times · " + d.label;
      row.innerHTML = "";
      chosen = 0;
      go.disabled = true;
      go.textContent = "Pick a time";
      d.slots.forEach(function (z) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "time";
        button.textContent = z.label;
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", function () { pickTime(d, z, button); });
        row.appendChild(button);
        if (z.t === t) pickTime(d, z, button);
      });
    }
    days.forEach(function (d) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "day";
      button.setAttribute("data-key", d.key);
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", d.label);
      button.innerHTML = "<span>" + esc(d.dow) + "</span><b>" + esc(d.date) + "</b>";
      button.addEventListener("click", function () { pickDay(d, 0); });
      grid.appendChild(button);
    });
    var first = days.filter(function (d) { return d.slots.some(function (z) { return z.t === r.pick; }); })[0] || days[0];
    if (first) {
      pickDay(first, r.pick);
      var on = grid.querySelector('[aria-pressed="true"]');
      if (on) grid.scrollLeft = Math.max(0, on.offsetLeft - grid.offsetLeft - 60);
    }
    go.onclick = function () {
      if (!chosen) return;
      go.disabled = true;
      go.textContent = book ? "Booking…" : "Moving…";
      card.ask({ a: "ty", b: q.get("b"), k: q.get("k"), "do": again ? "againat" : "moveto", t: String(chosen) }).then(function (res) {
        if (res && res.ok && res.redirect) { location.replace(window.TyDash ? window.TyDash.local(res.redirect) : res.redirect); return; }
        if (res && res.ok) { history.replaceState(null, "", link("moved")); showBooking(res); return; }
        card.toast(res && res.reason === "taken" ? "That time just got taken. Pick another" : "That didn't work. Try again");
        load(r.view);
      }, function () {
        card.toast("Couldn't reach the Sheet. Try again");
        go.disabled = false;
        go.textContent = "Try again";
      });
    };
    show("pick");
  }

  function esc(text) {
    return String(text || "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }

  // From the 6 PM list and rebook alerts: a message built by the Sheet script, no booking page needed.
  function showManual() {
    var name = card.cleanName(q.get("n")) || "there";
    var handle = rules.cleanHandle(q.get("h"));
    var byText = q.get("text") === "1";
    var rebook = q.get("do") === "rebook";
    current = null;
    $("[data-kicker]").textContent = rebook ? "Rebook" : "Reminder ready";
    status(rebook ? name + " asked for a reminder" : "Tomorrow · " + name, null);
    who(name, handle, byText);
    $("[data-appt]").hidden = true;
    $("[data-actions]").innerHTML = "";
    $("[data-client]").hidden = true;
    $("[data-quick]").hidden = true;
    logAs = "";
    state = "ready";
    sentAt = null;
    setMessage(rebook ? "Hey " + name + "! It's been about 3 weeks. Ready for a fresh one? 💈 Grab a time: " +
                        card.config.site.replace("https://", "") + "/book/"
                      : (q.get("t") || "").slice(0, 400));
    show("message");
  }

  function load(d, t, c) {
    var ask = { a: "ty", b: q.get("b"), k: q.get("k"), "do": d || "", t: t || "" };
    if (c) ask.c = c;   // the client Ty OK'd as the one who sent them
    return card.ask(ask).then(function (r) {
      if (!r || !r.ok) { show("error"); return; }
      if (r.view === "move" || r.view === "again") showPick(r); else showBooking(r);
    }, function () { show("error"); });
  }

  if (location.hash === "#kit") {
    show("kit");
  } else if (location.hash === "#hours" && !q.get("b")) {
    window.TyDash.hours();   // Open times: Ty's usual week
  } else if (q.get("b") && q.get("k")) {
    load(q.get("do"), q.get("t"));
  } else if (q.get("do") === "remind" || q.get("do") === "rebook") {
    showManual();
  } else {
    window.TyDash.open();   // /ty/ on its own: the dashboard
  }
  // An alert tapped while the app is already on /ty/ only changes the #: still open Open times.
  window.addEventListener("hashchange", function () {
    if (location.hash === "#hours" && !q.get("b")) window.TyDash.hours();
  });
})();
