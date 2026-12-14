// Preserve legacy links, gift deep links and payment cancellation/resume URLs.
(() => {
  const params = new URLSearchParams(location.search);
  const redirect = () => {
    if (location.hash === '#edition' || params.has('checkout') || params.get('purchase') === 'cancelled' || params.get('gift') === '1') {
      location.replace('/checkout.html' + location.search + '#edition');
    }
  };
  redirect();
  window.addEventListener('hashchange', redirect);
})();
