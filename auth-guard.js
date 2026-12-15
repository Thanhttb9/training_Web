import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
    initializeFirestore,
    persistentLocalCache,
    persistentMultipleTabManager,
    doc,
    setDoc,
    getDoc,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyByIxkzzKymeljVJDMWlQtmh5qw9dOujyA",
  authDomain: "tdtu-drl-sync.firebaseapp.com",
  projectId: "tdtu-drl-sync",
  storageBucket: "tdtu-drl-sync.firebasestorage.app",
  messagingSenderId: "562738202016",
  appId: "1:562738202016:web:b973defae7524671b1d0c5",
  measurementId: "G-G42BPGQQK4"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Bật cache cục bộ đa tab giúp tải & ghi dữ liệu tức thì không chờ mạng
const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

const path = window.location.pathname;
const isInDrl = path.includes('/drl/');
const isInLotrinh = path.includes('/lotrinh/');
const isInGpa = path.includes('/gpa/');
const isSubPage = isInDrl || isInLotrinh || isInGpa;
const loginUrl = isSubPage ? '../index.html' : './index.html';

if (sessionStorage.getItem('tdtu_auth_verified') !== '1') {
    document.documentElement.style.visibility = 'hidden';
}

let activeUserDocRef = null;
let activeUserEmail = '';
let isSyncingFromCloud = false;
let cloudPushTimer = null;
let unsubscribeSnapshot = null;

function updateHeaderSyncBadge(state, labelText) {
    const dot = document.getElementById('syncDot');
    const label = document.getElementById('syncStatusText');
    if (label && labelText) label.textContent = labelText;
    if (!dot) return;

    const styles = {
        synced: 'w-2 h-2 rounded-full bg-emerald-400 inline-block',
        syncing: 'w-2 h-2 rounded-full bg-blue-400 animate-ping inline-block',
        error: 'w-2 h-2 rounded-full bg-rose-500 inline-block',
        idle: 'w-2 h-2 rounded-full bg-amber-400 inline-block'
    };
    dot.className = styles[state] || styles.idle;
}

if (!window.__tdtuProtoHooked) {
    window.__tdtuProtoHooked = true;
    const rawSetItem = Storage.prototype.setItem;
    const rawRemoveItem = Storage.prototype.removeItem;
    const ignoredKeys = new Set([
        'tdtu_auth_email',
        'tdtu_sync_user_email',
        'tdtu_last_login_email',
        'tdtu_it_roadmap_updated_at'
    ]);

    Storage.prototype.setItem = function(key, value) {
        rawSetItem.call(this, key, value);
        if (this === window.localStorage && !isSyncingFromCloud && activeUserDocRef && key && key.startsWith('tdtu_') && !ignoredKeys.has(key)) {
            scheduleFirestorePush();
        }
    };

    Storage.prototype.removeItem = function(key) {
        rawRemoveItem.call(this, key);
        if (this === window.localStorage && !isSyncingFromCloud && activeUserDocRef && key && key.startsWith('tdtu_') && !ignoredKeys.has(key)) {
            scheduleFirestorePush();
        }
    };
}

function applyCloudStorageToLocal(cloudStorage) {
    if (!cloudStorage || typeof cloudStorage !== 'object') return false;
    isSyncingFromCloud = true;
    let hasChanged = false;
    const protectedKeys = new Set([
        'tdtu_auth_email',
        'tdtu_sync_user_email',
        'tdtu_last_login_email',
        'tdtu_it_roadmap_updated_at'
    ]);

    try {
        Object.keys(cloudStorage).forEach((key) => {
            if (key.startsWith('tdtu_') && !protectedKeys.has(key) && localStorage.getItem(key) !== cloudStorage[key]) {
                localStorage.setItem(key, cloudStorage[key]);
                hasChanged = true;
            }
        });

        for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && k.startsWith('tdtu_') && !protectedKeys.has(k) && !(k in cloudStorage)) {
                localStorage.removeItem(k);
                hasChanged = true;
            }
        }
    } finally {
        isSyncingFromCloud = false;
    }

    if (hasChanged && typeof window.syncFromLocalStorageAndRender === 'function') {
        window.syncFromLocalStorageAndRender();
    } else if (hasChanged && typeof window.renderAll === 'function') {
        window.renderAll();
    }
    return hasChanged;
}

