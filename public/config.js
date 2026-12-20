// 設定。

// 手元（localhost）で開いたか。
const local = ['localhost', '127.0.0.1'].includes(location.hostname);

// Firebase の設定。Firebase Hosting に置いたときは、Hosting が出す /__/firebase/init.json から読む
// （GitHub で公開する置き場に、設定の apiKey を書かないため）。
// 手元では null で、ログインせず、既読をこの端末だけに保存する。
export const firebaseConfig = local ? null : await (await fetch('/__/firebase/init.json')).json();

// 集めた新着の置き場（GitHub）。手元では、手元のファイルを読む。
export const DATA_URL = local
  ? '../data/articles.json'
  : 'https://raw.githubusercontent.com/shibata6anatomy/rss-feeder/main/data/articles.json';
