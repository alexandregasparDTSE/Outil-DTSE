import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getAuth } from "firebase/auth"; // Ajoutez ceci

const firebaseConfig = {
  apiKey: "AIzaSyBXGhitKuU4yXs1vt0YxPuix-KBZSTJGcc",
  authDomain: "rapports-app-c9db4.firebaseapp.com",
  projectId: "rapports-app-c9db4",
  storageBucket: "rapports-app-c9db4.firebasestorage.app",
  messagingSenderId: "12989953879",
  appId: "1:12989953879:web:0f5b08e45eaeb1950169d2"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app); // Ajoutez ceci