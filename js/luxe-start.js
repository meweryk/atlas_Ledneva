// Автозапуск из Атласа и возврат в него
  if (window.top === window.self && !new URLSearchParams(location.search).has('freqs')) {
      window.location.replace('./index.html#lakes');
  }

  function goBackToAtlas() {
      if (window.history.length > 1 && document.referrer) {
          window.history.back();
      } else if (document.referrer) {
          window.location.href = document.referrer;
      } else {
          window.location.href = 'index.html';
      }
  }

  document.addEventListener('DOMContentLoaded', () => {
      const urlParams = new URLSearchParams(window.location.search);
      const freqs = urlParams.get('freqs');
      const autoPlay = urlParams.get('autoPlay');

      if (freqs && autoPlay === '1') {
          const cleanFreqs = decodeURIComponent(freqs);

          const inputEl = document.getElementById('freqInput')
              || document.querySelector('input[type="text"]')
              || document.querySelector('textarea');

          if (inputEl) {
              inputEl.value = cleanFreqs;
              inputEl.dispatchEvent(new Event('input', { bubbles: true }));
              inputEl.dispatchEvent(new Event('change', { bubbles: true }));
          }

          const playBtn = document.getElementById('btnPlay')
              || document.getElementById('btnShowPlay')
              || Array.from(document.querySelectorAll('button, input[type="button"]'))
                  .find(el => el.textContent.includes('Показать') || el.value?.includes('Показать'));

          if (playBtn) {
              setTimeout(() => {
                  playBtn.click();
              }, 300);
          }
      }
  });
