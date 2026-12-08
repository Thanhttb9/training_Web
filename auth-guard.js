import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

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

// Chỉ ẩn trang ở lần đầu tiên chưa có cờ xác thực trong phiên; chuyển trang nội bộ hiện ngay lập tức
if (sessionStorage.getItem('tdtu_auth_verified') !== '1') {
    document.documentElement.style.visibility = 'hidden';
}

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        sessionStorage.removeItem('tdtu_auth_verified');
        let currentPath = './lotrinh/index.html';
        if (isInDrl) currentPath = './drl/index.html';
        window.location.replace(`${loginUrl}?redirect=${encodeURIComponent(currentPath)}`);
        return;
    }

    sessionStorage.setItem('tdtu_auth_verified', '1');
    document.documentElement.style.visibility = 'visible';

    const userDocRef = doc(db, 'tdtu_user_storage', user.uid);
    let isSyncingFromCloud = false;

    try {
        const snap = await getDoc(userDocRef);
        if (snap.exists() && snap.data().storageData) {
            isSyncingFromCloud = true;
            const cloudStorage = snap.data().storageData;
            Object.keys(cloudStorage).forEach((key) => {
                if (localStorage.getItem(key) !== cloudStorage[key]) {
                    localStorage.setItem(key, cloudStorage[key]);
                }
            });
            isSyncingFromCloud = false;
            if (typeof window.renderAll === 'function') window.renderAll();
        } else {
            await pushAllLocalStorageToCloud(userDocRef, user.email);
        }
    } catch (e) {
        isSyncingFromCloud = false;
        console.error('Lỗi đồng bộ dữ liệu Cloud:', e);
    }

    // Bắt thay đổi localStorage để đẩy lên Cloud (giữ nguyên chuỗi hook của trang con)
    const currentSetItem = localStorage.setItem.bind(localStorage);
    localStorage.setItem = function(key, value) {
        currentSetItem(key, value);
        if (!isSyncingFromCloud && key && key.startsWith('tdtu_')) {
            pushAllLocalStorageToCloud(userDocRef, user.email);
        }
    };

    const currentRemoveItem = localStorage.removeItem.bind(localStorage);
    localStorage.removeItem = function(key) {
        currentRemoveItem(key);
        if (!isSyncingFromCloud && key && key.startsWith('tdtu_')) {
            pushAllLocalStorageToCloud(userDocRef, user.email);
        }
    };
});

async function pushAllLocalStorageToCloud(docRef, email) {
    const allData = {};
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('tdtu_')) {
            allData[k] = localStorage.getItem(k);
        }
    }
    try {
        await setDoc(docRef, {
            email: email || '',
            storageData: allData,
            updatedAt: new Date().toISOString()
        }, { merge: true });
    } catch (e) {
        console.error('Không thể lưu lên Cloud:', e);
    }
}

window.logoutFromSystem = async () => {
    sessionStorage.removeItem('tdtu_auth_verified');
    await signOut(auth);
    window.location.replace(loginUrl);
};
