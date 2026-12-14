(() => {
  if (window !== window.top && location.pathname.endsWith("/static/arena.html")) return;
  const tag = document.currentScript;
  const live = tag.dataset.server === "yes";
  const base = live ? "/" : "./";
  const choiceKey = "tn-measurement-v1";
  const quick = document.getElementById("quick");
  if (quick) quick.onclick = () => {
    const start = document.getElementById("start");
    if(live && tag.dataset.page === "home") location.assign("/live");
    else start.click();
  };
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label","Site policies");
  nav.className = "siteLinks";
  nav.innerHTML = '<a href="'+base+'privacy.html">Privacy</a><a href="'+base+'terms.html">Terms</a><button type="button">Cookies</button>';
  const header = document.querySelector("header:not(.topbar)");
  (header || document.body).append(nav);
  const banner = document.createElement("aside");
  banner.className = "consent";
  banner.setAttribute("aria-label","Cookie preferences");
  banner.innerHTML = '<b>Cookies & storage</b><p>We use browser storage for rooms and preferences. Allow optional page counts? <a href="'+base+'privacy.html">Privacy policy</a></p><button>Decline</button><button>Allow counts</button>';
  let option;
  try { option = localStorage.getItem(choiceKey); } catch {}
  banner.hidden = !!option;
  if (header) document.body.append(banner);
  else document.querySelector("main").before(banner);
  const change = nav.querySelector("button");
  change.onclick = () => {
    banner.hidden = false;
    banner.querySelector("button").focus();
  };
  let page = tag.dataset.page;
  let counted = "";
  function measure() {
    if (option !== "yes" || page === counted || navigator.globalPrivacyControl) return;
    counted = page;
    if (live) {
      fetch("/api/page-count", {method:"POST", keepalive:true,referrerPolicy:"no-referrer",
        credentials:"omit",headers:{"Content-Type":"application/json"},body:JSON.stringify({page})})
        .then(r=>{if(!r.ok)console.warn("Page count unavailable")})
        .catch(()=>console.warn("Page count unavailable"));
    } else {
      try {
        const key = "tn-count-" + page;
        localStorage.setItem(key,String(Number(localStorage.getItem(key)||0)+1));
      } catch {}
    }
  }
  function choose(value) {
    option = value;
    try {
      localStorage.setItem(choiceKey,value);
      if(value==="no") Object.keys(localStorage).filter(k=>k.startsWith("tn-count-")).forEach(k=>localStorage.removeItem(k));
    } catch {}
    banner.hidden = true;
    change.focus({preventScroll:true});
    measure();
  }
  banner.querySelectorAll("button").forEach((b,i)=>b.onclick=()=>choose(i?"yes":"no"));
  addEventListener("storage",e=>{if(e.key===choiceKey){option=e.newValue;banner.hidden=!!option;}});
  window.truPage = (id,title,description) => {
    document.title = title + " | TruNego";
    document.querySelector('meta[name=description]').content = description;
    document.querySelector('meta[property="og:title"]').content = document.title;
    document.querySelector('meta[property="og:description"]').content = description;
    page=id;
    measure();
  };
  measure();
})();
