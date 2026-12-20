// Cached merged pools: keys "A", "B", "AB" (sorted by song number)
const poolCache = {};
let queue = [];

/** Lowercase, drop spaces & punctuation so "simplyred" matches "Simply Red - ….mp3" */
function normalizeForSearch(s) {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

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

function fillSongCopy(container, rawName) {
  const parsed = parseSongName(rawName);
  const title = document.createElement('div');
  title.className = container.classList.contains('queue-copy') ? 'queue-title' : 'song-title';
  title.textContent = parsed.title || rawName;
  container.appendChild(title);
  if (parsed.artist) {
    const artist = document.createElement('div');
    artist.className = container.classList.contains('queue-copy') ? 'queue-artist' : 'song-artist';
    artist.textContent = parsed.artist;
    container.appendChild(artist);
  }
}

document.addEventListener('DOMContentLoaded', function () {
  const songTable = document.getElementById('songTable');
  const loadingIndicator = document.getElementById('loading');
  const searchInput = document.getElementById('searchInput');
  const driveFilterA = document.getElementById('driveFilterA');
  const driveFilterB = document.getElementById('driveFilterB');
  const libraryMenuSummary = document.getElementById('libraryMenuSummary');
  const libraryMenuBtn = document.getElementById('libraryMenuBtn');
  const libraryMenu = document.getElementById('libraryMenu');
  const shareDropdown = document.getElementById('shareDropdown');
  const shareMenu = document.getElementById('shareMenu');
  const browseView = document.getElementById('browseView');
  const listView = document.getElementById('listView');
  const tabBrowse = document.getElementById('tabBrowse');
  const tabList = document.getElementById('tabList');
  const deskBrowse = document.getElementById('deskBrowse');
  const deskList = document.getElementById('deskList');
  const deskBrowseList = document.getElementById('deskBrowseList');
  const deskListList = document.getElementById('deskListList');
  const headerTagline = document.getElementById('headerTagline');
  const batchSize = 1000;
  let currentIndex = 0;
  let loading = false;
  let filteredSongs = [];
  let searchDebounceTimer = null;

  function setSongTableBusy(busy) {
    songTable.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function closeMenus(except) {
    [
      [libraryMenuBtn, libraryMenu],
      [shareDropdown, shareMenu]
    ].forEach(([button, menu]) => {
      if (!button || !menu || menu === except) return;
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    });
  }

  function toggleMenu(button, menu) {
    if (!button || !menu) return;
    const open = menu.hidden;
    closeMenus(open ? menu : null);
    menu.hidden = !open;
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function setView(view) {
    const showList = view === 'list';
    browseView.hidden = showList;
    listView.hidden = !showList;
    tabBrowse.classList.toggle('is-active', !showList);
    tabList.classList.toggle('is-active', showList);
    tabBrowse.toggleAttribute('aria-current', !showList);
    tabList.toggleAttribute('aria-current', showList);
    [
      [deskBrowse, deskList],
      [deskBrowseList, deskListList]
    ].forEach(([browseBtn, listBtn]) => {
      if (!browseBtn || !listBtn) return;
      browseBtn.classList.toggle('is-active', !showList);
      listBtn.classList.toggle('is-active', showList);
      browseBtn.toggleAttribute('aria-current', !showList);
      listBtn.toggleAttribute('aria-current', showList);
    });
    if (headerTagline) {
      headerTagline.textContent = 'Find your next song.';
    }
    closeMenus();
    hideSendLive();
    window.scrollTo(0, 0);
    updateBackToTop();
    const nextHash = showList ? '#list' : '#browse';
    if (location.hash !== nextHash) {
      history.replaceState(null, '', nextHash);
    }
  }

  /**
   * Merges selected libraries (numbers are unique across A/B), sorted by song number.
   * Empty array when neither library is checked.
   */
  function getSongPool() {
    const useA = driveFilterA.checked;
    const useB = driveFilterB.checked;
    if (!useA && !useB) {
      return [];
    }
    const key = `${useA ? 'A' : ''}${useB ? 'B' : ''}`;
    if (poolCache[key]) {
      return poolCache[key];
    }
    const parts = [];
    if (useA) parts.push(...songList['A']);
    if (useB) parts.push(...songList['B']);
    parts.sort((x, y) =>
      String(x.number).localeCompare(String(y.number), undefined, {
        numeric: true,
        sensitivity: 'base'
      })
    );
    poolCache[key] = parts;
    return parts;
  }

  function updateLibrarySummary() {
    if (!libraryMenuSummary) return;
    const useA = driveFilterA.checked;
    const useB = driveFilterB.checked;
    if (useA && !useB) {
      libraryMenuSummary.textContent = 'Memory card';
    } else if (!useA && useB) {
      libraryMenuSummary.textContent = 'Main database';
    } else if (useA && useB) {
      libraryMenuSummary.textContent = 'Both libraries';
    } else {
      libraryMenuSummary.textContent = 'None selected';
    }
  }

  function queuedNumbers() {
    return new Set(queue.map((song) => song.number));
  }

  function syncAddButtons() {
    const numbers = queuedNumbers();
    songTable.querySelectorAll('.btn-add').forEach((btn) => {
      const added = numbers.has(btn.dataset.number);
      btn.classList.toggle('is-added', added);
      const icon = btn.querySelector('i');
      if (icon) {
        icon.className = added ? 'fas fa-check' : 'fas fa-plus';
      }
    });
  }

  function renderBatch(startIndex, endIndex) {
    setSongTableBusy(true);
    const fragment = document.createDocumentFragment();
    const songsToRender = filteredSongs.slice(startIndex, endIndex);
    const numbers = queuedNumbers();

    songsToRender.forEach((song) => {
      const parsed = parseSongName(song.name);
      const card = document.createElement('div');
      card.className = 'song-card';

      const num = document.createElement('div');
      num.className = 'song-number';
      num.textContent = song.number;

      const copy = document.createElement('div');
      copy.className = 'song-copy';
      fillSongCopy(copy, song.name);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-add';
      const added = numbers.has(song.number);
      if (added) btn.classList.add('is-added');
      btn.setAttribute(
        'aria-label',
        added
          ? `${parsed.title} is already on your list`
          : `Add ${parsed.title} to your list`
      );
      btn.dataset.number = song.number;
      btn.dataset.name = song.name;
      const icon = document.createElement('i');
      icon.className = added ? 'fas fa-check' : 'fas fa-plus';
      icon.setAttribute('aria-hidden', 'true');
      btn.appendChild(icon);

      card.appendChild(num);
      card.appendChild(copy);
      card.appendChild(btn);
      fragment.appendChild(card);
    });

    songTable.appendChild(fragment);
    loading = false;
    loadingIndicator.hidden = true;
    setSongTableBusy(false);
  }

  function loadMoreSongs() {
    if (loading || browseView.hidden) return;
    const totalSongs = filteredSongs.length;

    if (currentIndex < totalSongs) {
      if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 100) {
        loading = true;
        loadingIndicator.hidden = false;

        window.setTimeout(() => {
          const nextIndex = currentIndex + batchSize;
          if (nextIndex > totalSongs) {
            renderBatch(currentIndex, totalSongs);
          } else {
            renderBatch(currentIndex, nextIndex);
          }
          currentIndex = nextIndex;
        }, 300);
      }
    } else {
      loadingIndicator.hidden = true;
    }
  }

  window.searchSongs = function () {
    const raw = searchInput.value.trim();
    const lower = raw.toLowerCase();
    const pool = getSongPool();
    songTable.innerHTML = '';
    updateLibrarySummary();

    if (pool.length === 0) {
      filteredSongs = [];
      currentIndex = 0;
      loadingIndicator.hidden = true;
      const empty = document.createElement('div');
      empty.className = 'empty-libraries';
      empty.textContent =
        'No library selected. Open the libraries menu and choose Memory card, Main database, or both.';
      songTable.appendChild(empty);
      setSongTableBusy(false);
      return;
    }

    if (lower.length === 0) {
      filteredSongs = pool.slice();
    } else if (lower.length === 1 && /^[a-z]$/.test(lower)) {
      filteredSongs = pool.filter((song) => song.name.toLowerCase().startsWith(lower));
    } else {
      const qNorm = normalizeForSearch(raw);
      if (qNorm.length === 0) {
        filteredSongs = pool.slice();
      } else {
        filteredSongs = pool.filter((song) =>
          normalizeForSearch(song.name).includes(qNorm)
        );
      }
    }

    if (filteredSongs.length === 0) {
      currentIndex = 0;
      loadingIndicator.hidden = true;
      const empty = document.createElement('div');
      empty.className = 'empty-libraries';
      empty.textContent = raw
        ? 'No songs match “' + raw + '”. Try another title, artist, or library.'
        : 'No songs to show.';
      songTable.appendChild(empty);
      setSongTableBusy(false);
      return;
    }

    currentIndex = 0;
    renderBatch(currentIndex, currentIndex + batchSize);
    currentIndex += batchSize;
  };

  songTable.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-add');
    if (!btn || !songTable.contains(btn)) return;
    const number = btn.dataset.number;
    const name = btn.dataset.name;
    if (number != null && name != null) {
      addToQueueWithAnimation(e, number, name);
    }
  });

  searchInput.addEventListener('input', () => {
    window.clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(() => searchSongs(), 200);
  });
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      window.clearTimeout(searchDebounceTimer);
      searchSongs();
    }
  });

  driveFilterA.addEventListener('change', () => searchSongs());
  driveFilterB.addEventListener('change', () => searchSongs());

  if (libraryMenuBtn && libraryMenu) {
    libraryMenuBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleMenu(libraryMenuBtn, libraryMenu);
    });
    libraryMenu.addEventListener('click', (event) => event.stopPropagation());
  }

  if (shareDropdown && shareMenu) {
    shareDropdown.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleMenu(shareDropdown, shareMenu);
    });
    shareMenu.addEventListener('click', (event) => event.stopPropagation());
  }

  document.addEventListener('click', () => closeMenus());
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeMenus();
  });

  tabBrowse.addEventListener('click', () => setView('browse'));
  tabList.addEventListener('click', () => setView('list'));
  if (deskBrowse) deskBrowse.addEventListener('click', () => setView('browse'));
  if (deskList) deskList.addEventListener('click', () => setView('list'));
  if (deskBrowseList) deskBrowseList.addEventListener('click', () => setView('browse'));
  if (deskListList) deskListList.addEventListener('click', () => setView('list'));

  const sendLivePanel = document.getElementById('sendLivePanel');
  const basketNameInput = document.getElementById('basketName');
  const confirmSendBtn = document.getElementById('confirmSendBtn');
  const cancelSendBtn = document.getElementById('cancelSendBtn');

  function hideSendLive() {
    if (sendLivePanel) sendLivePanel.hidden = true;
  }

  function openSendLive() {
    if (queue.length === 0) {
      showSiteDialog({
        title: 'Your list is empty',
        message: 'Add a song before sending it live.',
        confirmText: 'OK'
      });
      return;
    }
    if (!sendLivePanel || !basketNameInput) return;
    basketNameInput.value = readDisplayName();
    sendLivePanel.hidden = false;
    window.setTimeout(() => basketNameInput.focus(), 0);
  }

  function confirmSendLive() {
    if (!confirmSendBtn || !basketNameInput) return;
    confirmSendBtn.disabled = true;
    submitBasket(basketNameInput.value, queue)
      .then(() => {
        hideSendLive();
        showToast('List sent live.', 'success');
      })
      .catch((error) => {
        showToast(error && error.message ? error.message : 'Could not send your list.', 'warning');
      })
      .finally(() => {
        confirmSendBtn.disabled = false;
      });
  }

  document.querySelectorAll('[data-share]').forEach((el) => {
    el.addEventListener('click', () => {
      closeMenus();
      const method = el.getAttribute('data-share');
      if (method === 'live') {
        openSendLive();
        return;
      }
      if (method) shareQueue(method);
    });
  });

  if (basketNameInput) {
    basketNameInput.addEventListener('input', () => {
      saveDisplayName(basketNameInput.value);
    });
    basketNameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        confirmSendLive();
      }
    });
  }
  if (confirmSendBtn) {
    confirmSendBtn.addEventListener('click', () => confirmSendLive());
  }
  if (cancelSendBtn) {
    cancelSendBtn.addEventListener('click', () => hideSendLive());
  }

  const liveListsLink = document.getElementById('liveListsLink');
  if (liveListsLink) {
    liveListsLink.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      const loading = document.getElementById('pageLoading');
      if (loading) {
        const text = loading.querySelector('.page-loading__text');
        if (text) text.textContent = 'Loading lists…';
        loading.hidden = false;
      }
      window.location.href = liveListsLink.href;
    });
  }

  document.getElementById('clearQueueBtn').addEventListener('click', async () => {
    if (queue.length === 0) {
      showToast('Your list is already empty.', 'warning');
      return;
    }
    const confirmed = await showSiteDialog({
      title: 'Clear your list?',
      message: 'This removes every song from My list.',
      confirmText: 'Clear',
      cancelText: 'Cancel',
      danger: true
    });
    if (!confirmed) return;
    hideSendLive();
    clearQueue();
  });

  try {
    const raw = localStorage.getItem('karaokeQueue');
    if (raw) {
      const savedQueue = JSON.parse(raw);
      if (Array.isArray(savedQueue)) {
        queue = savedQueue;
      }
    }
  } catch (_) {
    queue = [];
  }

  renderQueue();
  searchSongs();
  setView(location.hash === '#list' ? 'list' : 'browse');

  const pageLoading = document.getElementById('pageLoading');
  if (pageLoading) pageLoading.hidden = true;

  const toolbar = document.querySelector('.toolbar');
  const listToolbar = document.querySelector('.list-toolbar');
  function updateToolbarStuck() {
    const stuck = window.scrollY > 8;
    if (toolbar) toolbar.classList.toggle('is-stuck', stuck && !browseView.hidden);
    if (listToolbar) listToolbar.classList.toggle('is-stuck', stuck && !listView.hidden);
  }
  updateToolbarStuck();
  window.addEventListener('scroll', () => {
    updateToolbarStuck();
    updateBackToTop();
    loadMoreSongs();
  }, { passive: true });
  window.addEventListener('hashchange', () => {
    setView(location.hash === '#list' ? 'list' : 'browse');
  });

  const backToTop = document.getElementById('backToTop');
  if (backToTop) {
    backToTop.addEventListener('click', scrollPageToTop);
  }
  updateBackToTop();
});

