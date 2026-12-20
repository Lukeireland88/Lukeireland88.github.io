function parseSongName(raw) {
  const cleaned = String(raw || '')
    .replace(/\.mp3$/i, '')
    .trim();
  const dashParts = cleaned.split(/\s+-\s+/);
  if (dashParts.length >= 2) {
    return {
      title: dashParts.slice(1).join(' - ').trim(),
      artist: dashParts[0].trim()
    };
  }
  const spaced = cleaned.match(/^(.+?)\s{2,}(.+)$/);
  if (spaced) {
    return {
      title: spaced[2].trim(),
      artist: spaced[1].trim()
    };
  }
  return { title: cleaned, artist: '' };
}

document.addEventListener('DOMContentLoaded', function () {
  const listEl = document.getElementById('hostBaskets');
  const summaryEl = document.getElementById('hostSummary');
  const resetBtn = document.getElementById('resetNightBtn');
  const backLink = document.getElementById('backToSongbook');
  let removing = false;

  function hidePageLoading() {
    const loading = document.getElementById('pageLoading');
    if (loading) loading.hidden = true;
  }

  function showPageLoading(message) {
    const loading = document.getElementById('pageLoading');
    if (!loading) return;
    const text = loading.querySelector('.page-loading__text');
    if (text && message) text.textContent = message;
    loading.hidden = false;
  }

  if (backLink) {
    backLink.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      showPageLoading('Loading songbook…');
      window.location.href = backLink.href;
    });
  }

  function setStatus(message) {
    hidePageLoading();
    summaryEl.textContent = '';
    listEl.replaceChildren();
    const status = document.createElement('p');
    status.className = 'host-status';
    status.textContent = message;
    listEl.appendChild(status);
  }

  function renderBaskets(baskets) {
    hidePageLoading();
    const songCount = baskets.reduce((total, basket) => total + basket.songs.length, 0);
    const peopleLabel = baskets.length === 1 ? 'person' : 'people';
    const songLabel = songCount === 1 ? 'song' : 'songs';
    summaryEl.textContent = baskets.length
      ? baskets.length + ' ' + peopleLabel + ' · ' + songCount + ' ' + songLabel
      : 'No lists yet.';

    listEl.replaceChildren();

    if (baskets.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'host-status';
      empty.textContent = 'No lists yet. Guests send theirs from My list.';
      listEl.appendChild(empty);
      return;
    }

    baskets.forEach((basket) => {
      const group = document.createElement('section');
      group.className = 'basket-group';

      const title = document.createElement('h2');
      title.className = 'basket-group__title';
      title.textContent = basket.displayName;
      group.appendChild(title);

      const songs = document.createElement('div');
      songs.className = 'queue-list host-song-list';

      basket.songs.forEach((song, index) => {
        const card = document.createElement('div');
        card.className = 'queue-card';

        const num = document.createElement('div');
        num.className = 'queue-number';
        num.textContent = song.number;

        const parsed = parseSongName(song.name);
        const copy = document.createElement('div');
        copy.className = 'queue-copy';
        const title = document.createElement('div');
        title.className = 'queue-title';
        title.textContent = parsed.title || song.name;
        copy.appendChild(title);
        if (parsed.artist) {
          const artist = document.createElement('div');
          artist.className = 'queue-artist';
          artist.textContent = parsed.artist;
          copy.appendChild(artist);
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-remove';
        btn.setAttribute('aria-label', 'Remove ' + (parsed.title || song.name) + ' from ' + basket.displayName);
        btn.dataset.deviceId = basket.id;
        btn.dataset.index = String(index);
        btn.dataset.number = song.number;
        const icon = document.createElement('i');
        icon.className = 'fas fa-times';
        icon.setAttribute('aria-hidden', 'true');
        btn.appendChild(icon);

        card.appendChild(num);
        card.appendChild(copy);
        card.appendChild(btn);
        songs.appendChild(card);
      });

      group.appendChild(songs);
      listEl.appendChild(group);
    });
  }

  listEl.addEventListener('click', async (event) => {
    const btn = event.target.closest('.btn-remove');
    if (!btn || !listEl.contains(btn) || removing) return;

    const deviceId = btn.dataset.deviceId;
    const index = parseInt(btn.dataset.index, 10);
    const songNumber = btn.dataset.number;
    if (!deviceId || Number.isNaN(index)) return;

    removing = true;
    btn.disabled = true;
    try {
      await removeSongFromBasket(deviceId, index, songNumber);
    } catch (error) {
      showSiteDialog({
        title: 'Could not remove that song',
        message: error && error.message ? error.message : 'Try again.',
        confirmText: 'OK'
      });
      btn.disabled = false;
    } finally {
      removing = false;
    }
  });

  resetBtn.addEventListener('click', async () => {
    const confirmed = await showSiteDialog({
      title: 'Reset night?',
      message: 'This clears every list for this karaoke night.',
      confirmText: 'Reset night',
      cancelText: 'Cancel',
      danger: true
    });
    if (!confirmed) return;

    resetBtn.disabled = true;
    try {
      await resetNight();
    } catch (error) {
      showSiteDialog({
        title: 'Could not reset the night',
        message: error && error.message ? error.message : 'Try again.',
        confirmText: 'OK'
      });
    } finally {
      resetBtn.disabled = false;
    }
  });

  try {
    listenToBaskets(renderBaskets, (error) => {
      const code = error && error.code ? String(error.code) : '';
      if (code.indexOf('permission-denied') !== -1) {
        setStatus('Firestore blocked this page. Publish the rules in firestore.rules, then refresh.');
        return;
      }
      setStatus('Could not load the lists. Check your connection and refresh.');
    });
  } catch (error) {
    setStatus(error && error.message ? error.message : 'Could not load the lists.');
    resetBtn.disabled = true;
  }

  const backToTop = document.getElementById('backToTop');
  function updateBackToTop() {
    if (!backToTop) return;
    backToTop.hidden = window.scrollY < 320;
  }
  if (backToTop) {
    backToTop.addEventListener('click', () => {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }
  updateBackToTop();
  window.addEventListener('scroll', updateBackToTop, { passive: true });
});
