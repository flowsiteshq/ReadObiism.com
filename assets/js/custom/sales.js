(() => {
  const form = document.getElementById('guide-form');
  const status = document.getElementById('guide-status');
  const preface = document.getElementById('preface-text');
  const priceStatus = document.getElementById('sales-price-status');
  const heroPrice = document.getElementById('sales-hero-price');
  const heroOriginalPrice = document.getElementById('sales-hero-original-price');
  const heroDiscount = document.getElementById('sales-hero-discount');
  const finalPrice = document.getElementById('sales-final-price');

  function mountHeroStory() {
    const heading = document.getElementById('sales-hero-typing');
    const factText = document.getElementById('sales-fact-text');
    const factSource = document.getElementById('sales-fact-source');
    if (!heading || !factText || !factSource) return;

    const prefix = heading.querySelector('[data-typing-prefix]');
    const emphasis = heading.querySelector('[data-typing-emphasis]');
    const caret = heading.querySelector('.sales-typing-caret');
    const facts = [
      {
        text: 'Peter Obi served two terms as Governor of Anambra State. OBI-ISM asks what a public life can teach us about responsibility, character, and success.',
        source: 'Explore the source',
        href: 'https://researchbriefings.files.parliament.uk/documents/CBP-9738/CBP-9738.pdf#page=8',
      },
      {
        text: 'Before public office, he built a career in business and banking — a useful lens on money, stewardship, and long-term thinking.',
        source: 'Explore the source',
        href: 'https://nigeriareposit.nln.gov.ng/server/api/core/bitstreams/b7f5e122-d96d-4922-be8e-46ab8c01baaf/content#page=39',
      },
      {
        text: 'His national journey has included a vice-presidential run in 2019 and a presidential run in 2023. The book looks beyond the headlines to the principles.',
        source: 'Explore the source',
        href: 'https://researchbriefings.files.parliament.uk/documents/CBP-9738/CBP-9738.pdf#page=8',
      },
      {
        text: 'The 2023 election record lists Peter Obi among Nigeria’s presidential candidates — a public life many readers already have questions about.',
        source: 'View the INEC list',
        href: 'https://wp1.inecnigeria.org/wp-content/uploads/2022/09/Final-List-of-Candidates-for-National-Elections-1.pdf#page=3',
      },
    ];
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const originalPrefix = prefix?.textContent || '';
    const originalEmphasis = emphasis?.textContent || '';

    if (prefix && emphasis && !reduceMotion) {
      prefix.textContent = '';
      emphasis.textContent = '';
      let prefixIndex = 0;
      let emphasisIndex = 0;
      const typeHeading = () => {
        if (prefixIndex <= originalPrefix.length) {
          prefix.textContent = originalPrefix.slice(0, prefixIndex++);
          window.setTimeout(typeHeading, 34);
          return;
        }
        if (emphasisIndex <= originalEmphasis.length) {
          emphasis.textContent = originalEmphasis.slice(0, emphasisIndex++);
          window.setTimeout(typeHeading, 42);
          return;
        }
        caret?.classList.add('is-complete');
      };
      typeHeading();
    } else {
      caret?.classList.add('is-complete');
    }

    let factIndex = 0;
    const showFact = (nextIndex) => {
      const fact = facts[nextIndex];
      const panel = factText.closest('.sales-did-you-know');
      const update = () => {
        factText.textContent = fact.text;
        factSource.textContent = fact.source;
        factSource.href = fact.href;
        panel?.classList.remove('is-changing');
      };
      if (reduceMotion) {
        update();
        return;
      }
      panel?.classList.add('is-changing');
      window.setTimeout(update, 220);
    };
    window.setInterval(() => {
      factIndex = (factIndex + 1) % facts.length;
      showFact(factIndex);
    }, 5600);
  }
  mountHeroStory();

  function mountBookPreview() {
    const preview = document.querySelector('#preface .preface-preview');
    if (!preview || preview.dataset.bookMounted === 'true') return;
    preview.dataset.bookMounted = 'true';
    preview.classList.add('sales-book-preview');

    const interior = document.createElement('div');
    interior.className = 'sales-book-interior';
    while (preview.firstChild) interior.append(preview.firstChild);

    const cover = document.createElement('button');
    cover.type = 'button';
    cover.className = 'sales-book-cover';
    cover.setAttribute('aria-label', 'Open the OBI-ISM preface preview');
    cover.innerHTML = '<span class="sales-book-cover-frame"><img src="/assets/images/obi_ism_book_cover.png" alt="OBI-ISM book cover"></span><span class="sales-book-cover-copy"><strong>A LIVE PREVIEW</strong><small>Read the preface inside</small></span>';

    const controls = document.createElement('div');
    controls.className = 'sales-book-controls';
    controls.innerHTML = '<span class="sales-book-live"><i aria-hidden="true"></i> LIVE PREVIEW · PREFACE</span><button type="button" data-book-open>OPEN THE BOOK</button><button type="button" data-book-close hidden>CLOSE BOOK</button>';

    preview.append(cover, interior, controls);
    const openButton = controls.querySelector('[data-book-open]');
    const closeButton = controls.querySelector('[data-book-close]');
    const setOpen = (open) => {
      preview.classList.toggle('is-open', open);
      cover.setAttribute('aria-hidden', String(open));
      cover.tabIndex = open ? -1 : 0;
      openButton.hidden = open;
      closeButton.hidden = !open;
      if (open && preface) preface.open = true;
      if (!open) cover.focus({ preventScroll: true });
    };
    const requestOpen = () => {
      const leadGate = window.OBI_PREFACE_LEAD_GATE;
      if (leadGate?.open) {
        leadGate.open({
          source: 'sales_book_preview',
          leadMagnet: 'book_preview',
          onProceed: () => setOpen(true),
        });
        return;
      }
      setOpen(true);
    };
    cover.addEventListener('click', requestOpen);
    openButton.addEventListener('click', requestOpen);
    closeButton.addEventListener('click', () => setOpen(false));
    preview.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && preview.classList.contains('is-open')) {
        event.preventDefault();
        setOpen(false);
      }
    });
  }
  mountBookPreview();

  async function loadPrice() {
    if (!heroPrice && !finalPrice && !priceStatus) return;
    if (priceStatus) {
      priceStatus.hidden = true;
      priceStatus.textContent = '';
    }
    try {
      const data = await (window.OBI_PRICING_PROMISE || window.OBI_REFRESH_PRICING?.());
      const sale = data.promotion?.active ? data.sale : null;
      const originalNgn = data.NGN;
      const originalUsd = data.USD;
      const ngn = sale?.NGN || data.NGN;
      const usd = sale?.USD || data.USD;
      if (!ngn?.formatted || !usd?.formatted || !Number.isInteger(data.accessDays)) throw new Error();
      if (heroPrice) heroPrice.textContent = `${ngn.formatted} NGN or ${usd.formatted} USD`;
      const promotionActive = Boolean(data.promotion?.active && sale?.NGN && sale?.USD);
      if (heroOriginalPrice) {
        heroOriginalPrice.textContent = `${originalNgn.formatted} NGN or ${originalUsd.formatted} USD`;
        heroOriginalPrice.hidden = !promotionActive;
      }
      if (heroDiscount) {
        heroDiscount.textContent = promotionActive ? `${data.promotion.percent}% OFF` : '';
        heroDiscount.hidden = !promotionActive;
      }
      if (finalPrice) finalPrice.textContent = `${ngn.formatted} NGN or ${usd.formatted} USD · ${data.accessDays}-day digital access`;
      const accessEl = document.getElementById('sales-access-duration');
      if (accessEl) accessEl.textContent = `Access lasts ${data.accessDays} days from purchase.`;
      const transferStatus = document.getElementById('sales-transfer-status');
      document.body.classList.add('sales-price-ready');
      if (transferStatus) transferStatus.textContent = "Sign in on another device to continue reading. No transfer fees.";
    } catch {
      if (heroPrice) heroPrice.textContent = 'Current price unavailable';
      if (finalPrice) finalPrice.textContent = 'Current price unavailable';
      if (priceStatus) {
        priceStatus.hidden = false;
        priceStatus.textContent = 'Live pricing could not be confirmed. ';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Try again';
        retry.addEventListener('click', () => {
          window.OBI_PRICING_PROMISE = null;
          void loadPrice();
        });
        priceStatus.append(retry);
      }
    }
  }
  void loadPrice();

  document.querySelectorAll('a[href="#preface"]').forEach((link) =>
    link.addEventListener('click', () => {
      if (preface) preface.open = true;
    }),
  );

  const stickyBar = document.getElementById('sales-sticky-bar');
  const stickyClose = document.getElementById('sales-sticky-close');
  if (stickyBar && 'IntersectionObserver' in window) {
    let pastHero = false;
    let editionVisible = false;
    let dismissed = false;
    const syncSticky = () => {
      stickyBar.hidden = dismissed || !pastHero || editionVisible;
    };
    stickyClose?.addEventListener('click', () => {
      dismissed = true;
      syncSticky();
    });
    const hero = document.getElementById('sales-hero');
    const edition = document.getElementById('edition');
    if (hero) {
      new IntersectionObserver((entries) => {
        pastHero = !entries[0].isIntersecting;
        syncSticky();
      }, { threshold: 0.1 }).observe(hero);
    }
    if (edition) {
      new IntersectionObserver((entries) => {
        editionVisible = entries[0].isIntersecting;
        syncSticky();
      }, { threshold: 0.15 }).observe(edition);
    }
  }

  if (form && status) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button');
      button.disabled = true;
      status.textContent = 'Preparing your guide…';
      try {
        const response = await window.OBI_API.fetch('/api/guide/request', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            email: document.getElementById('guide-email').value,
            name: document.getElementById('guide-name').value,
            marketing: document.getElementById('guide-marketing').checked,
            source: form.dataset.guideSource || 'sales',
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Please try again.');
        window.OBI_ANALYTICS?.track('guide_signup');
        status.textContent = result.emailed
          ? 'Your guide is on its way. You can also read it now.'
          : 'Your guide is ready to read now. We could not send the email; please try again later.';
        if ((form.dataset.guideSource || 'sales') !== 'guide') {
          const link = document.createElement('a');
          link.href = '/guide';
          link.textContent = ' Open the guide →';
          status.append(link);
        }
      } catch (error) {
        status.textContent = `${error.message || 'Please try again.'} You can still read the guide online.`;
      } finally {
        button.disabled = false;
      }
    });
  }
})();