if ('serviceWorker' in navigator) {
  const hadControllerAtPageLoad = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadControllerAtPageLoad) {
      window.location.reload();
    }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update();
      })
      .catch(() => {});
  });
}

function addToQueueWithAnimation(event, number, name) {
  const button = event.target.closest('.btn-add');
  if (!button) return;

  button.classList.add('added');
  window.setTimeout(() => {
    button.classList.remove('added');
  }, 400);

  addToQueue(number, name);
}

function addToQueue(number, name) {
  if (queue.some((song) => song.number === number)) {
    showToast('This song is already in your list.', 'warning');
    return;
  }

  queue.push({ number, name });
  renderQueue();
  showToast('Song added to your list.', 'success');
}

function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  const toastMessage = document.getElementById('toast-message');

  toastMessage.textContent = message;
  toast.classList.remove('toast--warning', 'toast--success');

  if (type === 'warning') {
    toast.classList.add('toast--warning');
  } else {
    toast.classList.add('toast--success');
  }

  toast.classList.add('show');

  window.setTimeout(() => {
    toast.classList.remove('show');
  }, 2500);
}

function updateListBadge() {
  ['listBadge', 'listBadgeDesk', 'listBadgeDeskList'].forEach((id) => {
    const badge = document.getElementById(id);
    if (!badge) return;
    if (queue.length === 0) {
      badge.hidden = true;
      badge.textContent = '0';
      return;
    }
    badge.hidden = false;
    badge.textContent = String(queue.length);
  });
}

