// Explicit cover controls keep the book inspectable, keyboard-friendly and still.
(() => {
  const stage = document.getElementById('book-stage');
  const spin = stage?.querySelector('.cover-spin');
  const front = document.getElementById('book-front');
  const back = document.getElementById('book-back');
  if (spin && front && back) {
    const show = (reverse) => {
      spin.classList.toggle('is-back', reverse);
      front.setAttribute('aria-pressed', String(!reverse));
      back.setAttribute('aria-pressed', String(reverse));
      spin.querySelector('.cover-front')?.setAttribute('aria-hidden', String(reverse));
      spin.querySelector('.cover-back')?.setAttribute('aria-hidden', String(!reverse));
    };
    front.addEventListener('click', () => show(false));
    back.addEventListener('click', () => show(true));
  }
  const portrait = document.querySelector('.hero .portrait');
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
  const preface = document.getElementById('preface-text');
  document.querySelector('.interlude-link')?.addEventListener('click', () => { if(preface) preface.open=true; });
})();
