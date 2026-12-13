// /docs: same theme as the app (v9 setTheme: 'cartoon' default, 'light' = cartoon + light)
document.addEventListener("DOMContentLoaded", function () {
  var t = "cartoon"; try { t = localStorage.getItem("eon-theme") || "cartoon"; } catch (e) {}
  document.body.classList.toggle("theme-cartoon", t !== "classic");
  document.body.classList.toggle("theme-light", t === "light");
});
