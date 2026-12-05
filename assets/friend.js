// "Send a friend": asks the sender's first name once, then shares the card
// link with ?ref=Name so the friend sees "Name sent you" (wording per mode in
// card.json "referral_copy").
(function () {
  "use strict";

  var card = window.card;
  var form = document.querySelector("[data-friend-form]");
  if (!form) return;
  var sheet = document.getElementById("friend-sheet");
  var nameInput = form.elements.name;
  var label = form.querySelector("[data-share-label]");   // the card's pop-up: stays open for the next friend

  try { nameInput.value = localStorage.getItem("myName") || ""; } catch (e) { /* private mode */ }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var name = card.cleanName(nameInput.value);
    if (!name) { nameInput.focus(); return; }
    try { localStorage.setItem("myName", name); } catch (e) { /* private mode */ }
    var url = card.config.site + "/?ref=" + encodeURIComponent(name);
    var offer = document.documentElement.classList.contains("refer");
    var amount = (document.querySelector("[data-referral-amount]") || {}).textContent || "$10";
    var text = (offer ? card.config.share_text_offer : card.config.share_text).split("{amount}").join(amount);
    var finish = function () {
      // One friend per share: after the first one, the button asks for a 2nd friend (same link, name kept).
      // The 2nd friend still gets $10 off; the half off is the sender's, on their next cut (Corey, Dec 5 3:09 PM).
      if (label) label.textContent = "Send to a second friend for half off your next cut";
      else sheet.close();
      card.count("friend-sent");
      document.dispatchEvent(new CustomEvent("friend-sent"));
    };
    if (navigator.share) {
      navigator.share({ title: card.config.company, text: text, url: url }).then(finish, function () {});
      return;
    }
    card.copyText(text + " " + url).then(function (ok) {
      card.toast(ok ? "Link copied. Paste it to your friend" : url);
      finish();
    });
  });
})();
