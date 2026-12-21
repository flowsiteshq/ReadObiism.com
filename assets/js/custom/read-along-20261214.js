/* Licensed, paragraph-synchronized read-along player. Audio is requested only on play. */
(() => {
  let dispose = () => {};
  window.OBI_READ_ALONG = {
    stop() { dispose(); dispose = () => {}; },
    mount({ reading, sectionId, sessionId, deviceToken, enabled, apiFetch }) {
      this.stop();
      if (!enabled) return;
      const paragraphs = [...reading.querySelectorAll('p[data-paragraph]')];
      if (!paragraphs.length) return;
      const ui = document.createElement('section');
      ui.className = 'read-along-player';
      ui.setAttribute('aria-label', 'Read Along audio player');
      ui.innerHTML = '<div class="read-along-title"><strong>Read Along</strong><span class="read-along-status" role="status">Ready to listen</span></div><div class="read-along-controls"><button type="button" data-back aria-label="Previous paragraph">&#x23EE;</button><button type="button" data-play>Play</button><button type="button" data-next aria-label="Next paragraph">&#x23ED;</button><button type="button" data-stop>Stop</button><label>Speed <select aria-label="Narration speed"><option value=".8">0.8x</option><option selected value="1">1x</option><option value="1.2">1.2x</option><option value="1.5">1.5x</option></select></label></div>';
      reading.querySelector('h1')?.after(ui);
      const status = ui.querySelector('[role=status]'), play = ui.querySelector('[data-play]');
      const speed = ui.querySelector('select');
      let index = 0, generation = 0, playing = false, audio = null, abort = null, url = '', utterance = null, paused = false, fallback = false;
      const mark = () => paragraphs.forEach((p, i) => p.classList.toggle('read-along-active', playing && i === index));
      const stopMedia = () => { generation++; abort?.abort(); abort = null; if (audio) { audio.pause(); audio.src = ''; audio = null; } if (url) { URL.revokeObjectURL(url); url = ''; } if (utterance && window.speechSynthesis) window.speechSynthesis.cancel(); utterance = null; paused = false; };
      const stop = () => { stopMedia(); playing = false; play.textContent = 'Play'; status.textContent = 'Ready to listen'; mark(); };
      const end = () => { if (!playing) return; index++; if (index >= paragraphs.length) { index = 0; stop(); status.textContent = 'Chapter complete'; return; } void start(); };
      const browserVoice = (id) => {
        if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) { stop(); status.textContent = 'Audio unavailable. Try another browser or reconnect.'; return; }
        fallback = true; utterance = new SpeechSynthesisUtterance(paragraphs[index].textContent.replace(/[\u200B-\u200F\u2060\uFEFF]/g, ''));
        const voices = window.speechSynthesis.getVoices();
        utterance.voice = voices.find(v => v.lang === 'en-NG' && v.localService) || voices.find(v => v.lang.startsWith('en') && v.localService) || voices.find(v => v.lang.startsWith('en')) || null;
        utterance.lang = utterance.voice?.lang || 'en'; utterance.rate = Number(speed.value); utterance.onend = () => { if (id === generation) end(); }; utterance.onerror = () => { if (id === generation) { stop(); status.textContent = 'On-device narration is unavailable.'; } };
        status.textContent = 'Device voice - paragraph ' + (index + 1) + ' of ' + paragraphs.length;
        window.speechSynthesis.speak(utterance);
      };
      async function start() {
        stopMedia(); const id = generation; playing = true; paused = false; play.textContent = 'Pause'; mark();
        paragraphs[index].scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        status.textContent = 'Loading paragraph ' + (index + 1) + ' of ' + paragraphs.length + '...';
        if (fallback) { browserVoice(id); return; }
        try {
          abort = new AbortController();
          const res = await apiFetch('/api/narration', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session_id: sessionId, device_token: deviceToken, section_id: sectionId, paragraph_index: index }), signal: abort.signal });
          if (id !== generation) return;
          if (res.status === 401 || res.status === 403) { stop(); status.textContent = 'Read Along access is no longer active.'; return; }
          if (!res.ok) throw Error('Narration unavailable');
          const blob = await res.blob(); if (id !== generation) return;
          if (!blob.type.startsWith('audio/')) throw Error('Invalid audio');
          url = URL.createObjectURL(blob); audio = new Audio(url); audio.playbackRate = Number(speed.value);
          audio.onended = () => { if (id === generation) end(); }; audio.onerror = () => { if (id === generation) browserVoice(id); };
          status.textContent = 'Paragraph ' + (index + 1) + ' of ' + paragraphs.length;
          await audio.play();
        } catch (e) { if (id === generation && e.name !== 'AbortError') browserVoice(id); }
      }
      play.onclick = () => { if (!playing) { void start(); return; } if (paused) { paused = false; play.textContent = 'Pause'; if (audio) void audio.play(); else window.speechSynthesis?.resume(); return; } if (!audio && !utterance) { stop(); return; } paused = true; play.textContent = 'Resume'; if (audio) audio.pause(); else window.speechSynthesis?.pause(); };
      ui.querySelector('[data-stop]').onclick = stop;
      ui.querySelector('[data-back]').onclick = () => { index = Math.max(0, index - 1); void start(); };
      ui.querySelector('[data-next]').onclick = () => { index = Math.min(paragraphs.length - 1, index + 1); void start(); };
      speed.onchange = () => { if (audio) audio.playbackRate = Number(speed.value); else if (playing) void start(); };
      dispose = () => { stop(); ui.remove(); };
    }
  };
  window.addEventListener('pagehide', () => window.OBI_READ_ALONG.stop());
})();
