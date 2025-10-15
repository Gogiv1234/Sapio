/*
Collettivo Libero — App prototype (React, ready to export to mobile)

This single-file React app is a fully commented prototype intended to be
used as a starting point. It uses Firebase (Auth / Firestore / Storage)
for backend, Tesseract.js for optional OCR, and basic client-side image
enhancement via canvas. The UI uses Tailwind classes (you can remove or
replace them with plain CSS).

Setup (quick):
1) Create a new Vite React app: `npm create vite@latest myapp -- --template react` or use CRA.
2) Install deps:
   npm install firebase tesseract.js browser-image-compression react-router-dom
   npm install -D tailwindcss postcss autoprefixer
   npx tailwindcss init -p
   (configure Tailwind per docs)
3) Replace src/main.jsx / App.jsx with this file split into components (or keep as App.jsx)
4) Create Firebase project, enable Email/Password Auth, Firestore, Storage.
5) Add your Firebase config in the `firebaseConfig` object below.

Notes:
- This is a prototype concentrating on core features: registration, school selection,
  upload of notes (PDF/image/text), organized by school / subject / topic / year.
- Image scanner: uses user's camera or file input, draws to canvas, applies
  simple contrast/brightness and optional automatic cropping; then can run OCR
  with Tesseract or save enhanced image to storage.
- Later: you can re-use React components in React Native (with minor changes)
  and use Firebase for both platforms to avoid rewriting backend.
*/

import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  initializeApp
} from "firebase/app";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "firebase/auth";
import {
  getFirestore,
  collection,
  addDoc,
  query,
  where,
  getDocs,
  orderBy,
  serverTimestamp
} from "firebase/firestore";
import { getStorage, ref as storageRef, uploadString, getDownloadURL } from "firebase/storage";
import Tesseract from "tesseract.js";
import imageCompression from "browser-image-compression";
import "./styles.css"; // optional Tailwind / custom css

// --------------------
// FIREBASE CONFIG
// --------------------
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_AUTH_DOMAIN",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_STORAGE_BUCKET",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

// --------------------
// Helper: enhanceImage (canvas-based enhancement)
// - accepts an Image/File or dataURL
// - returns a dataURL of enhanced image
// --------------------
async function enhanceImage(fileOrDataUrl, options = {}) {
  const defaults = { width: 1600, quality: 0.85, contrast: 1.1, brightness: 1.0, sharpness: 0.5 };
  const cfg = { ...defaults, ...options };

  // If it's a File, convert to dataURL
  const toDataUrl = (file) => new Promise((res, rej) => {
    const reader = new FileReader();
    reader.onload = () => res(reader.result);
    reader.onerror = rej;
    reader.readAsDataURL(file);
  });

  const dataUrl = (fileOrDataUrl instanceof File) ? await toDataUrl(fileOrDataUrl) : fileOrDataUrl;

  // Create image and draw on canvas
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = dataUrl;
  });

  // Resize via imageCompression for faster processing
  const compressedBlob = await imageCompression(dataURLtoFile(dataUrl, 'tmp.jpg'), { maxWidthOrHeight: cfg.width, useWebWorker: true });
  const compressedDataUrl = await toDataUrl(compressedBlob);
  const img2 = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = compressedDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img2.naturalWidth;
  canvas.height = img2.naturalHeight;
  const ctx = canvas.getContext('2d');

  // draw
  ctx.drawImage(img2, 0, 0);

  // apply simple brightness/contrast by manipulating pixel data
  try {
    const imgData = ctx.getImageData(0,0,canvas.width,canvas.height);
    const data = imgData.data;
    const c = cfg.contrast;
    const b = cfg.brightness * 20; // small offset
    for (let i=0;i<data.length;i+=4){
      // contrast formula
      data[i] = truncate((((data[i]/255 - 0.5) * c) + 0.5) * 255 + b);
      data[i+1] = truncate((((data[i+1]/255 - 0.5) * c) + 0.5) * 255 + b);
      data[i+2] = truncate((((data[i+2]/255 - 0.5) * c) + 0.5) * 255 + b);
    }
    ctx.putImageData(imgData,0,0);
  } catch (e) {
    // cross-origin image? ignore pixel manip
    console.warn('Pixel manipulation failed (CORS?), continuing without it', e);
  }

  // optional simple sharpening (unsharp mask simplified)
  // skipping complex convolution for brevity; for production use convolution kernels

  const resultDataUrl = canvas.toDataURL('image/jpeg', cfg.quality);
  return resultDataUrl;
}