function scheduleFirestorePush(immediate = false) {
    if (activeUserEmail) {
        updateHeaderSyncBadge('syncing', `Đang lưu (${activeUserEmail})...`);
    }
    clearTimeout(cloudPushTimer);
    if (immediate) {
        if (activeUserDocRef) pushAllLocalStorageToCloud(activeUserDocRef, activeUserEmail);
        return;
    }
    cloudPushTimer = setTimeout(() => {
        if (activeUserDocRef) {
            pushAllLocalStorageToCloud(activeUserDocRef, activeUserEmail);
        }
    }, 150);
}

async function pushAllLocalStorageToCloud(docRef, email) {
    const allData = {};
    const excludedKeys = new Set(['tdtu_auth_email', 'tdtu_sync_user_email', 'tdtu_last_login_email']);
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('tdtu_') && !excludedKeys.has(k)) {
            allData[k] = localStorage.getItem(k);
        }
    }
    const nowIso = new Date().toISOString();
    try {
        await setDoc(docRef, {
            email: email || '',
            storageData: allData,
            updatedAt: nowIso
        });
        isSyncingFromCloud = true;
        localStorage.setItem('tdtu_it_roadmap_updated_at', nowIso);
        isSyncingFromCloud = false;
        updateHeaderSyncBadge('synced', email);
    } catch (e) {
        console.error('Không thể lưu lên Cloud:', e);
        updateHeaderSyncBadge('error', 'Lỗi đồng bộ Cloud');
    }
}

onAuthStateChanged(auth, async (user) => {
    if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = null;
    }

    if (!user) {
        activeUserDocRef = null;
        activeUserEmail = '';
        sessionStorage.removeItem('tdtu_auth_verified');
        localStorage.removeItem('tdtu_auth_email');
        localStorage.removeItem('tdtu_sync_user_email');

        let currentPath = './lotrinh/index.html';
        if (isInDrl) currentPath = './drl/index.html';
        else if (isInGpa) currentPath = './gpa/index.html';
        window.location.replace(`${loginUrl}?redirect=${encodeURIComponent(currentPath)}`);
        return;
    }

    sessionStorage.setItem('tdtu_auth_verified', '1');
    document.documentElement.style.visibility = 'visible';

    activeUserEmail = (user.email || '').trim().toLowerCase();
    activeUserDocRef = doc(db, 'tdtu_user_storage', user.uid);
    window.currentUser = user;

    isSyncingFromCloud = true;
    localStorage.setItem('tdtu_auth_email', activeUserEmail);
    localStorage.setItem('tdtu_sync_user_email', activeUserEmail);
    localStorage.setItem('tdtu_last_login_email', activeUserEmail);
    isSyncingFromCloud = false;

    updateHeaderSyncBadge('synced', activeUserEmail);

    try {
        const snap = await getDoc(activeUserDocRef);
        if (snap.exists() && snap.data().storageData) {
            applyCloudStorageToLocal(snap.data().storageData);
        } else {
            await pushAllLocalStorageToCloud(activeUserDocRef, activeUserEmail);
        }

        unsubscribeSnapshot = onSnapshot(activeUserDocRef, (docSnap) => {
            if (!docSnap.metadata.hasPendingWrites && docSnap.exists() && docSnap.data().storageData) {
                applyCloudStorageToLocal(docSnap.data().storageData);
                updateHeaderSyncBadge('synced', activeUserEmail);
            }
        });
    } catch (e) {
        isSyncingFromCloud = false;
        console.error('Lỗi đồng bộ dữ liệu Cloud:', e);
        updateHeaderSyncBadge('error', 'Lỗi kết nối Cloud');
    }
});

window.addEventListener('tdtu:roadmap-changed', () => {
    if (activeUserDocRef) {
        scheduleFirestorePush(true);
    }
});

window.addEventListener('tdtu:gpa-updated', () => {
    if (activeUserDocRef) {
        scheduleFirestorePush(true);
    }
});

window.logoutFromSystem = async () => {
    if (unsubscribeSnapshot) unsubscribeSnapshot();
    sessionStorage.removeItem('tdtu_auth_verified');
    localStorage.removeItem('tdtu_auth_email');
    localStorage.removeItem('tdtu_sync_user_email');
    await signOut(auth);
    window.location.replace(loginUrl);
};
