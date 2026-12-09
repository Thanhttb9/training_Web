import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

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
const db = getFirestore(app);

const path = window.location.pathname;
const isInDrl = path.includes('/drl/');
const isInLotrinh = path.includes('/lotrinh/');
const loginUrl = (isInDrl || isInLotrinh) ? '../index.html' : './index.html';

if (sessionStorage.getItem('tdtu_auth_verified') !== '1') {
    document.documentElement.style.visibility = 'hidden';
}

let activeUserDocRef = null;
let activeUserEmail = '';
let isSyncingFromCloud = false;
let cloudPushTimer = null;
let unsubscribeSnapshot = null;

// Gắn hook localStorage duy nhất 1 lần toàn trang
if (!window.__tdtuStorageHooked) {
    window.__tdtuStorageHooked = true;
    const origSetItem = localStorage.setItem.bind(localStorage);
    const origRemoveItem = localStorage.removeItem.bind(localStorage);

    localStorage.setItem = function(key, value) {
        origSetItem(key, value);
        if (!isSyncingFromCloud && activeUserDocRef && key && key.startsWith('tdtu_') && key !== 'tdtu_auth_email') {
            scheduleFirestorePush();
        }
    };

    localStorage.removeItem = function(key) {
        origRemoveItem(key);
        if (!isSyncingFromCloud && activeUserDocRef && key && key.startsWith('tdtu_') && key !== 'tdtu_auth_email') {
            scheduleFirestorePush();
        }
    };
}

function applyCloudStorageToLocal(cloudStorage) {
    if (!cloudStorage || typeof cloudStorage !== 'object') return false;
    isSyncingFromCloud = true;
    let hasChanged = false;

    try {
        // Cập nhật các key từ Cloud xuống localStorage
        Object.keys(cloudStorage).forEach((key) => {
            if (key.startsWith('tdtu_') && localStorage.getItem(key) !== cloudStorage[key]) {
                localStorage.setItem(key, cloudStorage[key]);
                hasChanged = true;
            }
        });

        // Xóa các key local cũ không còn tồn tại trên Cloud
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && k.startsWith('tdtu_') && k !== 'tdtu_auth_email' && !(k in cloudStorage)) {
                localStorage.removeItem(k);
                hasChanged = true;
            }
        }
    } finally {
        isSyncingFromCloud = false;
    }

    if (hasChanged && typeof window.renderAll === 'function') {
        window.renderAll();
    }
    return hasChanged;
}

function scheduleFirestorePush() {
    clearTimeout(cloudPushTimer);
    cloudPushTimer = setTimeout(() => {
        if (activeUserDocRef) {
            pushAllLocalStorageToCloud(activeUserDocRef, activeUserEmail);
        }
    }, 400);
}

async function pushAllLocalStorageToCloud(docRef, email) {
    const allData = {};
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('tdtu_') && k !== 'tdtu_auth_email') {
            allData[k] = localStorage.getItem(k);
        }
    }
    try {
        await setDoc(docRef, {
            email: email || '',
            storageData: allData,
            updatedAt: new Date().toISOString()
        });
    } catch (e) {
        console.error('Không thể lưu lên Cloud:', e);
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

        let currentPath = './lotrinh/index.html';
        if (isInDrl) currentPath = './drl/index.html';
        window.location.replace(`${loginUrl}?redirect=${encodeURIComponent(currentPath)}`);
        return;
    }

    sessionStorage.setItem('tdtu_auth_verified', '1');
    document.documentElement.style.visibility = 'visible';

    activeUserEmail = (user.email || '').trim().toLowerCase();
    activeUserDocRef = doc(db, 'tdtu_user_storage', user.uid);
    window.currentUser = user;

    // Lưu email vào localStorage để lotrinh/index.html hiển thị trạng thái đã kết nối
    isSyncingFromCloud = true;
    localStorage.setItem('tdtu_auth_email', activeUserEmail);
    isSyncingFromCloud = false;

    try {
        const snap = await getDoc(activeUserDocRef);
        if (snap.exists() && snap.data().storageData) {
            applyCloudStorageToLocal(snap.data().storageData);
        } else {
            await pushAllLocalStorageToCloud(activeUserDocRef, activeUserEmail);
        }

        // Lắng nghe thay đổi realtime từ các thiết bị khác dùng chung email
        unsubscribeSnapshot = onSnapshot(activeUserDocRef, (docSnap) => {
            if (!docSnap.metadata.hasPendingWrites && docSnap.exists() && docSnap.data().storageData) {
                applyCloudStorageToLocal(docSnap.data().storageData);
            }
        });
    } catch (e) {
        isSyncingFromCloud = false;
        console.error('Lỗi đồng bộ dữ liệu Cloud:', e);
    }
});

// Cho phép lotrinh/index.html gọi đồng bộ thủ công khi bấm nút "Lưu & Đồng bộ"
window.addEventListener('tdtu:roadmap-changed', () => {
    if (activeUserDocRef) {
        scheduleFirestorePush();
    }
});

window.logoutFromSystem = async () => {
    if (unsubscribeSnapshot) unsubscribeSnapshot();
    sessionStorage.removeItem('tdtu_auth_verified');
    localStorage.removeItem('tdtu_auth_email');
    await signOut(auth);
    window.location.replace(loginUrl);
};
