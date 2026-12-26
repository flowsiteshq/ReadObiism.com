/* Licensed, paragraph-synchronized playback. Never prefetch paid narration. */
(() => {
  let dispose = () => {};
  window.OBI_READ_ALONG = {
    stop() { dispose(); dispose = () => {}; },
    mount({ reading, sectionId, sessionId, deviceToken, enabled, apiFetch }) {
      this.stop();
      const heading = reading.querySelector('h1');
      const paragraphs = [...reading.querySelectorAll('p[data-paragraph]')];
      if (!enabled || !heading || !paragraphs.length) return;

      const ui = document.createElement('section');
      ui.className = 'read-along-player';
      ui.setAttribute('aria-label', 'Read Along audio player');
      ui.innerHTML = `
        <div class="read-along-title">
          <strong>Read Along</strong>
          <span class="read-along-status" role="status" aria-atomic="true">Ready to listen</span>
        </div>
        <div class="read-along-controls">
          <button type="button" data-back aria-label="Previous paragraph">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M2 2h2v12H2zM14 2v12L5 8z"/></svg>
          </button>
          <button type="button" data-play>Play</button>
          <button type="button" data-next aria-label="Next paragraph">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M12 2h2v12h-2zM2 2v12l9-6z"/></svg>
          </button>
          <button type="button" data-stop>Stop</button>
          <label>Speed <select aria-label="Narration speed">
            <option value=".8">0.8×</option><option selected value="1">1×</option>
            <option value="1.2">1.2×</option><option value="1.5">1.5×</option>
          </select></label>
        </div>`;
      heading.after(ui);
      const status = ui.querySelector('[role=status]');
      const play = ui.querySelector('[data-play]');
      const back = ui.querySelector('[data-back]');
      const next = ui.querySelector('[data-next]');
      const speed = ui.querySelector('select');
      const audio = new Audio();
      let index = 0, current = null;

      function update(message) {
        play.textContent = !current ? 'Play' : current.paused ? 'Resume' : 'Pause';
        back.disabled = index === 0;
        next.disabled = index === paragraphs.length - 1;
        status.textContent = message || [
          current.paused ? 'Paused' : '', current.voice, `Paragraph ${index + 1} of ${paragraphs.length}`
        ].filter(Boolean).join(' · ');
        ui.classList.toggle('is-active', !!current);
        if (current) reading.style.setProperty('--player-height', ui.offsetHeight + 'px');
      }

      function stop(message = 'Ready to listen') {
        const old = current;
        current = null;
        if (old) {
          old.controller.abort();
          paragraphs[index].classList.remove('read-along-active');
          audio.onended = audio.onerror = null;
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
          if (old.url) URL.revokeObjectURL(old.url);
          if (old.utterance) {
            window.speechSynthesis.cancel();
            if (old.paused) window.speechSynthesis.resume();
          }
        }
        update(message);
      }

      function advance(job) {
        if (current !== job) return;
        if (index + 1 < paragraphs.length) {
          // Cached recordings may still be available when synthesis is offline.
          void start(index + 1, job.device && !job.checkCache);
        } else {
          stop();
          index = 0;
          update('Chapter complete');
        }
      }

      function deviceVoice(job) {
        if (current !== job || job.device) return;
        job.device = true; // A decoder failure can fire both "error" and a rejected play().
        audio.onerror = audio.onended = null;
        audio.pause();
        job.voice = 'Device voice';
        update();
        if (job.paused) return;
        speak(job);
      }

      function speak(job) {
        const synth = window.speechSynthesis;
        if (!synth || !window.SpeechSynthesisUtterance) {
          stop('Narration is unavailable. Press Play to retry.');
          return;
        }
        const text = paragraphs[index].textContent.replace(/[\u200B-\u200F\u2060\uFEFF]/g, '');
        const speech = job.utterance = new SpeechSynthesisUtterance(text);
        const voices = synth.getVoices();
        speech.voice = voices.find(v => v.lang === 'en-NG' && v.localService)
          || voices.find(v => v.lang.startsWith('en') && v.localService)
          || voices.find(v => v.lang.startsWith('en')) || null;
        speech.lang = speech.voice?.lang || 'en';
        speech.rate = Number(speed.value);
        speech.onend = () => advance(job);
        speech.onerror = () => {
          if (current === job) stop('Device voice unavailable. Press Play to retry narration.');
        };
        synth.speak(speech);
      }

      async function playAudio(job) {
        audio.playbackRate = Number(speed.value);
        try { await audio.play(); }
        catch (error) {
          if (current !== job || job.paused || job.device) return;
          if (error.name === 'NotAllowedError') {
            // Preserve the downloaded paragraph for a direct tap on restrictive browsers.
            job.paused = true;
            update('Tap Resume to hear the narrator.');
          } else if (error.name !== 'AbortError') deviceVoice(job);
        }
      }

      async function start(target, device = false, checkCache = false) {
        stop();
        index = target;
        const job = current = { controller: new AbortController(), voice: 'Loading', checkCache };
        update();
        const paragraph = paragraphs[index];
        paragraph.classList.add('read-along-active');
        paragraph.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        if (device) return deviceVoice(job);

        // Prime this same audio element during the initial tap with 5 ms of silent PCM.
        if (navigator.userActivation?.isActive) {
          audio.src = 'data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YVAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
          audio.play().catch(() => {});
        }
        try {
          const res = await apiFetch('/api/narration', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ session_id: sessionId, device_token: deviceToken, section_id: sectionId, paragraph_index: index }),
            signal: job.controller.signal
          });
          if (current !== job) return;
          if (res.status === 401 || res.status === 403) {
            stop('Read Along access has ended. Sign in again to check your membership.');
            return;
          }
          job.checkCache = res.headers.get('X-Narration-Cache') === 'enabled';
          if (!res.ok) return deviceVoice(job);
          const blob = await res.blob();
          if (current !== job) return;
          if (!blob.size || !blob.type.startsWith('audio/')) return deviceVoice(job);
          job.voice = res.headers.get('X-Narrator-Name') || 'Narrator';
          job.url = URL.createObjectURL(blob);
          audio.src = job.url;
          audio.onended = () => advance(job);
          audio.onerror = () => deviceVoice(job);
          update();
          if (!job.paused) void playAudio(job);
        } catch {
          if (current === job) deviceVoice(job);
        }
      }

      play.onclick = () => {
        const job = current;
        if (!job) return void start(index);
        if (job.paused && job.utterance && job.utterance.rate !== Number(speed.value)) {
          return void start(index, true, job.checkCache);
        }
        job.paused = !job.paused;
        update();
        if (job.paused) {
          if (job.utterance) window.speechSynthesis.pause();
          else audio.pause();
        } else if (job.utterance) window.speechSynthesis.resume();
        else if (job.device) speak(job);
        else if (job.url) void playAudio(job);
      };
      ui.querySelector('[data-stop]').onclick = () => stop();
      back.onclick = () => void start(index - 1);
      next.onclick = () => void start(index + 1);
      speed.onchange = () => {
        if (current?.utterance && !current.paused) void start(index, true, current.checkCache);
        else audio.playbackRate = Number(speed.value);
      };
      update('Ready to listen');

      // The reader replaces its entire shell if the server revokes a session.
      const observer = new MutationObserver(() => {
        if (!ui.isConnected) window.OBI_READ_ALONG.stop();
      });
      observer.observe(reading, { childList: true });
      const app = reading.closest('#app');
      if (app) observer.observe(app, { childList: true });
      const halt = () => stop();
      window.addEventListener('pagehide', halt);
      dispose = () => {
        observer.disconnect();
        window.removeEventListener('pagehide', halt);
        stop();
        reading.style.removeProperty('--player-height');
        ui.remove();
      };
    }
  };
})();
