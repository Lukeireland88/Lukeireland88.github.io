const BASKET_NAME_MAX = 40;
const BASKET_SONG_MAX = 40;
const DEVICE_ID_KEY = 'karaokeDeviceId';
const DISPLAY_NAME_KEY = 'karaokeDisplayName';

function isFirebaseConfigured() {
  const config = window.FIREBASE_CONFIG;
  return !!(
    config &&
    config.apiKey &&
    config.projectId &&
    config.appId
  );
}

function initFirebase() {
  if (typeof firebase === 'undefined') {
    throw new Error('Could not reach Firebase. Check your connection and try again.');
  }
  if (!isFirebaseConfigured()) {
    throw new Error('Sending is not set up yet.');
  }
  if (!firebase.apps.length) {
    firebase.initializeApp(window.FIREBASE_CONFIG);
  }
  return firebase.firestore();
}

function getDeviceId() {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
  } catch (_) {
    /* private mode */
  }

  const id =
    window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

  try {
    localStorage.setItem(DEVICE_ID_KEY, id);
  } catch (_) {
    /* the id still works for this page load */
  }
  return id;
}

function readDisplayName() {
  try {
    return localStorage.getItem(DISPLAY_NAME_KEY) || '';
  } catch (_) {
    return '';
  }
}

function saveDisplayName(name) {
  try {
    localStorage.setItem(DISPLAY_NAME_KEY, name);
  } catch (_) {
    /* ignore quota / private mode */
  }
}

function sanitizeSongs(songs) {
  if (!Array.isArray(songs)) return [];
  return songs
    .slice(0, BASKET_SONG_MAX)
    .map((song) => ({
      number: String(song && song.number != null ? song.number : '').trim().slice(0, 32),
      name: String(song && song.name != null ? song.name : '').trim().slice(0, 200)
    }))
    .filter((song) => song.number && song.name);
}

function friendlyFirestoreError(error) {
  const code = error && error.code ? String(error.code) : '';
  if (code.indexOf('permission-denied') !== -1) {
    return 'Firestore blocked the update. Publish the rules in firestore.rules, then try again.';
  }
  if (code.indexOf('unavailable') !== -1 || code.indexOf('network') !== -1) {
    return 'Could not reach Firestore. Check your connection and try again.';
  }
  if (error && error.message) return error.message;
  return 'Something went wrong. Try again.';
}

async function submitBasket(displayName, songs) {
  const name = String(displayName || '').trim();
  if (!name) {
    throw new Error('Enter your name before sending.');
  }
  if (name.length > BASKET_NAME_MAX) {
    throw new Error('Name must be 40 characters or fewer.');
  }

  const cleanSongs = sanitizeSongs(songs);
  if (cleanSongs.length === 0) {
    throw new Error('Your list is empty.');
  }

  saveDisplayName(name);

  try {
    const db = initFirebase();
    await db.collection('baskets').doc(getDeviceId()).set({
      displayName: name,
      songs: cleanSongs,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (error) {
    if (error && error.message && !error.code) throw error;
    throw new Error(friendlyFirestoreError(error));
  }
}

function listenToBaskets(onChange, onError) {
  const db = initFirebase();
  return db.collection('baskets').onSnapshot(
    (snap) => {
      const baskets = [];
      snap.forEach((doc) => {
        const data = doc.data() || {};
        baskets.push({
          id: doc.id,
          displayName: typeof data.displayName === 'string' && data.displayName.trim()
            ? data.displayName.trim()
            : 'Guest',
          songs: sanitizeSongs(data.songs)
        });
      });
      baskets.sort((a, b) => {
        const byName = a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' });
        if (byName !== 0) return byName;
        return a.id.localeCompare(b.id);
      });
      onChange(baskets);
    },
    (error) => {
      if (typeof onError === 'function') onError(error);
    }
  );
}

async function removeSongFromBasket(deviceId, index, songNumber) {
  try {
    const db = initFirebase();
    const ref = db.collection('baskets').doc(deviceId);
    const snap = await ref.get();
    if (!snap.exists) return;

    const songs = sanitizeSongs(snap.data().songs);
    let removeAt = index;
    if (!songs[removeAt] || String(songs[removeAt].number) !== String(songNumber)) {
      removeAt = songs.findIndex((song) => String(song.number) === String(songNumber));
    }
    if (removeAt < 0) return;

    songs.splice(removeAt, 1);
    if (songs.length === 0) {
      await ref.delete();
      return;
    }

    await ref.update({
      songs: songs,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (error) {
    throw new Error(friendlyFirestoreError(error));
  }
}

async function resetNight() {
  try {
    const db = initFirebase();
    const snap = await db.collection('baskets').get();
    let batch = db.batch();
    let count = 0;
    const commits = [];

    snap.forEach((doc) => {
      batch.delete(doc.ref);
      count += 1;
      if (count === 400) {
        commits.push(batch.commit());
        batch = db.batch();
        count = 0;
      }
    });

    if (count > 0) commits.push(batch.commit());
    await Promise.all(commits);
  } catch (error) {
    throw new Error(friendlyFirestoreError(error));
  }
}
