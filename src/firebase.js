import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInAnonymously,
  signOut,
  onAuthStateChanged
} from "firebase/auth";
import {
  initializeFirestore,
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot
} from "firebase/firestore";

export const firebaseConfig = {
  apiKey: "AIzaSyCe2-lt0HcVofzHCdhgxugJv6F8DOJgi50",
  authDomain: "focusflow-f4a6e.firebaseapp.com",
  projectId: "focusflow-f4a6e",
  storageBucket: "focusflow-f4a6e.firebasestorage.app",
  messagingSenderId: "846663129847",
  appId: "1:846663129847:web:4a9fd1defbf8241b7b51f2"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

let firestoreDb;
try {
  firestoreDb = initializeFirestore(app, { ignoreUndefinedProperties: true });
} catch {
  firestoreDb = getFirestore(app);
}
export const db = firestoreDb;
export const googleProvider = new GoogleAuthProvider();

export const FocusFlowFirebase = {
  auth,
  db,
  googleProvider,
  signInWithPopup,
  signInAnonymously,
  signOut,
  onAuthStateChanged,
  doc,
  getDoc,
  setDoc,
  onSnapshot
};

if (typeof window !== "undefined") {
  window.FocusFlowFirebase = FocusFlowFirebase;
}

export {
  signInWithPopup,
  signInAnonymously,
  signOut,
  onAuthStateChanged,
  doc,
  getDoc,
  setDoc,
  onSnapshot
};
