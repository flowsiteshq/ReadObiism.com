(() => {
  const form = document.getElementById('guide-form');
  const status = document.getElementById('guide-status');
  const preface = document.getElementById('preface-text');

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

  function mountSalesCarousel() {
    const root = document.querySelector('[data-sales-carousel]');
    const viewport = root?.querySelector('[data-carousel-viewport]');
    const slides = [...(root?.querySelectorAll('[data-carousel-slide]') || [])];
    const dots = [...(root?.querySelectorAll('[data-carousel-dot]') || [])];
    const status = root?.querySelector('[data-carousel-status]');
    if (!root || !viewport || slides.length < 2) return;

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let current = 0;
    let autoTimer = null;
    let carouselVisible = true;
    let userInteracting = false;
    const setCurrent = (next, shouldScroll = false) => {
      current = (next + slides.length) % slides.length;
      slides.forEach((slide, index) => slide.setAttribute('aria-current', String(index === current)));
      dots.forEach((dot, index) => dot.setAttribute('aria-selected', String(index === current)));
      if (status) status.textContent = `${current + 1} / ${slides.length}`;
      if (shouldScroll) {
        slides[current].scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest', inline: 'start' });
      }
    };
    root.querySelector('[data-carousel-prev]')?.addEventListener('click', () => setCurrent(current - 1, true));
    root.querySelector('[data-carousel-next]')?.addEventListener('click', () => setCurrent(current + 1, true));
    dots.forEach((dot, index) => dot.addEventListener('click', () => setCurrent(index, true)));
    viewport.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') { event.preventDefault(); setCurrent(current - 1, true); }
      if (event.key === 'ArrowRight') { event.preventDefault(); setCurrent(current + 1, true); }
    });
    const stopAuto = () => {
      if (autoTimer) window.clearInterval(autoTimer);
      autoTimer = null;
    };
    const startAuto = () => {
      stopAuto();
      if (reduceMotion || document.hidden || !carouselVisible || userInteracting) return;
      autoTimer = window.setInterval(() => setCurrent(current + 1, true), 6000);
    };
    root.addEventListener('mouseenter', () => { userInteracting = true; stopAuto(); });
    root.addEventListener('mouseleave', () => { userInteracting = false; startAuto(); });
    root.addEventListener('focusin', () => { userInteracting = true; stopAuto(); });
    root.addEventListener('focusout', (event) => {
      if (!root.contains(event.relatedTarget)) { userInteracting = false; startAuto(); }
    });
    root.addEventListener('pointerdown', () => { userInteracting = true; stopAuto(); }, { passive: true });
    root.addEventListener('pointerup', () => {
      window.setTimeout(() => { userInteracting = false; startAuto(); }, 8000);
    }, { passive: true });
    document.addEventListener('visibilitychange', () => document.hidden ? stopAuto() : startAuto());
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            setCurrent(slides.indexOf(entry.target));
          }
        });
      }, { root: viewport, threshold: [0.6] });
      slides.forEach((slide) => observer.observe(slide));
      const pageObserver = new IntersectionObserver((entries) => {
        carouselVisible = Boolean(entries[0]?.isIntersecting);
        if (carouselVisible) startAuto(); else stopAuto();
      }, { threshold: 0.2 });
      pageObserver.observe(root);
    }
    setCurrent(0);
    startAuto();
  }
  mountSalesCarousel();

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