function renderQueue() {
  const queueContainer = document.getElementById('queueTable');
  if (!queueContainer) return;
  queueContainer.innerHTML = '';
  updateListBadge();

  const songTable = document.getElementById('songTable');
  if (songTable) {
    const numbers = new Set(queue.map((song) => song.number));
    songTable.querySelectorAll('.btn-add').forEach((btn) => {
      const added = numbers.has(btn.dataset.number);
      btn.classList.toggle('is-added', added);
      const icon = btn.querySelector('i');
      if (icon) icon.className = added ? 'fas fa-check' : 'fas fa-plus';
    });
  }

  if (queue.length === 0) {
    queueContainer.innerHTML =
      '<div class="empty-queue">Your list is empty. Add songs from Browse.</div>';
    return;
  }

  queue.forEach((song, index) => {
    const card = document.createElement('div');
    card.className = 'queue-card';

    const num = document.createElement('div');
    num.className = 'queue-number';
    num.textContent = song.number;

    const copy = document.createElement('div');
    copy.className = 'queue-copy';
    fillSongCopy(copy, song.name);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-remove';
    btn.setAttribute('aria-label', `Remove ${parseSongName(song.name).title}`);
    btn.dataset.index = String(index);
    const icon = document.createElement('i');
    icon.className = 'fas fa-times';
    icon.setAttribute('aria-hidden', 'true');
    btn.appendChild(icon);

    card.appendChild(num);
    card.appendChild(copy);
    card.appendChild(btn);
    queueContainer.appendChild(card);
  });

  queueContainer.querySelectorAll('.btn-remove').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = parseInt(btn.dataset.index, 10);
      if (!Number.isNaN(i)) removeFromQueue(i);
    });
  });

  try {
    localStorage.setItem('karaokeQueue', JSON.stringify(queue));
  } catch (_) {
    /* ignore quota / private mode */
  }
}

