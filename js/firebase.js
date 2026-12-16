
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getAuth
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  getFirestore
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCgaHRXiAddi6LFTjk8IiLYm86hHLK9L3o",
  authDomain: "gruppo-feste-cassa.firebaseapp.com",
  projectId: "gruppo-feste-cassa",
  storageBucket: "gruppo-feste-cassa.firebasestorage.app",
  messagingSenderId: "1062437996901",
  appId: "1:1062437996901:web:057138f1974271c646f98c",
  measurementId: "G-PBRZJK09X8"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