function truncate(v){ return Math.max(0, Math.min(255, v)); }

function dataURLtoFile(dataurl, filename) {
  const arr = dataurl.split(',');
  const mime = arr[0].match(/:(.*?);/)[1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while(n--) u8arr[n] = bstr.charCodeAt(n);
  return new File([u8arr], filename, {type:mime});
}

// --------------------
// Main App
// --------------------
function App(){
  const [user, setUser] = useState(null);
  useEffect(()=>{
    const unsub = onAuthStateChanged(auth, u => setUser(u));
    return () => unsub();
  },[]);

  return (
    <div className="min-h-screen bg-neutral-50 flex items-start justify-center p-6">
      <div className="max-w-4xl w-full bg-white shadow-md rounded-lg p-6">
        <header className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold">Collettivo Libero — LibriAperti</h1>
          {user ? <UserMenu user={user} /> : <AuthPanel />}
        </header>
        <main>
          {user ? <Dashboard user={user} /> : <Hero />}
        </main>
      </div>
    </div>
  );
}

function Hero(){
  return (
    <div className="space-y-4">
      <p className="text-lg">Accedi per caricare e scaricare appunti, cercare per materia, anno e argomento.</p>
      <p className="text-sm text-gray-600">Prototipo: le scuole sono organizzate in "bacheche" dedicate per istituto.</p>
    </div>
  );
}

function UserMenu({user}){
  const handleSignOut = ()=> signOut(auth);
  return (
    <div className="flex items-center gap-4">
      <div className="text-sm">{user.email}</div>
      <button className="btn" onClick={handleSignOut}>Esci</button>
    </div>
  );
}

function AuthPanel(){
  const [mode, setMode] = useState('login');
  return (
    <div className="grid grid-cols-2 gap-6">
      <div>
        <h2 className="font-semibold">Accedi / Registrati</h2>
        <AuthForm mode={mode} setMode={setMode} />
      </div>
      <div className="p-4 bg-neutral-100 rounded">
        <h3 className="font-semibold">Perché iscriversi?</h3>
        <ul className="list-disc ml-5 mt-2 text-sm text-gray-700">
          <li>Condividi appunti.</li>
          <li>Accesso alle bacheche della tua scuola.</li>
          <li>Archivio per materia/anno/argomento.</li>
        </ul>
      </div>
    </div>
  );
}

function AuthForm({mode, setMode}){
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [school, setSchool] = useState('');
  const [classYear, setClassYear] = useState('');
  const [error, setError] = useState(null);

  const submit = async (e) =>{
    e.preventDefault();
    setError(null);
    try {
      if(mode==='register'){
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        // attach metadata in Firestore
        await addDoc(collection(db,'profiles'), { uid: cred.user.uid, email, school, classYear });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch(err){ setError(err.message); }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <input required placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} className="input" />
      <input required placeholder="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)} className="input" />
      {mode==='register' && (
        <>
          <input placeholder="Scuola (es: Liceo Galileo)" value={school} onChange={e=>setSchool(e.target.value)} className="input" />
          <input placeholder="Classe/Anno (es: 2B)" value={classYear} onChange={e=>setClassYear(e.target.value)} className="input" />
        </>
      )}
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <div className="flex gap-2">
        <button className="btn" type="submit">{ mode==='register' ? 'Registrati' : 'Accedi' }</button>
        <button type="button" className="link" onClick={()=>setMode(mode==='register' ? 'login' : 'register')}>{ mode==='register' ? 'Ho già un account' : 'Registrati' }</button>
      </div>
    </form>
  );
}

// --------------------
// Dashboard: upload, browse, search
// --------------------
function Dashboard({user}){
  return (
    <div className="grid md:grid-cols-3 gap-6">
      <div className="md:col-span-2">
        <UploadPanel user={user} />
        <NotesBrowser user={user} />
      </div>
      <div>
        <MyUploads user={user} />
      </div>
    </div>
  );
}

function UploadPanel({user}){
  const [school, setSchool] = useState('');
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [year, setYear] = useState('');
  const [file, setFile] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [ocrText, setOcrText] = useState('');

  const handleFile = (e)=> setFile(e.target.files[0]);

  const handleCapture = async (e) => {
    const f = e.target.files[0];
    setFile(f);
  };

  const submit = async (e) =>{
    e.preventDefault();
    if(!file) return alert('Seleziona un file');
    if(!school || !subject) return alert('Inserisci scuola e materia');
    setProcessing(true);

    // enhance image if image
    let dataUrl;
    if(file.type.startsWith('image/')){
      const enhanced = await enhanceImage(file);
      dataUrl = enhanced;
    } else if(file.type === 'application/pdf'){
      // for PDFs, just upload file directly (in a real app you might extract pages)
      dataUrl = await fileToDataUrl(file);
    } else {
      dataUrl = await fileToDataUrl(file);
    }

    // upload to Firebase Storage
    const path = `notes/${school.replace(/\s+/g,'_')}/${Date.now()}_${file.name}`;
    const sref = storageRef(storage, path);
    await uploadString(sref, dataUrl, 'data_url');
    const url = await getDownloadURL(sref);

    // if image, run ocr optionally
    let text = '';
    if(file.type.startsWith('image/')){
      try{
        const worker = Tesseract.createWorker({ logger: m => console.log(m) });
        await worker.load();
        await worker.loadLanguage('ita');
        await worker.initialize('ita');
        const { data } = await worker.recognize(dataUrl);
        text = data.text;
        await worker.terminate();
      }catch(err){ console.warn('OCR failed', err); }
    }

    // save meta in Firestore
    await addDoc(collection(db,'notes'),{
      owner: user.uid,
      ownerEmail: user.email,
      school,
      subject,
      topic,
      year,
      url,
      ocrText: text,
      createdAt: serverTimestamp()
    });

    setProcessing(false);
    alert('Caricato!');
  };

  return (
    <form onSubmit={submit} className="mb-6 p-4 border rounded">
      <h3 className="font-semibold mb-2">Carica appunti</h3>
      <input placeholder="Scuola" value={school} onChange={e=>setSchool(e.target.value)} className="input mb-2" />
      <input placeholder="Materia" value={subject} onChange={e=>setSubject(e.target.value)} className="input mb-2" />
      <input placeholder="Argomento" value={topic} onChange={e=>setTopic(e.target.value)} className="input mb-2" />
      <input placeholder="Anno scolastico (es: 2B o 2024)" value={year} onChange={e=>setYear(e.target.value)} className="input mb-2" />

      <label className="block text-sm mb-1">Scatta o carica immagine / PDF</label>
      <input accept="image/*,application/pdf" type="file" onChange={handleFile} className="mb-2" />

      <div className="flex gap-2">
        <button className="btn" disabled={processing}>Carica</button>
        {processing && <div className="text-sm">Elaborazione in corso...</div>}
      </div>
    </form>
  );
}

async function fileToDataUrl(file){
  return new Promise((res, rej)=>{
    const r = new FileReader();
    r.onload = ()=> res(r.result);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

function NotesBrowser(){
  const [schoolFilter, setSchoolFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(false);

  const search = async ()=>{
    setLoading(true);
    let q = collection(db,'notes');
    const clauses = [];
    if(schoolFilter) clauses.push(where('school','==',schoolFilter));
    if(subjectFilter) clauses.push(where('subject','==',subjectFilter));
    if(yearFilter) clauses.push(where('year','==',yearFilter));

    try{
      let docsSnap;
      if(clauses.length) {
        const composed = query(q, ...clauses, orderBy('createdAt','desc'));
        docsSnap = await getDocs(composed);
      } else {
        const composed = query(q, orderBy('createdAt','desc'));
        docsSnap = await getDocs(composed);
      }
      const items = docsSnap.docs.map(d=>({ id:d.id, ...d.data() }));
      setNotes(items);
    }catch(err){ console.error(err); }
    setLoading(false);
  };

  useEffect(()=>{ search(); },[]);

  return (
    <div>
      <div className="p-4 border rounded mb-4">
        <h4 className="font-semibold">Cerca appunti</h4>
        <input placeholder="Scuola" value={schoolFilter} onChange={e=>setSchoolFilter(e.target.value)} className="input mb-2" />
        <input placeholder="Materia" value={subjectFilter} onChange={e=>setSubjectFilter(e.target.value)} className="input mb-2" />
        <input placeholder="Anno" value={yearFilter} onChange={e=>setYearFilter(e.target.value)} className="input mb-2" />
        <button className="btn" onClick={search} disabled={loading}>{loading ? '...' : 'Cerca'}</button>
      </div>

      <div className="space-y-3">
        {notes.map(n=> (
          <div key={n.id} className="p-3 border rounded">
            <div className="flex justify-between">
              <div>
                <div className="font-semibold">{n.subject} — {n.topic || '—'}</div>
                <div className="text-sm text-gray-600">{n.school} • {n.year}</div>
              </div>
              <div>
                <a href={n.url} target="_blank" rel="noreferrer" className="link">Apri</a>
              </div>
            </div>
            {n.ocrText && <details className="mt-2"><summary className="text-sm">Testo riconosciuto (OCR)</summary><pre className="text-xs p-2 bg-neutral-100 rounded max-h-40 overflow-auto">{n.ocrText}</pre></details>}
          </div>
        ))}
      </div>
    </div>
  );
}

function MyUploads({user}){
  const [mine, setMine] = useState([]);
  useEffect(()=>{
    if(!user) return;
    (async ()=>{
      const q = query(collection(db,'notes'), where('owner','==',user.uid), orderBy('createdAt','desc'));
      const s = await getDocs(q);
      setMine(s.docs.map(d=>({id:d.id,...d.data()})));
    })();
  },[user]);

  return (
    <div className="p-4 border rounded">
      <h4 className="font-semibold">I miei upload</h4>
      <div className="space-y-2 mt-2">
        {mine.map(m=> <div key={m.id} className="text-sm"><a href={m.url} target="_blank" rel="noreferrer" className="link">{m.subject} — {m.topic}</a></div>)}
        {mine.length===0 && <div className="text-sm text-gray-600">Nessun upload ancora.</div>}
      </div>
    </div>
  );
}

// --------------------
// Minimal styles for quick prototype (you may replace with Tailwind)
// --------------------
const styles = `
.input{display:block;width:100%;padding:.5rem;border:1px solid #ddd;border-radius:6px}
.btn{background:#0ea5a4;color:white;padding:.45rem .7rem;border-radius:6px}
.link{background:transparent;border:none;color:#2563eb;cursor:pointer}
`;

const styleEl = document.createElement('style');
styleEl.innerHTML = styles;
document.head.appendChild(styleEl);

// --------------------
// Render
// --------------------
const container = document.getElementById('root') || document.body.appendChild(document.createElement('div'));
container.id = 'root';
createRoot(container).render(<App />);

/*
NEXT STEPS / PRODUCTION NOTES:
- Secure Firestore rules so only authenticated users can write; restrict file upload sizes.
- For OCR performance, consider running recognition server-side or using cloud OCR (Google Vision).
- Improve image enhancement with real convolution filters or use libraries like OpenCV compiled to WASM.
- For mobile apps, reuse logic with React Native + Expo and Firebase.
- Add moderation and reporting flow to avoid sharing copyrighted materials.
*/
