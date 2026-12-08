import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// DÁN CÙNG CẤU HÌNH FIREBASE VÀO ĐÂY
// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyBaoFEXeK5tEHcYVdAJGugWiDtKxkqendo",
  authDomain: "tdtu-drl-sync.firebaseapp.com",
  projectId: "tdtu-drl-sync",
  storageBucket: "tdtu-drl-sync.firebasestorage.app",
  messagingSenderId: "562738202016",
  appId: "1:562738202016:web:b973defae7524671b1d0c5",
  measurementId: "G-G42BPGQQK4"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Ẩn nội dung trang cho đến khi xác thực xong để tránh lộ giao diện trước khi redirect
document.documentElement.style.visibility = 'hidden';

// Xác định trang hiện tại đang ở thư mục con nào
const path = window.location.pathname;
const isInDrl = path.includes('/drl/');
const isInLotrinh = path.includes('/lotrinh/');
const loginUrl = (isInDrl || isInLotrinh) ? '../index.html' : './index.html';

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        // Chưa đăng nhập -> Đá về trang đăng nhập gốc kèm đường dẫn quay lại chính xác
        let currentPath = './lotrinh/index.html';
        if (isInDrl) currentPath = './drl/index.html';
        
        window.location.replace(`${loginUrl}?redirect=${encodeURIComponent(currentPath)}`);
        return;
    }
    // ... (Giữ nguyên phần đồng bộ Firestore phía dưới)

    // Đã đăng nhập hợp lệ -> Tải dữ liệu từ Cloud về localStorage trước khi hiển thị trang
    const userDocRef = doc(db, 'tdtu_user_storage', user.uid);
    try {
        const snap = await getDoc(userDocRef);
        if (snap.exists() && snap.data().storageData) {
            const cloudStorage = snap.data().storageData;
            Object.keys(cloudStorage).forEach((key) => {
                localStorage.setItem(key, cloudStorage[key]);
            });
            // Gọi hàm render lại giao diện nếu trang có sẵn
            if (typeof window.renderAll === 'function') window.renderAll();
        } else {
            // Lần đầu đăng nhập: đẩy dữ liệu hiện có trên máy lên Cloud
            await pushAllLocalStorageToCloud(userDocRef, user.email);
        }
    } catch (e) {
        console.error('Lỗi đồng bộ dữ liệu Cloud:', e);
    }

    // Hiển thị trang web sau khi đã đồng bộ xong
    document.documentElement.style.visibility = 'visible';

    // Tự động bắt mọi thay đổi của localStorage để lưu ngay lên Cloud
    const originalSetItem = localStorage.setItem;
    localStorage.setItem = function(key, value) {
        originalSetItem.apply(this, arguments);
        pushAllLocalStorageToCloud(userDocRef, user.email);
    };

    const originalRemoveItem = localStorage.removeItem;
    localStorage.removeItem = function(key) {
        originalRemoveItem.apply(this, arguments);
        pushAllLocalStorageToCloud(userDocRef, user.email);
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

// Hàm đăng xuất dùng chung nếu bạn muốn gắn vào nút trên header
window.logoutFromSystem = async () => {
    await signOut(auth);
    window.location.replace(loginUrl);
};
