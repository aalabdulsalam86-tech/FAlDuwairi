/* مدرستي — shared behaviour: mobile menu. */
(function(){
  var nav=document.querySelector(".nav"),btn=nav&&nav.querySelector(".nav__toggle");
  if(!btn)return;
  function set(open){nav.classList.toggle("is-open",open);btn.setAttribute("aria-expanded",open?"true":"false");btn.setAttribute("aria-label",open?"إغلاق القائمة":"فتح القائمة");document.body.style.overflow=open?"hidden":""}
  btn.addEventListener("click",function(){set(!nav.classList.contains("is-open"))});
  nav.querySelectorAll(".nav__links a").forEach(function(a){a.addEventListener("click",function(){set(false)})});
  document.addEventListener("keydown",function(e){if(e.key==="Escape"&&nav.classList.contains("is-open")){set(false);btn.focus()}});
  window.addEventListener("resize",function(){if(innerWidth>1023&&nav.classList.contains("is-open"))set(false)});
})();
