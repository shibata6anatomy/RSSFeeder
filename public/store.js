// 既読の保存。Firebase の設定があればクラウド（Google でログインし、端末どうしでそろう）。
// なければ、この端末（ブラウザの中）だけに保存する。
// どちらも同じ形：start(手当て) で始め、markRead(id の並び) で既読にする。
// 手当て：onUser(人。いなければ null)・onRead(既読)・onDenied(UID)・onError(文)
import { staleReadIds } from './logic.js';

export function localStore() {
  const KEY = 'rss-feeder-read';
  const read = JSON.parse(localStorage.getItem(KEY) || '{}');
  let h;
  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(read));
    h.onRead({ ...read });
  };
  return {
    start(handlers) {
      h = handlers;
      h.onUser({ local: true });
      for (const id of staleReadIds(read)) delete read[id];
      save();
    },
    markRead(ids) {
      const t = Date.now();
      for (const id of ids) read[id] = t;
      save();
    },
  };
}

const SDK = 'https://www.gstatic.com/firebasejs/13.5.0';

export async function cloudStore(config) {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`),
  ]);
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  let h;
  let ref = null;
  let stop = () => {};

  return {
    start(handlers) {
      h = handlers;
      A.getRedirectResult(auth).catch(e => h.onError(loginError(e)));
      A.onAuthStateChanged(auth, user => {
        stop();
        ref = null;
        h.onUser(user);
        if (!user) return;
        ref = F.doc(db, 'users', user.uid);
        let first = true;
        stop = F.onSnapshot(
          ref,
          snap => {
            const read = snap.data()?.read || {};
            if (first) {
              first = false;
              const old = staleReadIds(read);
              if (old.length) F.updateDoc(ref, Object.fromEntries(old.map(id => [`read.${id}`, F.deleteField()]))).catch(() => {});
            }
            h.onRead(read);
          },
          e => (e.code === 'permission-denied' ? h.onDenied(user.uid) : h.onError(`既読を読めませんでした（${e.code}）`)),
        );
      });
    },
    markRead(ids) {
      if (!ref || !ids.length) return;
      const t = Date.now();
      F.setDoc(ref, { read: Object.fromEntries(ids.map(id => [id, t])) }, { merge: true }).catch(e => h.onError(`既読を保存できませんでした（${e.code}）`));
    },
    async login() {
      const p = new A.GoogleAuthProvider();
      // ホーム画面から開いたときは、別の窓のログインが戻ってこないので、ページを移るログインにする
      const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
      try {
        if (standalone) return await A.signInWithRedirect(auth, p);
        await A.signInWithPopup(auth, p);
      } catch (e) {
        if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') return A.signInWithRedirect(auth, p);
        h.onError(loginError(e));
      }
    },
    logout: () => A.signOut(auth),
  };
}

function loginError(e) {
  if (!e || e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return '';
  return `ログインできませんでした（${e.code || e.message}）`;
}
