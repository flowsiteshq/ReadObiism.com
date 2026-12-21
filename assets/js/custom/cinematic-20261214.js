// Public homepage motion controls and optional editorial entrance transitions.
(() => {
  const portrait = document.querySelector('.hero .portrait, .sales-hero .portrait');
  const video = document.getElementById('hero-video');
  const motion = document.getElementById('motion-control');
  const hidePortrait = () => portrait?.classList.add('is-unavailable');
  portrait?.addEventListener('error', hidePortrait);
  if (portrait?.complete && !portrait.naturalWidth) hidePortrait();
  const filmUnavailable = () => { if (motion) { motion.hidden = true; } };
  video?.addEventListener('error', filmUnavailable);
  video?.querySelector('source')?.addEventListener('error', filmUnavailable);
  if (video?.error) filmUnavailable();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('story-in-view'); observer.unobserve(entry.target); } });
    }, {threshold: .15});
    document.querySelectorAll('.publication-copy, .editorial-interlude blockquote, .preface-intro, .principle, .edition-grid > div').forEach(el => observer.observe(el));
  }
  const account = document.getElementById('account-link');
  const signup = document.getElementById('signup-link');
  if (account && signup) {
    const syncAccount = () => { signup.hidden = account.getAttribute('href') !== '/login'; };
    new MutationObserver(syncAccount).observe(account, {attributes:true,attributeFilter:['href']});
    syncAccount();
  }
})();