function removeFromQueue(index) {
  queue.splice(index, 1);
  renderQueue();
}

function clearQueue() {
  queue = [];
  try {
    localStorage.removeItem('karaokeQueue');
  } catch (_) {
    /* ignore */
  }
  renderQueue();
  showToast('List cleared.', 'success');
}

function shareQueue(method) {
  const stored = (() => {
    try {
      return JSON.parse(localStorage.getItem('karaokeQueue')) || [];
    } catch (_) {
      return [];
    }
  })();
  const list = stored.length ? stored : queue;

  if (list.length === 0) {
    showSiteDialog({
      title: 'Your list is empty',
      message: 'Add a song before sharing your list.',
      confirmText: 'OK'
    });
    return;
  }

  const queueText = list
    .map((song, index) => {
      const parsed = parseSongName(song.name);
      const label = parsed.artist ? `${parsed.title} — ${parsed.artist}` : parsed.title;
      return `${index + 1}. [${song.number}] ${label}`;
    })
    .join('\n');

  if (method === 'whatsapp') {
    const whatsappLink = `https://wa.me/?text=${encodeURIComponent('My karaoke list:\n' + queueText)}`;
    window.open(whatsappLink, '_blank', 'noopener,noreferrer');
  } else if (method === 'email') {
    const emailLink = `mailto:?subject=${encodeURIComponent('My karaoke list')}&body=${encodeURIComponent('My karaoke list:\n' + queueText)}`;
    window.location.href = emailLink;
  }
}

function updateBackToTop() {
  const btn = document.getElementById('backToTop');
  if (!btn) return;
  btn.hidden = window.scrollY < 320;
}

function scrollPageToTop() {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
}
